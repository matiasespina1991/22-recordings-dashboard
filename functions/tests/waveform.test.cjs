const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { convertAudio } = require("../convert.cjs");
const { generateWaveform } = require("../waveform.cjs");

test("generates normalized peaks from the converted audio including the right channel", async () => {
  const directory = await mkdtemp(join(tmpdir(), "waveform-test-"));
  try {
    const rate = 16000;
    const frames = rate * 2;
    const bytes = Buffer.alloc(44 + frames * 4);
    bytes.write("RIFF", 0);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.write("WAVEfmt ", 8);
    bytes.writeUInt32LE(16, 16);
    bytes.writeUInt16LE(1, 20);
    bytes.writeUInt16LE(2, 22);
    bytes.writeUInt32LE(rate, 24);
    bytes.writeUInt32LE(rate * 4, 28);
    bytes.writeUInt16LE(4, 32);
    bytes.writeUInt16LE(16, 34);
    bytes.write("data", 36);
    bytes.writeUInt32LE(frames * 4, 40);
    for (let i = 0; i < frames; i++) {
      const amplitude = i < rate ? 2000 : 16000;
      bytes.writeInt16LE(Math.round(amplitude * Math.sin(i * 0.2)), 46 + i * 4);
    }
    const input = join(directory, "input.wav");
    const output = join(directory, "audio.webm");
    await writeFile(input, bytes);
    await convertAudio(input, output, "input.wav");
    const peaks = await generateWaveform(output);
    assert.equal(peaks.length, 600);
    assert.equal(Math.max(...peaks), 1);
    assert.ok(peaks.slice(20, 280).every((point) => point < 0.25));
    assert.ok(peaks.slice(320, 580).every((point) => point > 0.75));
    await assert.rejects(generateWaveform(input + ".missing"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
