import { strict as assert } from "node:assert";
import { test } from "node:test";
import { audioStatus } from "../lib/releases/audio-status";
import type { AudioJob } from "../lib/releases/types";

const now = Date.parse("2026-01-01T12:00:00Z");
const pending: AudioJob = {
  id: "11111111-1111-4111-8111-111111111111",
  trackId: "track",
  trackKey: "track",
  productId: "product",
  size: 10,
  filename: "track.wav",
  status: "uploading",
  createdAt: "2026-01-01T11:00:00Z",
};
const base = {
  deleting: false,
  removingAudio: false,
  published: false,
  pending,
  uploadCompletedAt: null,
  uploadProgress: null,
};

test("upload status distinguishes an incomplete upload from a stalled conversion", () => {
  assert.equal(audioStatus(base, now).label, "Esperando archivo");
  assert.equal(
    audioStatus({ ...base, uploadProgress: 42 }, now).label,
    "Subiendo 42%",
  );
  assert.equal(
    audioStatus({ ...base, uploadCompletedAt: "2026-01-01T11:59:30Z" }, now)
      .label,
    "Esperando conversión",
  );
  const delayed = audioStatus(
    { ...base, uploadCompletedAt: "2026-01-01T11:57:59Z" },
    now,
  );
  assert.equal(delayed.label, "Conversión demorada");
  assert.match(delayed.detail, /archivo está guardado/);
});

test("processing status reports expired leases and preserves errors", () => {
  assert.equal(
    audioStatus(
      {
        ...base,
        pending: { ...pending, status: "processing", leaseUntil: now + 1 },
      },
      now,
    ).label,
    "Convirtiendo audio",
  );
  assert.equal(
    audioStatus(
      {
        ...base,
        pending: { ...pending, status: "processing", leaseUntil: now - 1 },
      },
      now,
    ).label,
    "Conversión demorada",
  );
  assert.equal(
    audioStatus(
      {
        ...base,
        pending: { ...pending, status: "failed", error: "Archivo inválido" },
      },
      now,
    ).detail,
    "Archivo inválido",
  );
});
