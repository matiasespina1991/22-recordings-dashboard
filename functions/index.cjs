const { onObjectFinalized } = require("firebase-functions/v2/storage");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const { convertAudio } = require("./convert.cjs");
const { generateWaveform } = require("./waveform.cjs");

initializeApp();
const db = getFirestore();
const tracks = db.collection("release_audio_tracks");
const jobs = db.collection("release_audio_jobs");
const maxBytes = 500 * 1024 * 1024;
const validId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

exports.convertReleaseAudio = onObjectFinalized(
  {
    region: "europe-west4",
    memory: "2GiB",
    timeoutSeconds: 540,
    concurrency: 1,
    retry: true,
  },
  async (event) => {
    const object = event.data;
    const match = /^release-audio\/uploads\/([^/]+)\/source$/.exec(
      object.name || "",
    );
    if (!match || !validId.test(match[1])) return;
    const id = match[1];
    const bucket = getStorage().bucket(object.bucket);
    const source = bucket.file(object.name);
    const jobRef = jobs.doc(id);
    const state = await db.runTransaction(async (tx) => {
      const snap = await tx.get(jobRef);
      const job = snap.data();
      if (!job) return { action: "discard" };
      if (
        job.id !== id ||
        typeof job.productId !== "string" ||
        typeof job.trackKey !== "string" ||
        !validId.test(job.trackKey) ||
        job.trackId !==
          createHash("sha256")
            .update(JSON.stringify([job.productId, job.trackKey]))
            .digest("hex") ||
        (job.previousJobId && !validId.test(job.previousJobId))
      )
        throw new Error(`Invalid audio job ${id}`);
      const trackRef = tracks.doc(job.trackId);
      const track = (await tx.get(trackRef)).data();
      if (job.status === "ready") return { action: "cleanup", job };
      if (
        !track ||
        track.productId !== job.productId ||
        track.id !== job.trackKey ||
        track.deleting ||
        track.pendingJobId !== id ||
        job.status === "cancelled"
      )
        return { action: "discard" };
      if (job.status === "failed") return { action: "failed" };
      if (job.status === "processing" && job.leaseUntil > Date.now())
        throw new Error("Audio job is already processing");
      tx.update(jobRef, {
        status: "processing",
        leaseUntil: Date.now() + 600000,
      });
      return { action: "convert", job };
    });
    const destination = bucket.file(`release-audio/converted/${id}.webm`);
    if (state.action === "failed") {
      await destination.delete({ ignoreNotFound: true });
      return;
    }
    if (state.action === "discard") {
      await source.delete({ ignoreNotFound: true });
      await destination.delete({ ignoreNotFound: true });
      return;
    }
    if (state.action === "cleanup") {
      await source.delete({ ignoreNotFound: true });
      if (state.job.previousJobId)
        await bucket
          .file(`release-audio/converted/${state.job.previousJobId}.webm`)
          .delete({ ignoreNotFound: true });
      return;
    }

    const job = state.job;
    let directory;
    try {
      const size = Number(object.size);
      if (
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > maxBytes ||
        size !== job.size
      )
        throw new Error("Invalid source size");
      directory = await mkdtemp(join(tmpdir(), "release-audio-"));
      const input = join(directory, "source");
      const output = join(directory, "audio.webm");
      await source.download({ destination: input });
      await convertAudio(input, output, job.filename);
      const waveform = await generateWaveform(output);
      await bucket.upload(output, {
        destination: destination.name,
        metadata: {
          contentType: "audio/webm",
          cacheControl: "private, no-store",
        },
      });
      const published = await db.runTransaction(async (tx) => {
        const [jobSnapshot, trackSnapshot] = await Promise.all([
          tx.get(jobRef),
          tx.get(tracks.doc(job.trackId)),
        ]);
        const currentJob = jobSnapshot.data();
        const track = trackSnapshot.data();
        if (
          currentJob?.status !== "processing" ||
          track?.pendingJobId !== id ||
          track.productId !== job.productId ||
          track.id !== job.trackKey ||
          track.deleting
        )
          return false;
        if (track.publishedJobId && !validId.test(track.publishedJobId))
          throw new Error("Invalid published audio ID");
        tx.update(trackSnapshot.ref, {
          publishedJobId: id,
          pendingJobId: null,
        });
        tx.update(jobRef, {
          status: "ready",
          waveform,
          previousJobId: track.publishedJobId || null,
          leaseUntil: null,
        });
        return true;
      });
      if (!published) {
        await destination.delete({ ignoreNotFound: true });
        await source.delete({ ignoreNotFound: true });
        return;
      }
    } catch (error) {
      console.error("[release-audio] conversion failed", id, error);
      const currentStatus = await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(jobRef);
        const status = snapshot.data()?.status;
        if (status === "processing")
          tx.update(jobRef, {
            status: "failed",
            leaseUntil: null,
            error:
              "No se pudo convertir el audio. Revisá el archivo y volvé a subirlo.",
          });
        return status;
      });
      if (currentStatus === "ready") throw error;
      await destination.delete({ ignoreNotFound: true });
      if (currentStatus === "cancelled")
        await source.delete({ ignoreNotFound: true });
      return;
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true });
    }
    await source.delete({ ignoreNotFound: true });
    const finished = (await jobRef.get()).data();
    if (finished?.previousJobId)
      await bucket
        .file(`release-audio/converted/${finished.previousJobId}.webm`)
        .delete({ ignoreNotFound: true });
  },
);
