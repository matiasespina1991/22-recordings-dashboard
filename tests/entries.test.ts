import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyEntry,
  validateEntry,
  type EventContent,
} from "../lib/content/entries.ts";
import {
  entryReferences,
  nextEntry,
  assertDeletableEvent,
  removeEntryReferences,
} from "../lib/content/entry-publication.ts";
const image = {
  id: "abc-12345678-1234-1234-1234-123456789abc",
  alt: "Dance floor",
};
function valid(): EventContent {
  return {
    ...emptyEntry("events", "night-one").draft,
    kind: "events",
    title: "Night",
    summary: "Summary",
    body: "Body",
    cover: image,
    gallery: [],
    startsAt: "2026-11-14T23:00:00+01:00",
    endsAt: "2026-11-15T06:00:00+01:00",
    timeZone: "Europe/Madrid",
    venue: "Venue",
    address: "",
    city: "Barcelona",
    country: "Spain",
    region: "",
    postalCode: "",
    lineup: ["Artist"],
    eventType: "Club night",
    ticketStatus: "available",
    ticketUrl: "",
    price: "",
    websiteUrl: "",
    facebookUrl: "",
    contactEmail: "",
  };
}
test("Incomplete drafts can be saved; incomplete events cannot be published", () => {
  const draft = emptyEntry("events", "night-one").draft;
  assert.doesNotThrow(() => validateEntry(draft, "events", "night-one", false));
  assert.throws(() => validateEntry(draft, "events", "night-one", true));
});
test("Events normalize offsets to UTC and reject reversed or missing-zone dates", () => {
  const entry = validateEntry(
    valid(),
    "events",
    "night-one",
    true,
  ) as EventContent;
  assert.equal(entry.startsAt, "2026-11-14T22:00:00.000Z");
  assert.throws(() =>
    validateEntry(
      { ...valid(), endsAt: "2026-11-14T20:00:00Z" },
      "events",
      "night-one",
      true,
    ),
  );
  assert.throws(() =>
    validateEntry(
      { ...valid(), startsAt: "2026-11-14T23:00:00" },
      "events",
      "night-one",
      true,
    ),
  );
});
test("Reject active URL schemes, invalid timezone and changed slugs", () => {
  for (const patch of [
    { ticketUrl: "javascript:alert(1)" },
    { startsAt: "2026-02-31T20:00:00Z" },
    { timeZone: "Not/AZone" },
    { slug: "other" },
  ])
    assert.throws(() =>
      validateEntry({ ...valid(), ...patch }, "events", "night-one", true),
    );
});
test("Event Instagram links are optional, preserve queries and use Instagram HTTPS URLs", () => {
  const instagramUrl = "https://www.instagram.com/p/Dbqkx1wAqf0/?img_index=1";
  const result = validateEntry(
    { ...valid(), instagramUrl },
    "events",
    "night-one",
    true,
  ) as EventContent;
  assert.equal(result.instagramUrl, instagramUrl);
  const legacy = valid();
  delete legacy.instagramUrl;
  assert.equal(
    (validateEntry(legacy, "events", "night-one", true) as EventContent)
      .instagramUrl,
    "",
  );
  for (const url of [
    "http://instagram.com/p/1",
    "https://instagram.com.evil.example/p/1",
    "https://user:pass@instagram.com/p/1",
    "javascript:alert(1)",
  ])
    assert.throws(() =>
      validateEntry(
        { ...valid(), instagramUrl: url },
        "events",
        "night-one",
        true,
      ),
    );
});
test("Missing image descriptions use the title without replacing custom descriptions", () => {
  const input = {
    ...valid(),
    title: "  Night  ",
    cover: { ...image, alt: "" },
    gallery: [
      { ...image, alt: "  " },
      { ...image, alt: "Crowd" },
    ],
  };
  const result = validateEntry(input, "events", "night-one", true);
  assert.equal(result.cover?.alt, "Night");
  assert.deepEqual(
    result.gallery.map((photo) => photo.alt),
    ["Night", "Crowd"],
  );
  const draft = {
    ...emptyEntry("artists", "artist").draft,
    cover: { ...image, alt: "" },
  };
  assert.equal(validateEntry(draft, "artists", "artist", false).cover?.alt, "");
  const artist = {
    ...draft,
    title: "Artist",
    summary: "Summary",
    body: "Bio",
    residence: "Barcelona",
  };
  assert.equal(
    validateEntry(artist, "artists", "artist", true).cover?.alt,
    "Artist",
  );
});
test("Publish/save/unpublish preserve public snapshot and detect concurrent edits", () => {
  const current = emptyEntry("events", "night-one"),
    content = valid();
  const live = nextEntry(current, content, 0, "publish", "uid", "now");
  const draft = nextEntry(
    live,
    { ...content, title: "Edited" },
    1,
    "save",
    "uid",
    "later",
  );
  assert.equal(draft.published?.title, "Night");
  assert.throws(() => nextEntry(draft, content, 1, "publish", "uid", "later"));
  const withdrawn = nextEntry(
    draft,
    draft.draft,
    2,
    "unpublish",
    "uid",
    "later",
  );
  assert.equal(withdrawn.published, null);
  assert.equal(withdrawn.draft.title, "Edited");
});
test("Cover/gallery refs keep other content protected while withdrawn assets lose public reference", () => {
  const content = valid();
  content.gallery = [image];
  const live = nextEntry(
    emptyEntry("events", "night-one"),
    content,
    0,
    "publish",
    "uid",
    "now",
  );
  assert.deepEqual(entryReferences(image.id, live, ["about:published"]), [
    "about:published",
    "events:night-one:draft",
    "events:night-one:published",
  ]);
  const withdrawn = nextEntry(live, content, 1, "unpublish", "uid", "later");
  assert.deepEqual(
    entryReferences(image.id, withdrawn, [
      "about:published",
      "events:night-one:published",
    ]),
    ["about:published", "events:night-one:draft"],
  );
});
test("Only an existing, unchanged, unpublished event can be deleted", () => {
  const draft = nextEntry(
    emptyEntry("events", "night-one"),
    valid(),
    0,
    "save",
    "uid",
    "now",
  );
  assert.doesNotThrow(() => assertDeletableEvent(draft, 1));
  assert.throws(() => assertDeletableEvent(null, 1));
  assert.throws(() => assertDeletableEvent(draft, 0));
  assert.throws(() =>
    assertDeletableEvent({ ...draft, published: draft.draft }, 1),
  );
  assert.throws(() => assertDeletableEvent(emptyEntry("artists", "artist"), 0));
});
test("Deleting an event removes only its own media references", () => {
  assert.deepEqual(
    removeEntryReferences(
      [
        "events:night-one:draft",
        "events:night-one:published",
        "events:night-one-more:draft",
        "about:published",
      ],
      "events",
      "night-one",
    ),
    ["events:night-one-more:draft", "about:published"],
  );
});
test("Artists require residence, biography and principal photo before publication", () => {
  const draft = emptyEntry("artists", "conversation").draft;
  assert.doesNotThrow(() =>
    validateEntry(draft, "artists", "conversation", false),
  );
  assert.throws(() => validateEntry(draft, "artists", "conversation", true));
  assert.doesNotThrow(() =>
    validateEntry(
      {
        ...draft,
        title: "Conversation",
        summary: "Summary",
        body: "Body",
        cover: image,
        residence: "Barcelona, Spain",
      },
      "artists",
      "conversation",
      true,
    ),
  );
});
test("Artist links validate platforms, HTTPS and duplicate URLs", () => {
  const content = {
    ...emptyEntry("artists", "artist").draft,
    residence: "Barcelona",
    live: true,
    rosterOrder: 3,
    links: [
      {
        platform: "soundcloud",
        url: "https://soundcloud.com/example",
        label: "SoundCloud",
      },
    ],
  };
  assert.doesNotThrow(() => validateEntry(content, "artists", "artist", false));
  assert.throws(() =>
    validateEntry(
      {
        ...content,
        links: [
          { platform: "soundcloud", url: "https://evil.example", label: "" },
        ],
      },
      "artists",
      "artist",
      false,
    ),
  );
  assert.throws(() =>
    validateEntry(
      { ...content, links: [...content.links, ...content.links] },
      "artists",
      "artist",
      false,
    ),
  );
});

test("Artist accent color is optional, validated and retained through publication", () => {
  const draft = emptyEntry("artists", "accent-artist").draft;
  const parse = (color?: unknown) =>
    validateEntry(
      { ...draft, ...(color === undefined ? {} : { accentColor: color }) },
      "artists",
      "accent-artist",
      false,
    );
  assert.equal(
    (parse() as import("../lib/content/entries.ts").ArtistContent).accentColor,
    "",
  );
  assert.equal(
    (parse("#Aa22FF") as import("../lib/content/entries.ts").ArtistContent)
      .accentColor,
    "#aa22ff",
  );
  assert.equal(
    (parse("") as import("../lib/content/entries.ts").ArtistContent)
      .accentColor,
    "",
  );
  const current = emptyEntry("artists", "accent-artist");
  const colored = parse("#Aa22FF");
  const published = nextEntry(
    current,
    colored,
    0,
    "publish",
    "editor",
    "2026-12-08T10:00:00Z",
  );
  assert.equal(
    (published.published as import("../lib/content/entries.ts").ArtistContent)
      .accentColor,
    "#aa22ff",
  );
  const saved = nextEntry(
    published,
    parse(""),
    1,
    "save",
    "editor",
    "2026-12-08T11:00:00Z",
  );
  assert.equal(
    (saved.published as import("../lib/content/entries.ts").ArtistContent)
      .accentColor,
    "#aa22ff",
  );
  const cleared = nextEntry(
    saved,
    parse(""),
    2,
    "publish",
    "editor",
    "2026-12-08T12:00:00Z",
  );
  assert.equal(
    (cleared.published as import("../lib/content/entries.ts").ArtistContent)
      .accentColor,
    "",
  );
  for (const invalid of ["red", "#fff", "#123456; color:red", 123])
    assert.throws(() => parse(invalid));
});
