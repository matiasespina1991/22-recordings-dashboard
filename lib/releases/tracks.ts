import type { ReleaseTrack } from "./types";

export const TRACK_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MAX_TRACKS = 100;

export function trackFields(input: Record<string, unknown>) {
  function field(key: string, limit: number, required = false): string {
    const value = input[key];
    if (
      typeof value !== "string" ||
      value.trim().length > limit ||
      (required && !value.trim())
    )
      throw new Error(`Revisá el campo ${key}.`);
    return value.trim();
  }
  return {
    position: field("position", 20, true),
    title: field("title", 200, true),
    duration: field("duration", 20),
    vocalsBy: field("vocalsBy", 120),
    remixBy: field("remixBy", 120),
  };
}

export function positionAvailable(
  tracks: ReleaseTrack[],
  position: string,
  exceptId?: string,
) {
  return !tracks.some(
    (track) =>
      track.id !== exceptId &&
      track.position.toLocaleLowerCase("en") ===
        position.toLocaleLowerCase("en"),
  );
}

export function moveTrack(
  tracks: ReleaseTrack[],
  id: string,
  direction: -1 | 1,
) {
  const index = tracks.findIndex((track) => track.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= tracks.length)
    throw new Error("No se puede mover la pista.");
  const result = [...tracks];
  [result[index], result[target]] = [result[target]!, result[index]!];
  return result;
}

export function reorderTrack(
  tracks: ReleaseTrack[],
  id: string,
  targetId: string,
  expectedOrder: string[],
) {
  if (
    expectedOrder.length !== tracks.length ||
    tracks.some((track, index) => track.id !== expectedOrder[index])
  )
    throw new Error(
      "El orden cambió. Actualiza la lista e inténtalo de nuevo.",
    );
  const from = tracks.findIndex((track) => track.id === id);
  const to = tracks.findIndex((track) => track.id === targetId);
  if (from < 0 || to < 0) throw new Error("No se puede mover la pista.");
  const result = [...tracks];
  const [track] = result.splice(from, 1);
  result.splice(to, 0, track!);
  return result;
}
