import "server-only";
import { createHash } from "node:crypto";
import { editorialBucket, editorialDb } from "lib/content/firebase-admin";
import type { AudioJob, AudioTrack, Release, ReleaseTrack } from "./types";
import { MAX_TRACKS, TRACK_UUID } from "./tracks";

export const MAX_AUDIO_BYTES = 500 * 1024 * 1024;
export const audioTracks = () =>
  editorialDb().collection("release_audio_tracks");
export const audioJobs = () => editorialDb().collection("release_audio_jobs");
export const trackId = (productId: string, id: string) =>
  createHash("sha256")
    .update(JSON.stringify([productId, id]))
    .digest("hex");
export const tracklistRef = (productId: string) =>
  editorialDb()
    .collection("release_tracklists")
    .doc(createHash("sha256").update(productId).digest("hex"));

export type Tracklist = { productId: string; tracks: ReleaseTrack[] };

export async function getTrackStates(release: Release, inspectUploads = false) {
  const list = (await tracklistRef(release.id).get()).data() as
    | Tracklist
    | undefined;
  if (!list) return [];
  if (
    list.productId !== release.id ||
    !Array.isArray(list.tracks) ||
    list.tracks.length > MAX_TRACKS ||
    list.tracks.some((track) => !track || !TRACK_UUID.test(track.id)) ||
    new Set(list.tracks.map((track) => track.id)).size !== list.tracks.length
  )
    throw new Error("Invalid release tracklist");
  if (!list.tracks.length) return [];
  const snapshots = await editorialDb().getAll(
    ...list.tracks.map((track) =>
      audioTracks().doc(trackId(release.id, track.id)),
    ),
  );
  const ids = snapshots
    .flatMap((snapshot) => [
      snapshot.data()?.pendingJobId,
      snapshot.data()?.publishedJobId,
    ])
    .filter((id): id is string => typeof id === "string");
  const jobs = ids.length
    ? await editorialDb().getAll(...ids.map((id) => audioJobs().doc(id)))
    : [];
  const byId = new Map(
    jobs.map((job) => [job.id, job.data() as AudioJob | undefined]),
  );
  return Promise.all(
    list.tracks.map(async (track, index) => {
      const stored = snapshots[index]?.data() as AudioTrack | undefined;
      if (!stored || stored.id !== track.id || stored.productId !== release.id)
        throw new Error("Missing associated track");
      const pending = stored.pendingJobId
        ? byId.get(stored.pendingJobId)
        : null;
      const published = stored.publishedJobId
        ? byId.get(stored.publishedJobId)
        : null;
      if (
        (stored.pendingJobId && !pending) ||
        (stored.publishedJobId && !published) ||
        (pending && pending.id !== stored.pendingJobId) ||
        (published && published.id !== stored.publishedJobId)
      )
        throw new Error("Missing associated audio job");
      for (const job of [pending, published]) {
        if (
          job &&
          (job.trackId !== trackId(release.id, track.id) ||
            job.trackKey !== track.id ||
            job.productId !== release.id ||
            !TRACK_UUID.test(job.id))
        )
          throw new Error("Invalid associated audio job");
      }
      if (
        published?.waveform !== undefined &&
        (!Array.isArray(published.waveform) ||
          published.waveform.length !== 600 ||
          published.waveform.some(
            (value) =>
              typeof value !== "number" ||
              !Number.isFinite(value) ||
              value < 0 ||
              value > 1,
          ))
      )
        throw new Error("Invalid published waveform");
      let uploadCompletedAt: string | null = null;
      if (inspectUploads && pending?.status === "uploading") {
        try {
          const [metadata] = await editorialBucket()
            .file(`release-audio/uploads/${pending.id}/source`)
            .getMetadata();
          if (
            typeof metadata.timeCreated !== "string" ||
            !Number.isFinite(Date.parse(metadata.timeCreated))
          )
            throw new Error("Invalid audio upload timestamp");
          uploadCompletedAt = metadata.timeCreated;
        } catch (error) {
          if (
            !(error instanceof Error && "code" in error && error.code === 404)
          )
            throw error;
        }
      }
      return {
        ...track,
        deleting: stored.deleting,
        removingAudio:
          pending?.status === "cancelled" || published?.status === "cancelled",
        published: !stored.deleting && published?.status === "ready",
        publishedJobId: stored.publishedJobId,
        waveform:
          published?.status === "ready" ? (published.waveform ?? null) : null,
        pending,
        uploadCompletedAt,
      };
    }),
  );
}
