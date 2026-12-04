import type { AudioJob } from "./types";

type StatusInput = {
  deleting: boolean;
  removingAudio: boolean;
  published: boolean;
  pending: AudioJob | null;
  uploadCompletedAt: string | null;
  uploadProgress: number | null;
};

export function audioStatus(track: StatusInput, now: number) {
  if (track.deleting)
    return {
      kind: "warning",
      label: "Eliminación pendiente",
      detail: "No se pudo eliminar la pista. Inténtalo de nuevo.",
    } as const;
  if (track.removingAudio)
    return {
      kind: "warning",
      label: "Eliminación pendiente",
      detail: "No se pudo quitar el audio. Inténtalo de nuevo.",
    } as const;
  if (track.uploadProgress !== null)
    return {
      kind: "active",
      label: `Subiendo ${track.uploadProgress}%`,
      detail: "",
    } as const;
  if (track.pending?.status === "failed")
    return {
      kind: "warning",
      label: "Error de conversión",
      detail: track.pending.error || "No se pudo convertir el audio.",
    } as const;
  if (track.pending?.status === "processing") {
    if (
      typeof track.pending.leaseUntil === "number" &&
      track.pending.leaseUntil < now
    )
      return {
        kind: "warning",
        label: "Conversión demorada",
        detail: "La conversión no ha terminado. Revisa el procesador de audio.",
      } as const;
    return { kind: "active", label: "Convirtiendo audio", detail: "" } as const;
  }
  if (track.pending?.status === "uploading") {
    if (!track.uploadCompletedAt)
      return {
        kind: "waiting",
        label: "Esperando archivo",
        detail: "La carga aún no se ha completado.",
      } as const;
    if (now - Date.parse(track.uploadCompletedAt) >= 120_000)
      return {
        kind: "warning",
        label: "Conversión demorada",
        detail:
          "El archivo está guardado, pero la conversión aún no ha comenzado.",
      } as const;
    return {
      kind: "waiting",
      label: "Esperando conversión",
      detail: "",
    } as const;
  }
  return track.published
    ? ({ kind: "ready", label: "Audio disponible", detail: "" } as const)
    : ({ kind: "empty", label: "Sin audio", detail: "" } as const);
}
