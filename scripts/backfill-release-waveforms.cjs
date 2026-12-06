const {
  initializeApp,
  applicationDefault,
  cert,
  deleteApp,
} = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { createHash } = require("node:crypto");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { generateWaveform } = require("../functions/waveform.cjs");

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validWaveform = (value) =>
  Array.isArray(value) &&
  value.length === 600 &&
  value.every((point) => Number.isFinite(point) && point >= 0 && point <= 1);

async function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--apply"))
    throw new Error(
      "Usage: node --env-file=.env.local scripts/backfill-release-waveforms.cjs [--apply]",
    );
  const apply = args.includes("--apply");
  if (!process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_STORAGE_BUCKET)
    throw new Error("Firebase project and storage bucket are required");
  const credential =
    process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
      ? cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.split("\\n").join("\n"),
        })
      : applicationDefault();
  const app = initializeApp({
    projectId: process.env.FIREBASE_PROJECT_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    credential,
  });
  try {
    const db = getFirestore(app);
    const bucket = getStorage(app).bucket();
    const tracks = await db.collection("release_audio_tracks").get();
    let needed = 0;
    let updated = 0;
    let skipped = 0;
    for (const snapshot of tracks.docs) {
      const track = snapshot.data();
      const id = track.publishedJobId;
      if (!id || track.deleting) continue;
      if (
        !uuid.test(id) ||
        !uuid.test(track.id) ||
        typeof track.productId !== "string" ||
        snapshot.id !==
          createHash("sha256")
            .update(JSON.stringify([track.productId, track.id]))
            .digest("hex")
      )
        throw new Error(`Invalid published track ${snapshot.id}`);
      const jobRef = db.collection("release_audio_jobs").doc(id);
      const job = (await jobRef.get()).data();
      if (
        !job ||
        job.status !== "ready" ||
        job.id !== id ||
        job.trackId !== snapshot.id ||
        job.trackKey !== track.id ||
        job.productId !== track.productId
      )
        throw new Error(`Invalid published audio job ${id}`);
      if (job.waveform !== undefined) {
        if (!validWaveform(job.waveform))
          throw new Error(`Invalid existing waveform ${id}`);
        skipped++;
        continue;
      }
      needed++;
      if (!apply) continue;
      const directory = await mkdtemp(join(tmpdir(), "release-waveform-"));
      try {
        const path = join(directory, "audio.webm");
        await bucket.file(`release-audio/converted/${id}.webm`).download({
          destination: path,
        });
        const waveform = await generateWaveform(path);
        const saved = await db.runTransaction(async (tx) => {
          const [currentTrack, currentJob] = await Promise.all([
            tx.get(snapshot.ref),
            tx.get(jobRef),
          ]);
          const current = currentTrack.data();
          const latest = currentJob.data();
          if (
            !current ||
            current.deleting ||
            current.publishedJobId !== id ||
            current.id !== track.id ||
            current.productId !== track.productId ||
            !latest ||
            latest.status !== "ready" ||
            latest.id !== id ||
            latest.trackId !== snapshot.id ||
            latest.trackKey !== track.id ||
            latest.productId !== track.productId
          )
            return false;
          if (latest.waveform !== undefined) {
            if (!validWaveform(latest.waveform))
              throw new Error(`Invalid existing waveform ${id}`);
            return false;
          }
          tx.update(jobRef, { waveform });
          return true;
        });
        if (saved) updated++;
        else {
          skipped++;
          console.log(`Skipped changed audio ${id}`);
        }
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
    console.log(
      JSON.stringify({
        mode: apply ? "apply" : "dry-run",
        needed,
        updated,
        skipped,
      }),
    );
  } finally {
    await deleteApp(app);
  }
}

main().catch((error) => {
  console.error("[release-waveform] backfill failed", error);
  process.exitCode = 1;
});
