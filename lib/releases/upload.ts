"use client";

const CHUNK = 8 * 1024 * 1024;
type Result = { status: number; range: string | null };

function send(
  url: string,
  range: string,
  body: Blob | null,
  signal: AbortSignal,
  progress: (bytes: number) => void,
): Promise<Result> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    request.open("PUT", url);
    request.setRequestHeader("Content-Range", range);
    request.upload.onprogress = (event) => progress(event.loaded);
    request.onload = () => {
      signal.removeEventListener("abort", abort);
      resolve({
        status: request.status,
        range: request.getResponseHeader("Range"),
      });
    };
    request.onerror = () => {
      signal.removeEventListener("abort", abort);
      reject(new Error("Se interrumpió la conexión durante la carga."));
    };
    request.onabort = () => {
      signal.removeEventListener("abort", abort);
      reject(new Error("Carga cancelada."));
    };
    if (signal.aborted) {
      signal.removeEventListener("abort", abort);
      reject(new Error("Carga cancelada."));
      return;
    }
    request.send(body);
  });
}

function nextOffset(range: string | null): number {
  if (!range) return 0;
  const match = /^bytes=0-(\d+)$/.exec(range);
  if (!match) throw new Error("Respuesta inválida del almacenamiento.");
  return Number(match[1]) + 1;
}

export async function uploadAudio(
  url: string,
  file: File,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  let offset = 0;
  let attempts = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + CHUNK);
    try {
      const result = await send(
        url,
        `bytes ${offset}-${end - 1}/${file.size}`,
        file.slice(offset, end),
        signal,
        (bytes) =>
          progress(
            Math.min(100, Math.round(((offset + bytes) / file.size) * 100)),
          ),
      );
      if (result.status === 200 || result.status === 201) {
        progress(100);
        return;
      }
      if (result.status !== 308)
        throw new Error(`Error de carga (${result.status}).`);
      const next = nextOffset(result.range);
      if (next <= offset || next > file.size)
        throw new Error("Progreso de carga inválido.");
      offset = next;
      attempts = 0;
    } catch (error) {
      if (signal.aborted || ++attempts > 3) throw error;
      const state = await send(
        url,
        `bytes */${file.size}`,
        null,
        signal,
        () => {},
      );
      if (state.status === 200 || state.status === 201) {
        progress(100);
        return;
      }
      if (state.status !== 308)
        throw new Error(`No se pudo reanudar la carga (${state.status}).`);
      offset = nextOffset(state.range);
      if (offset > file.size) throw new Error("Progreso de carga inválido.");
    }
  }
  throw new Error("No se confirmó la finalización de la carga.");
}
