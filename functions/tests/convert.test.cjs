const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const ffmpeg = require("ffmpeg-static");
const ffprobe = require("ffprobe-static").path;
const { convertAudio } = require("../convert.cjs");

test("WAV, FLAC and MP3 convert to full-length WebM Opus; invalid formats are rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "audio-test-"));
  try {
    for (const extension of ["wav", "flac", "mp3"]) {
      const input = join(dir, `input.${extension}`);
      const output = join(dir, `${extension}.webm`);
      execFileSync(ffmpeg, [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=2",
        input,
      ]);
      await convertAudio(input, output, `input.${extension}`);
      const result = JSON.parse(
        execFileSync(
          ffprobe,
          [
            "-v",
            "error",
            "-show_entries",
            "format=format_name,duration:stream=codec_name",
            "-of",
            "json",
            output,
          ],
          { encoding: "utf8" },
        ),
      );
      assert.match(result.format.format_name, /webm/);
      assert.equal(result.streams[0].codec_name, "opus");
      assert.ok(Math.abs(Number(result.format.duration) - 2) < 0.1);
      await assert.rejects(
        convertAudio(
          input,
          join(dir, "invalid.webm"),
          `input.${extension === "wav" ? "flac" : "wav"}`,
        ),
      );
    }
    const bad = join(dir, "bad.wav");
    await writeFile(bad, "not audio");
    await assert.rejects(convertAudio(bad, join(dir, "bad.webm"), "bad.wav"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
