import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  moveTrack,
  positionAvailable,
  reorderTrack,
  trackFields,
} from "../lib/releases/tracks";
import type { ReleaseTrack } from "../lib/releases/types";

const first: ReleaseTrack = {
  id: "11111111-1111-4111-8111-111111111111",
  position: "A1",
  title: "First",
  duration: "",
  vocalsBy: "",
  remixBy: "",
  version: 1,
};
const second: ReleaseTrack = {
  id: "22222222-2222-4222-8222-222222222222",
  position: "A2",
  title: "Second",
  duration: "",
  vocalsBy: "",
  remixBy: "",
  version: 1,
};

test("track positions are unique and track fields are validated", () => {
  const tracks = [first, second];
  assert.equal(positionAvailable(tracks, "a1"), false);
  assert.equal(positionAvailable(tracks, "A1", first.id), true);
  assert.deepEqual(
    trackFields({
      position: " A1 ",
      title: " First ",
      duration: "",
      vocalsBy: "",
      remixBy: "",
    }),
    { position: "A1", title: "First", duration: "", vocalsBy: "", remixBy: "" },
  );
  assert.throws(() =>
    trackFields({
      position: " ",
      title: "First",
      duration: "",
      vocalsBy: "",
      remixBy: "",
    }),
  );
  assert.throws(() =>
    trackFields({
      position: "A1",
      title: " ",
      duration: "",
      vocalsBy: "",
      remixBy: "",
    }),
  );
  assert.throws(() =>
    trackFields({
      position: "A1",
      title: "x".repeat(201),
      duration: "",
      vocalsBy: "",
      remixBy: "",
    }),
  );
});

test("drag reorder preserves identities and rejects stale or missing targets", () => {
  const third = {
    ...first,
    id: "33333333-3333-4333-8333-333333333333",
    position: "B1",
  };
  const tracks = [first, second, third];
  const expected = tracks.map((track) => track.id);
  assert.deepEqual(
    reorderTrack(tracks, first.id, third.id, expected).map((track) => track.id),
    [second.id, third.id, first.id],
  );
  assert.deepEqual(
    reorderTrack(tracks, third.id, first.id, expected).map((track) => track.id),
    [third.id, first.id, second.id],
  );
  assert.throws(() =>
    reorderTrack(tracks, first.id, second.id, [second.id, first.id, third.id]),
  );
  assert.throws(() =>
    reorderTrack(tracks, first.id, second.id, [first.id, second.id]),
  );
  assert.throws(() => reorderTrack(tracks, "missing", second.id, expected));
  assert.throws(() => reorderTrack(tracks, first.id, "missing", expected));
  assert.deepEqual(
    tracks.map((track) => track.id),
    expected,
  );
});

test("reordering preserves track identities and rejects invalid moves", () => {
  const tracks = [first, second];
  assert.deepEqual(
    moveTrack(tracks, first.id, 1).map((track) => track.id),
    [second.id, first.id],
  );
  assert.deepEqual(
    tracks.map((track) => track.id),
    [first.id, second.id],
  );
  assert.throws(() => moveTrack(tracks, first.id, -1));
  assert.throws(() => moveTrack(tracks, "missing", 1));
});
