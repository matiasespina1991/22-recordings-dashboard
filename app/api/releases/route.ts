import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, requireEditor } from "lib/auth/session";
import { editorialBucket, editorialDb } from "lib/content/firebase-admin";
import { editorialResponse } from "lib/content/http";
import { EditorialError } from "lib/content/validation";
import { getRelease, listReleases } from "lib/releases/catalog";
import {
  audioJobs,
  audioTracks,
  getTrackStates,
  MAX_AUDIO_BYTES,
  trackId,
  tracklistRef,
} from "lib/releases/repository";
import { releaseInput } from "lib/releases/request";
import { TRACK_UUID } from "lib/releases/tracks";
import type { AudioJob, AudioTrack, ReleaseTrack } from "lib/releases/types";
import type { Tracklist } from "lib/releases/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireEditor();
    const handle = new URL(request.url).searchParams.get("handle");
    if (!handle) {
      const releases = await listReleases();
      const summaries = await Promise.all(
        releases.map(async (release) => {
          const tracks = await getTrackStates(release);
          return {
            ...release,
            trackCount: tracks.length,
            ready: tracks.filter((track) => track.published).length,
            processing: tracks.some((track) =>
              ["uploading", "processing"].includes(track.pending?.status || ""),
            ),
            needsReview: tracks.some(
              (track) =>
                track.deleting ||
                track.removingAudio ||
                track.pending?.status === "failed",
            ),
          };
        }),
      );
      return NextResponse.json({ releases: summaries });
    }
    const release = await getRelease(handle);
    return NextResponse.json({
      release,
      tracks: await getTrackStates(release, true),
    });
  } catch (error) {
    return editorialResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const editor = await requireEditor();
    const input = await releaseInput(request);
    if (
      typeof input.handle !== "string" ||
      typeof input.trackKey !== "string" ||
      !TRACK_UUID.test(input.trackKey) ||
      typeof input.filename !== "string" ||
      !/\.(wav|flac|mp3)$/i.test(input.filename) ||
      typeof input.size !== "number" ||
      !Number.isSafeInteger(input.size) ||
      input.size < 1 ||
      input.size > MAX_AUDIO_BYTES
    )
      throw new EditorialError(
        "Elegí un archivo WAV, FLAC o MP3 de hasta 500 MB.",
      );
    const release = await getRelease(input.handle);
    const key = trackId(release.id, input.trackKey);
    const id = randomUUID();
    const job: AudioJob = {
      id,
      trackId: key,
      trackKey: input.trackKey,
      productId: release.id,
      filename: input.filename.replace(/[\x00-\x1f]/g, "").slice(-160),
      size: input.size,
      status: "uploading",
      createdAt: new Date().toISOString(),
    };
    const ref = audioTracks().doc(key);
    await editorialDb().runTransaction(async (transaction) => {
      const [listSnapshot, trackSnapshot] = await Promise.all([
        transaction.get(tracklistRef(release.id)),
        transaction.get(ref),
      ]);
      const list = listSnapshot.data() as Tracklist | undefined;
      const current = trackSnapshot.data() as AudioTrack | undefined;
      if (
        !list?.tracks.some(
          (track: ReleaseTrack) => track.id === input.trackKey,
        ) ||
        !current ||
        current.id !== input.trackKey ||
        current.productId !== release.id ||
        current.deleting
      )
        throw new EditorialError("La pista ya no está disponible.", 409);
      if (current.pendingJobId)
        throw new EditorialError(
          "Quitá la carga pendiente antes de subir otro audio.",
          409,
        );
      transaction.update(ref, { pendingJobId: id });
      transaction.create(audioJobs().doc(id), {
        ...job,
        createdBy: editor.uid,
      });
    });
    try {
      const [uri] = await editorialBucket()
        .file(`release-audio/uploads/${id}/source`)
        .createResumableUpload({
          origin: request.headers.get("origin")!,
          metadata: { contentType: "application/octet-stream" },
          preconditionOpts: { ifGenerationMatch: 0 },
        });
      return NextResponse.json(
        { id, uploadUrl: uri },
        { status: 201, headers: { "Cache-Control": "private, no-store" } },
      );
    } catch (error) {
      await audioJobs().doc(id).update({
        status: "failed",
        error: "No se pudo iniciar la carga. Intentá nuevamente.",
      });
      throw error;
    }
  } catch (error) {
    return editorialResponse(error);
  }
}
