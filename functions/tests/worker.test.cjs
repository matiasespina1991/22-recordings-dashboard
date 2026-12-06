const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { writeFile } = require("node:fs/promises");
const Module = require("node:module");

const id = "11111111-1111-4111-8111-111111111111";
const old = "22222222-2222-4222-8222-222222222222";
const trackKey = "33333333-3333-4333-8333-333333333333";
const productId = "gid://shopify/Product/123";
const trackId = createHash("sha256")
  .update(JSON.stringify([productId, trackKey]))
  .digest("hex");
const source = `release-audio/uploads/${id}/source`;
const output = `release-audio/converted/${id}.webm`;
const oldOutput = `release-audio/converted/${old}.webm`;

function fixture(onUpload, onWaveform) {
  const records = new Map([
    [
      `release_audio_jobs/${id}`,
      {
        id,
        trackId,
        trackKey,
        productId,
        size: 4,
        filename: "test.wav",
        status: "uploading",
      },
    ],
    [
      `release_audio_tracks/${trackId}`,
      {
        id: trackKey,
        productId,
        pendingJobId: id,
        publishedJobId: old,
        deleting: false,
      },
    ],
  ]);
  const objects = new Set([source, oldOutput]);
  const ref = (path) => ({
    path,
    get: async () => ({
      data: () => structuredClone(records.get(path)),
      ref: ref(path),
    }),
  });
  const db = {
    collection: (name) => ({ doc: (key) => ref(`${name}/${key}`) }),
    runTransaction: async (fn) =>
      fn({
        get: (document) => document.get(),
        update: (document, changes) =>
          Object.assign(records.get(document.path), changes),
      }),
  };
  const bucket = {
    file: (name) => ({
      name,
      delete: async () => {
        objects.delete(name);
      },
      download: async ({ destination }) => {
        await writeFile(destination, "test");
      },
    }),
    upload: async (_file, { destination }) => {
      objects.add(destination);
      if (onUpload) await onUpload(records);
    },
  };
  const original = Module._load;
  const path = require.resolve("../index.cjs");
  delete require.cache[path];
  Module._load = function (request, ...args) {
    if (request === "firebase-functions/v2/storage")
      return { onObjectFinalized: (_options, handler) => handler };
    if (request === "firebase-admin/app") return { initializeApp() {} };
    if (request === "firebase-admin/firestore")
      return { getFirestore: () => db };
    if (request === "firebase-admin/storage")
      return { getStorage: () => ({ bucket: () => bucket }) };
    if (request === "./convert.cjs")
      return {
        convertAudio: async (_input, outputPath) =>
          writeFile(outputPath, "converted"),
      };
    if (request === "./waveform.cjs")
      return {
        generateWaveform: async () => {
          if (onWaveform) await onWaveform();
          return Array(600).fill(0.5);
        },
      };
    return original.call(this, request, ...args);
  };
  let handler;
  try {
    handler = require("../index.cjs").convertReleaseAudio;
  } finally {
    Module._load = original;
    delete require.cache[path];
  }
  return {
    records,
    objects,
    run: () => handler({ data: { name: source, bucket: "test", size: "4" } }),
  };
}

test("publishes replacement before removing original and previous audio", async () => {
  const f = fixture();
  await f.run();
  const job = f.records.get(`release_audio_jobs/${id}`);
  const track = f.records.get(`release_audio_tracks/${trackId}`);
  assert.equal(job.status, "ready");
  assert.deepEqual(job.waveform, Array(600).fill(0.5));
  assert.equal(track.publishedJobId, id);
  assert.equal(track.pendingJobId, null);
  assert.equal(f.objects.has(output), true);
  assert.equal(f.objects.has(source), false);
  assert.equal(f.objects.has(oldOutput), false);
  f.objects.add(source);
  f.objects.add(oldOutput);
  await f.run();
  assert.equal(f.objects.has(source), false);
  assert.equal(f.objects.has(oldOutput), false);
  assert.equal(f.objects.has(output), true);
});

test("cancellation during conversion never publishes the new audio", async () => {
  const f = fixture((records) => {
    records.get(`release_audio_jobs/${id}`).status = "cancelled";
    records.get(`release_audio_tracks/${trackId}`).pendingJobId = null;
  });
  await f.run();
  assert.equal(
    f.records.get(`release_audio_tracks/${trackId}`).publishedJobId,
    old,
  );
  assert.equal(f.objects.has(output), false);
  assert.equal(f.objects.has(source), false);
  assert.equal(f.objects.has(oldOutput), true);
});

test("editing a track while conversion runs preserves the audio association", async () => {
  const f = fixture((records) => {
    const track = records.get(`release_audio_tracks/${trackId}`);
    track.position = "B2";
    track.title = "Renamed";
  });
  await f.run();
  assert.equal(
    f.records.get(`release_audio_tracks/${trackId}`).publishedJobId,
    id,
  );
  assert.equal(f.objects.has(output), true);
});

test("a track being deleted cannot publish an in-flight conversion", async () => {
  const f = fixture((records) => {
    records.get(`release_audio_tracks/${trackId}`).deleting = true;
  });
  await f.run();
  assert.equal(
    f.records.get(`release_audio_tracks/${trackId}`).publishedJobId,
    old,
  );
  assert.equal(f.objects.has(output), false);
});

test("failure after uploading output retains original and cleans the unpublished output", async (t) => {
  t.mock.method(console, "error", () => {});
  const f = fixture(() => {
    throw new Error("storage failure");
  });

  await f.run();
  assert.equal(f.records.get(`release_audio_jobs/${id}`).status, "failed");
  assert.equal(
    f.records.get(`release_audio_tracks/${trackId}`).publishedJobId,
    old,
  );
  assert.equal(f.objects.has(output), false);
  assert.equal(f.objects.has(source), true);
  assert.equal(f.objects.has(oldOutput), true);
});

test("waveform failure leaves the previously published audio available", async (t) => {
  t.mock.method(console, "error", () => {});
  const f = fixture(null, () => {
    throw new Error("waveform failure");
  });
  await f.run();
  assert.equal(f.records.get(`release_audio_jobs/${id}`).status, "failed");
  assert.equal(
    f.records.get(`release_audio_tracks/${trackId}`).publishedJobId,
    old,
  );
  assert.equal(f.objects.has(output), false);
  assert.equal(f.objects.has(source), true);
  assert.equal(f.objects.has(oldOutput), true);
});
