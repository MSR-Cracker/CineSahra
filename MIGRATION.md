# CineSahra Firebase migration

CineSahra's data layer runs on Firebase. The live site is
https://cinesahra.pages.dev (Cloudflare Pages project `cinesahra`, built
from this repository); https://cinesahra-firebase-test.pages.dev is kept
temporarily as a backup deployment of the same build.

## Firebase project

- Project: **CineSahra** (`cinesahra-app`, number 646850735768), Spark plan.
- Web app: CineSahra (`1:646850735768:web:9f3844307176d0243baaed`).
- Realtime Database: `cinesahra-app-default-rtdb` (us-central1 — the init
  location picker landed on the default; Spark allows one RTDB instance,
  and sync uses server-time offset so the extra latency is absorbed).
- Anonymous Auth enabled. No other services enabled.
- URLs: live Cloudflare Pages `cinesahra.pages.dev` (full app incl.
  /api functions), backup `cinesahra-firebase-test.pages.dev`, and
  Firebase Hosting `cinesahra-app.web.app` (static only; /api/* does
  not run there).

## Data model (RTDB)

- `profiles/{uid}` — displayName, locale, timestamps. Readable by any
  signed-in (anonymous) user; writable only by its owner.
- `roomIndex/{code}` — lobby metadata only (title, description, poster,
  owner, isPublic, hasPin, playbackState, expiry, presence). Public rooms
  are listable through a query-constrained rule
  (`orderByChild=isPublic, equalTo=true`); "my rooms" through
  `orderByChild=ownerId, equalTo=auth.uid`. Private rooms are not listable
  or readable by non-members.
- `rooms/{code}` — full room: metadata, videoUrl, playback anchor
  (state/position/rate/changedAt server timestamp), `members/{uid}`
  (role/joinedAt/lastSeenAt), `messages/{id}`, `translations/{msgId}/{locale}`.
  Readable only by owner/members before expiry.
- `roomSecrets/{code}` — PIN hash only. **No client can read it, not even
  the owner.** Only the owner can write/delete it.
- `joinAttempts/{code}/{uid}` — no client access; Admin SDK only.

## Security decisions

- PINs are never stored in plaintext and never checked in the browser.
  The owner's browser derives a PBKDF2-SHA256 hash (100k iterations, the
  Cloudflare Workers WebCrypto cap,
  random salt) at creation and writes it to the unreadable
  `roomSecrets/{code}` node.
- Joining a PIN room goes through the Cloudflare Pages Function
  `/api/join-room` (Spark has no Cloud Functions): it verifies the
  caller's Firebase ID token against Google's JWKS, compares the PIN
  server-side with the Admin SDK, rate-limits to 5 attempts / 10 minutes
  per user+room, and only then writes membership. RTDB rules refuse
  direct self-join into a PIN room, so the function is the only way in.
- The function uses the `FIREBASE_SERVICE_ACCOUNT` Pages secret
  (service-account JSON for `cinesahra-app`), added by 0Dex on
  2026-12-26 and verified live end-to-end (wrong PIN rejected, correct
  PIN joins). PIN hashes must stay at 100k PBKDF2 iterations: Workers
  refuses more, and any pre-fix 210k hash is unverifiable — its owner
  must reset that room's PIN.
- Rules enforce: membership-gated room/chat/translation access, owner-or-
  admin-only playback control, sender-only message creation with server
  timestamps, no self role escalation, field validation and length caps,
  room-code format, expiry checks on read/join.
- Presence lives in `roomIndex/{code}/presence/{uid}` with onDisconnect
  cleanup; heartbeat updates `lastSeenAt` every 20s.
- Sync anchors use `ServerValue.TIMESTAMP`; clients read the server clock
  offset from `.info/serverTimeOffset` instead of the old `server_now` RPC.
- Firebase web config in `.env.production` is public identifiers only.
  No real secret is in the browser bundle or this folder. `.env*` is
  gitignored except `.env.example`.

## Known limits

- Rooms created with a PIN before the 100k-iteration fix need their PIN
  reset by the owner before anyone can join with it.
- Expired rooms become inaccessible by rules but are not auto-deleted
  (no scheduled cleanup on Spark); owner can still delete them.
- Lobby presence counts read the presence node per listed room.
- Admin promotion UI still absent; rules
  already honor an `admin` role if set manually.
- Spark RTDB limits: 100 simultaneous connections, 1 GB stored,
  10 GB downloaded/month.
