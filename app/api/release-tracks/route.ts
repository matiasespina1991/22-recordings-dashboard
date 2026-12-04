import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin, requireEditor } from "lib/auth/session";
import { editorialBucket, editorialDb } from "lib/content/firebase-admin";
import { editorialResponse } from "lib/content/http";
import { EditorialError } from "lib/content/validation";
import { getRelease } from "lib/releases/catalog";
import {
  audioJobs,
  audioTracks,
  trackId,
  tracklistRef,
} from "lib/releases/repository";
import type { Tracklist } from "lib/releases/repository";
import { releaseInput } from "lib/releases/request";
import {
  MAX_TRACKS,
  moveTrack,
  positionAvailable,
  reorderTrack,
  trackFields,
  TRACK_UUID,
} from "lib/releases/tracks";
import type { AudioJob, AudioTrack, ReleaseTrack } from "lib/releases/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorizedInput(request: Request) {
  assertSameOrigin(request);
  await requireEditor();
  const input = await releaseInput(request);
  if (typeof input.handle !== "string")
    throw new EditorialError("Release inválido.");
  return { input, release: await getRelease(input.handle) };
}

function fields(input: Record<string, unknown>) {
  try {
    return trackFields(input);
  } catch (error) {
    throw new EditorialError(
      error instanceof Error ? error.message : "Pista inválida.",
    );
  }
}

export async function POST(request: Request) {
  try {
    const { input, release } = await authorizedInput(request);
    const values = fields(input);
    const id = randomUUID();
    const listRef = tracklistRef(release.id);
    await editorialDb().runTransaction(async (tx) => {
      const current = (await tx.get(listRef)).data() as Tracklist | undefined;
      const tracks = current?.tracks || [];
      if (current && current.productId !== release.id)
        throw new Error("Invalid tracklist product");
      if (tracks.length >= MAX_TRACKS)
        throw new EditorialError("El release admite hasta 100 pistas.");
      if (!positionAvailable(tracks, values.position))
        throw new EditorialError("La posición ya está en uso.", 409);
      const track: ReleaseTrack = { id, ...values, version: 1 };
      const audio: AudioTrack = {
        id,
        productId: release.id,
        publishedJobId: null,
        pendingJobId: null,
        deleting: false,
      };
      tx.set(listRef, {
        productId: release.id,
        tracks: [...tracks, track],
      } satisfies Tracklist);
      tx.create(audioTracks().doc(trackId(release.id, id)), audio);
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return editorialResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { input, release } = await authorizedInput(request);
    if (typeof input.trackKey !== "string" || !TRACK_UUID.test(input.trackKey))
      throw new EditorialError("Pista inválida.");
    const key = input.trackKey;
    const action = input.action;
    const direction = input.direction;
    const targetKey = input.targetKey;
    const expectedOrder = input.expectedOrder;
    const values = action === "edit" ? fields(input) : null;
    if (action !== "edit" && action !== "move" && action !== "reorder")
      throw new EditorialError("Acción inválida.");
    if (
      action === "edit" &&
      (!Number.isSafeInteger(input.version) ||
        typeof input.version !== "number")
    )
      throw new EditorialError("Versión inválida.");
    if (action === "move" && direction !== -1 && direction !== 1)
      throw new EditorialError("Dirección inválida.");
    if (
      action === "reorder" &&
      (typeof targetKey !== "string" ||
        !TRACK_UUID.test(targetKey) ||
        !Array.isArray(expectedOrder) ||
        expectedOrder.length > MAX_TRACKS ||
        expectedOrder.some(
          (id) => typeof id !== "string" || !TRACK_UUID.test(id),
        ))
    )
      throw new EditorialError("Orden inválido.");
    const listRef = tracklistRef(release.id);
    const version = await editorialDb().runTransaction(async (tx) => {
      const [listSnapshot, audioSnapshot] = await Promise.all([
        tx.get(listRef),
        tx.get(audioTracks().doc(trackId(release.id, key))),
      ]);
      const list = listSnapshot.data() as Tracklist | undefined;
      const audio = audioSnapshot.data() as AudioTrack | undefined;
      const track = list?.tracks.find((item) => item.id === key);
      if (
        !list ||
        list.productId !== release.id ||
        !track ||
        !audio ||
        audio.id !== key ||
        audio.productId !== release.id ||
        audio.deleting
      )
        throw new EditorialError("La pista ya no está disponible.", 409);
      let updated: ReleaseTrack[];
      if (action === "edit" && values) {
        if (track.version !== input.version)
          throw new EditorialError(
            "La pista fue modificada. Recargá antes de guardar.",
            409,
          );
        if (!positionAvailable(list.tracks, values.position, key))
          throw new EditorialError("La posición ya está en uso.", 409);
        updated = list.tracks.map((item) =>
          item.id === key
            ? { ...item, ...values, version: item.version + 1 }
            : item,
        );
      } else if (action === "move") {
        if (direction !== -1 && direction !== 1)
          throw new EditorialError("Dirección inválida.");
        try {
          updated = moveTrack(list.tracks, key, direction);
        } catch {
          throw new EditorialError("No se puede mover la pista.", 409);
        }
      } else {
        if (typeof targetKey !== "string" || !Array.isArray(expectedOrder))
          throw new EditorialError("Orden inválido.");
        try {
          updated = reorderTrack(list.tracks, key, targetKey, expectedOrder);
        } catch (error) {
          throw new EditorialError(
            error instanceof Error
              ? error.message
              : "No se puede mover la pista.",
            409,
          );
        }
      }
      tx.update(listRef, { tracks: updated });
      return updated.find((item) => item.id === key)!.version;
    });
    return NextResponse.json({ version });
  } catch (error) {
    return editorialResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { input, release } = await authorizedInput(request);
    if (typeof input.trackKey !== "string" || !TRACK_UUID.test(input.trackKey))
      throw new EditorialError("Pista inválida.");
    const key = input.trackKey;
    const listRef = tracklistRef(release.id);
    const audioRef = audioTracks().doc(trackId(release.id, key));
    const jobs = await editorialDb().runTransaction(async (tx) => {
      const [listSnapshot, audioSnapshot] = await Promise.all([
        tx.get(listRef),
        tx.get(audioRef),
      ]);
      const list = listSnapshot.data() as Tracklist | undefined;
      const audio = audioSnapshot.data() as AudioTrack | undefined;
      if (!list?.tracks.some((item) => item.id === key) && !audio) return [];
      if (
        !list ||
        list.productId !== release.id ||
        !audio ||
        audio.productId !== release.id ||
        audio.id !== key
      )
        throw new Error("Invalid track deletion state");
      const ids = [audio.pendingJobId, audio.publishedJobId].filter(
        (id): id is string => Boolean(id),
      );
      if (
        ids.some((id) => !TRACK_UUID.test(id)) ||
        new Set(ids).size !== ids.length
      )
        throw new Error("Invalid audio job ID");
      const snapshots = await Promise.all(
        ids.map((id) => tx.get(audioJobs().doc(id))),
      );
      const jobs = snapshots.map(
        (snapshot) => snapshot.data() as AudioJob | undefined,
      );
      if (
        jobs.some(
          (job, index) =>
            !job ||
            job.id !== ids[index] ||
            job.trackId !== trackId(release.id, key) ||
            job.trackKey !== key ||
            job.productId !== release.id ||
            (job.previousJobId && !TRACK_UUID.test(job.previousJobId)),
        )
      )
        throw new Error("Invalid associated audio job");
      tx.update(audioRef, { deleting: true });
      snapshots.forEach((snapshot) =>
        tx.update(snapshot.ref, { status: "cancelled" }),
      );
      return jobs as AudioJob[];
    });
    const objects = new Set<string>();
    for (const job of jobs) {
      objects.add(`release-audio/uploads/${job.id}/source`);
      objects.add(`release-audio/converted/${job.id}.webm`);
      if (job.previousJobId)
        objects.add(`release-audio/converted/${job.previousJobId}.webm`);
    }
    await Promise.all(
      [...objects].map((name) =>
        editorialBucket().file(name).delete({ ignoreNotFound: true }),
      ),
    );
    await editorialDb().runTransaction(async (tx) => {
      const [listSnapshot, audioSnapshot] = await Promise.all([
        tx.get(listRef),
        tx.get(audioRef),
      ]);
      const list = listSnapshot.data() as Tracklist | undefined;
      const audio = audioSnapshot.data() as AudioTrack | undefined;
      if (!audio && !list?.tracks.some((item) => item.id === key)) return;
      if (!list || list.productId !== release.id || !audio?.deleting)
        throw new Error("Track deletion state changed");
      tx.update(listRef, {
        tracks: list.tracks.filter((track) => track.id !== key),
      });
      tx.delete(audioRef);
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return editorialResponse(error);
  }
}
