# 22Recordings Dashboard

Independent Next.js application, a sibling of `../web`. The shell, tables,
forms, Quill editor and media library derive from the Error404 dashboard.
Its content model and Firebase configuration belong exclusively to 22Recordings.

## Development

Use Node 24.12 or newer and npm. With nvm, run `nvm install` and `nvm use` first:

```sh
npm ci
npm run dev
```

Open http://localhost:3002/login. The public website remains on port 3000.
Local `.env.local` is configured for project `recordings-9108f`, with
`matiasespina1991@gmail.com` allowed to enter. Change `DASHBOARD_ADMIN_EMAILS` to
manage access; Google accounts must have verified email. Google provider is
enabled in Firebase. No authentication bypass exists.

## Modules

- `/events`: event table, editor, dates in event timezone, flyer and gallery.
- `/artists`: Agencia table and artist editor: name, biography, residence, Live
  designation, roster order, principal image, gallery and platform links.
- `/about`: introduction, rich text, image, alt and SEO fields.
- `/media`: upload, select, rename and delete images, with usage protection.
- `/releases`: Shopify releases and their audio tracks.

Images up to 50 MB can be selected. Files over 5 MB are resized and compressed
in the browser before upload; the browser must support decoding their format.
Animated GIFs are not supported. Missing image descriptions default to the
artist's name or content title when saved; existing descriptions are preserved.

Every editorial content editor has separate Save draft, Preview, Publish and
Unpublish actions.
Stale revisions return 409. Saving a draft leaves the public snapshot unchanged.
Only published snapshots and referenced public media are exposed without login.
Unpublished event drafts can also be permanently deleted after confirmation.
Their images remain in the media library; published events must first be
withdrawn from the website.
Events can include an optional Instagram link, shared between languages and
shown on the public event page after publication.

## Release audio

Shopify supplies the published products and handles purchases. Create and edit
each release's tracklist in the panel; it is stored in Firestore and shown on
the website as soon as it is saved. Each track needs a unique, nonempty position
and title. Use “Agregar pista” to open a draft in the tracklist and the check
button to save it; the cancel button discards the draft. Previously saved
duration and credits are preserved when editing.
Product IDs, not handles, identify releases. Stable track IDs keep audio attached when titles or
positions change or tracks are reordered. Removing a track after confirmation
also deletes its audio; a failed deletion can be retried in the panel.
Drag tracks to reorder them, or use the up and down buttons. Conflicting
reorders are rejected instead of overwriting another editor's changes.

An editor can upload WAV, FLAC or MP3 up to 500 MiB per track. Keep the page
open until the upload finishes; interrupted transfers are retried while it
remains open. Processing then continues independently. Firebase converts the
entire uploaded file to WebM/Opus and publishes it automatically, keeping the
previous audio available until the replacement is ready. There is no MP3
fallback; playback requires a browser that supports WebM/Opus. The source is
private and deleted after successful conversion. Failed uploads or conversions
remain private until an editor removes the pending upload. If deletion fails,
use the remove button again. Converted audio is public and can be downloaded.
The panel distinguishes an incomplete upload from a received file awaiting
conversion. If processing has not started two minutes after the file arrived,
or a processing lease expires, it reports a delay; this does not retry the job.
Confirm the processor is deployed and operational before uploading. Deploying
it later does not automatically process files uploaded before deployment.
The converter also stores a 600-point waveform from the converted audio in the
published audio job. The public tracklist returns these points so the website can
display the waveform before downloading the audio.

After deploying the updated converter, generate waveforms for already-published
audio from the dashboard directory (Node 24.12 or newer). First inspect the
dry-run count, then apply:

```sh
node --env-file=.env.local scripts/backfill-release-waveforms.cjs
node --env-file=.env.local scripts/backfill-release-waveforms.cjs --apply
```

The backfill only adds missing waveforms to still-published audio jobs; it does
not replace audio or change track publication. It can be rerun safely. It reads
the configured Firebase project and bucket, so verify the environment first.

Set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` in the dashboard's local
environment and the production website origin in App Hosting. The website
uses `DASHBOARD_URL` for the public audio API. The dashboard must be able to
reach the website's `/api/release-catalog` route.

Deploy `functions/` separately using Firebase CLI, with the project selected:

```sh
npm ci --prefix functions
npm test --prefix functions
firebase deploy --only functions:release-audio
```

Cloud Functions, Eventarc and Firebase Storage require the Blaze plan and
incur usage charges. The function uses Node 22, runs in `europe-west4`, and
requires a Storage bucket in an Eventarc-compatible location. Its runtime
service account needs Firestore access and permission to read, create and
delete objects in the configured bucket. The dashboard runtime likewise needs
Firestore and Storage access. Verify service-account and event-delivery
permissions in the target project; do not make Firestore or Storage public.

Configure the bucket's CORS separately for the exact dashboard origins. For
example, save the following as a local JSON file, substituting the deployed
dashboard origin, then run `gcloud storage buckets update
gs://YOUR_BUCKET --cors-file=YOUR_CORS_FILE`:

```json
[
  {
    "origin": ["http://localhost:3002", "https://YOUR-DASHBOARD-ORIGIN"],
    "method": ["PUT"],
    "responseHeader": ["Content-Type", "Content-Range", "Range"],
    "maxAgeSeconds": 3600
  }
]
```

Apply the full bucket CORS policy carefully: this command replaces any existing
policy. Resumable upload URLs are temporary bearer capabilities and must not be
logged or shared. Deploying the dashboard alone does not deploy the function or
configure CORS. Test a real upload, replacement, cancellation and playback
after deployment.

## Firebase and existing content

Firebase Admin is exclusive to this application. Browser Firebase config uses
`NEXT_PUBLIC_FIREBASE_*`; server credentials never do. Local credentials are in
`.local/credentials/firebase-admin.json`, ignored by Git. Production uses a
service account configured with `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
`FIREBASE_PRIVATE_KEY` and `FIREBASE_STORAGE_BUCKET`, or workload identity.

Existing About, nine artists and two mock events were converted to draft and
published snapshots. The shared image was imported into the media library as
lossless WebP plus a thumbnail, with media references. Source backup is retained
in `.local/migration/`; the old Storage image is retained for rollback.

`npm run content:migrate --` is a dry run against the old source schema. Add `--apply`
only for its initial conversion; a completed conversion is detected and skipped.
Do not run the old web migration against the converted records.

## Public API

- `/api/content/site`: versioned normalized published content consumed by 22 web.
- `/api/content/about`: published About.
- `/api/content/events` and `/api/content/artists`: paginated public feeds.
- `/api/content/{kind}/{slug}`: published detail; authenticated writes.
- `/api/media/{id}`: published image, or private image for a signed-in editor.

The website sets `DASHBOARD_URL=http://localhost:3002` locally and
`DASHBOARD_URL=https://dashboard.22recordings.com` in production. It has no Admin
SDK or database writes. Server-to-server reads need no browser CORS grant.

## Independent deployment

Deploy this directory as its own Next.js project, independently from `../web`.
Use its own Git repository, or select `dashboard` as the root if both are in a
parent repository. Keep the web project's deployment root unchanged.

Configure the variables in `.env.example`, with:

```dotenv
DASHBOARD_ORIGIN=https://dashboard.22recordings.com
NEXT_PUBLIC_SITE_URL=https://veintidosrecordings.com
```

Add `dashboard.22recordings.com` to the dashboard deployment and configure the DNS
record supplied by its host. This domain has been added to Firebase Auth's
authorized domains. Set the matching `DASHBOARD_URL` on the web and redeploy it.
Do not set `NODE_ENV=development` in production.

Keep Firestore/Storage rules closed to browser access. Their rule files are
included, but deploying the application alone does not deploy rules. Never commit
service-account JSON or place it in `public/`. Replace the previously shared
service-account key before publishing credentials to a deployment environment.

## Validation

```sh
npm run typecheck
npm test
npm run build
```

Tests cover publication, concurrent revisions, rich text sanitation, gallery
references, artist links, event dates and table search/pagination. Browser Google
login still requires an interactive sign-in with an allowed account.

## Artist page color

Artist forms include an optional `accentColor` (`#RRGGBB`). Enable the custom color, choose it with the color picker, then save and publish the artist. Clearing it restores the website defaults after publication. The color is shared across languages, follows the existing draft/publication lifecycle, and is exposed by `/api/content/site` only for published artists. The website uses it for the artist heading and header branding/navigation. Panel content is capped at 1280px to keep forms usable on wide screens.
