import { NextResponse } from "next/server";
import { assertSameOrigin, requireEditor } from "lib/auth/session";
import { editorialBucket, editorialDb } from "lib/content/firebase-admin";
import { editorialResponse } from "lib/content/http";
import { EditorialError } from "lib/content/validation";
import { getRelease } from "lib/releases/catalog";
import { audioJobs, audioTracks, trackId } from "lib/releases/repository";
import { audioRange } from "lib/releases/range";
import type { AudioJob, AudioTrack } from "lib/releases/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    const handle = new URL(request.url).searchParams.get("handle");
    if (!UUID.test(id) || !handle)
      throw new EditorialError("Audio no encontrado.", 404);
    const release = await getRelease(handle);
    const snapshot = await audioJobs().doc(id).get();
    const job = snapshot.data() as AudioJob | undefined;
    if (!job || job.status !== "ready" || job.productId !== release.id)
      throw new EditorialError("Audio no encontrado.", 404);
    if (
      !UUID.test(job.trackKey) ||
      job.trackId !== trackId(release.id, job.trackKey)
    )
      throw new Error("Invalid stored audio job");
    const track = (await audioTracks().doc(job.trackId).get()).data() as
      | AudioTrack
      | undefined;
    if (
      !track ||
      track.id !== job.trackKey ||
      track.productId !== release.id ||
      track.deleting ||
      track.publishedJobId !== id
    )
      throw new EditorialError("Audio no encontrado.", 404);

    const file = editorialBucket().file(`release-audio/converted/${id}.webm`);
    const [metadata] = await file.getMetadata();
    const size = Number(metadata.size);
    if (!Number.isSafeInteger(size) || size <= 0)
      throw new Error("Invalid audio object size");
    const range = audioRange(request.headers.get("range"), size);
    if (!range)
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${size}` },
      });
    const stream = file.createReadStream({
      start: range.start,
      end: range.end,
    });
    const iterator = stream[Symbol.asyncIterator]();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await iterator.next();
          if (next.done) controller.close();
          else controller.enqueue(next.value);
        } catch (error) {
          controller.error(error);
        }
      },
      cancel() {
        stream.destroy();
      },
    });
    const headers: Record<string, string> = {
      "Content-Type": "audio/webm",
      "Content-Length": String(range.end - range.start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-Content-Type-Options": "nosniff",
    };
    if (range.partial)
      headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    return new NextResponse(body, {
      status: range.partial ? 206 : 200,
      headers,
    });
  } catch (error) {
    return editorialResponse(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireEditor();
    const { id } = await params;
    if (!UUID.test(id)) throw new EditorialError("Audio inválido.");
    const jobRef = audioJobs().doc(id);
    await editorialDb().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(jobRef);
      const current = snapshot.data() as AudioJob | undefined;
      if (!current) throw new EditorialError("Audio no encontrado.", 404);
      if (current.id !== id || !/^[0-9a-f]{64}$/.test(current.trackId))
        throw new Error("Invalid stored audio job");
      const trackRef = audioTracks().doc(current.trackId);
      const track = (await transaction.get(trackRef)).data() as
        | AudioTrack
        | undefined;
      if (current.status === "cancelled") return;
      if (!track) throw new EditorialError("Pista no encontrada.", 404);
      if (track.pendingJobId !== id && track.publishedJobId !== id)
        throw new EditorialError("El audio ya no está asociado.", 409);
      transaction.update(jobRef, { status: "cancelled" });
    });
    await Promise.all([
      editorialBucket()
        .file(`release-audio/uploads/${id}/source`)
        .delete({ ignoreNotFound: true }),
      editorialBucket()
        .file(`release-audio/converted/${id}.webm`)
        .delete({ ignoreNotFound: true }),
    ]);
    await editorialDb().runTransaction(async (transaction) => {
      const snapshot = await transaction.get(jobRef);
      const current = snapshot.data() as AudioJob | undefined;
      if (!current || current.status !== "cancelled")
        throw new Error("Audio deletion state changed");
      const trackRef = audioTracks().doc(current.trackId);
      const track = (await transaction.get(trackRef)).data() as
        | AudioTrack
        | undefined;
      if (!track) return;
      const changes: Partial<AudioTrack> = {};
      if (track.pendingJobId === id) changes.pendingJobId = null;
      if (track.publishedJobId === id) changes.publishedJobId = null;
      if (Object.keys(changes).length) transaction.update(trackRef, changes);
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return editorialResponse(error);
  }
}
