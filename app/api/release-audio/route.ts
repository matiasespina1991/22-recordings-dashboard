import { NextResponse } from "next/server";
import { editorialResponse } from "lib/content/http";
import { EditorialError } from "lib/content/validation";
import { getRelease } from "lib/releases/catalog";
import { getTrackStates } from "lib/releases/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const handle = new URL(request.url).searchParams.get("handle");
    if (!handle) throw new EditorialError("Release inválido.");
    const release = await getRelease(handle);
    const states = await getTrackStates(release);
    const tracks = states
      .filter((track) => !track.deleting)
      .map((track) => ({
        id: track.id,
        position: track.position,
        title: track.title,
        duration: track.duration,
        vocalsBy: track.vocalsBy,
        remixBy: track.remixBy,
        waveform: track.published ? track.waveform : null,
        url:
          track.published && track.publishedJobId
            ? `/api/release-audio/${track.publishedJobId}?handle=${encodeURIComponent(handle)}`
            : null,
      }));
    return NextResponse.json(
      { tracks },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return editorialResponse(error);
  }
}
