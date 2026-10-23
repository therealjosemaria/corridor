# Lime Wheels Current Context

This file is the working handoff for the current development cycle. It contains transient implementation context as well as links back to the durable rules in [`AGENTS.md`](AGENTS.md). Update it as work progresses; promote settled core decisions into `AGENTS.md`.

## Snapshot

- Repository status: recovery and Pi API/web trial services installed; dedicated tunnel and physical trial remain.
- GitHub access: private repository `therealjosemaria/corridor` exists; local `main` tracks `origin/main`.
- Product stage: implementation handoff / pre-trial vertical slice.
- Current objective: build and verify the smallest working `QR → Begin → GPS/timer/map/fare → PayID → Finalize → history/public activity` flow.
- Deployment direction: the public frontend is `https://www.limewheels.com` on Vercel, with a Raspberry Pi as the always-on authoritative API/database host; cloud browser `/api/*` calls are proxied by Next.js to the named tunnel. Local LAN trial is configured on API port 5050.
- Tunnel status: the named API origin is `https://corridor-api.santacruzprimero.com`, backed by Cloudflare Tunnel `corridor-api` (`49bd0031-cd0c-4f45-81f7-d30096e46779`). The public health endpoint, CORS preflight, authenticated history request, and QR join flow have been verified externally. The Pi service is healthy on port 5050 and the tunnel route points to `127.0.0.1:5050`. Cloud browsers use the Vercel site's same-origin `/api/*` path, which Next.js forwards server-side to this origin; this avoids device-specific custom-host DNS failures. Do not revert to the old Quick Tunnel URL.
- Initial trial assumption: rides average roughly five minutes and location samples are sent every ten seconds.
- Final architecture: [`FINAL_ARCHITECTURE.md`](FINAL_ARCHITECTURE.md).
- Frontend: Next.js 16.1.0, React 19.2.3, TypeScript, and Tailwind 4.x following the `sydremoapp` structure.
- Backend: Node.js 22.22.0 API on the Raspberry Pi; the Pi remains authoritative.
- Data store: SQLite through `better-sqlite3` 13.0.3 and direct SQL; no ORM.
- Map: Leaflet 1.9.4 + React-Leaflet 5.0.0 using OpenStreetMap-compatible tiles and attribution.
- Real-time transport: polling initially; SSE/WebSocket is not required yet.
- Schema: [`MVP_SCHEMA.md`](MVP_SCHEMA.md) and initial [`server/schema.sql`](server/schema.sql) exist.
- QR lifecycle: initial five-minute expiry; single-use on successful scan; rider regeneration invalidates the previous token and pending attempt; pairing code expires five minutes after scan.
- Pairing recovery: while a four-digit code is pending, rider and driver render the same server-issued code-expiry countdown. The rider can cancel that pending pairing immediately and generate a fresh QR rather than waiting for expiry.
- Inspector telemetry decision: pre-flight readiness events and accepted rider/driver location samples share one chronological private GPS timeline. Accepted samples are no longer duplicated into the GPS-event table; the inspector polls this telemetry every ten seconds while open. Timeline language is deliberate: `Pre-flight`, then each phone's `Initial point`, followed by `Active location` or IndexedDB-backed `Recovered location`; it is newest GPS-recorded time first with deterministic tie ordering.
- Pairing cancellation: regenerating a rider QR invalidates the old driver's session, whether it was still pending code confirmation or had already paired but not started. That driver clears the old four-digit code, stops status polling, and sees a dedicated cancellation explanation. Regeneration also renews the READY expiry activity timestamp, so an actively regenerated QR does not inherit the original ride's timeout.
- Completion handoff decision: a rider remains on the completed ride rather than being redirected to history, so private banking-copy fields are immediately usable. Copy feedback is a brief accessible toast instead of persistent page text.
- Inspector polling scope: the ten-second telemetry request exists only while the admin is viewing Trip inspector with one selected ride. Leaving that tab or changing the selected ride cleans up the prior timer, so polls never accumulate across rides.
- Recovery UX: after a recoverable server interruption, ask the rider whether the ride is still going. Resume only after rider confirmation; otherwise end as `INTERRUPTED` with a descriptive system-failure reason.
- Availability UX: the cloud page may remain live while the Pi API is down; show temporary outage/reconnecting states and disable server-dependent actions instead of generating local QR/codes or stale confirmations.
- Driver recovery UX: after pairing, the driver sees live calculated time, distance, and fare. The HttpOnly driver session cookie allows the driver page to recover the assigned READY/ACTIVE ride after refresh or revisit; the home screen exposes a continue link when that session has an open ride.
- Duplicate-ride prevention: one rider guest session can have only one `READY` or `ACTIVE` ride. The home action becomes `CONTINUE RIDE` when one exists, and the server returns the existing ride instead of creating a duplicate.
- Admin reporting: operational reports are now private behind `/admin`; guest users remain unauthenticated. The temporary admin credential is seeded from environment variables (default `admin` / `cayetano` for this controlled MVP), stored as a salted scrypt hash, and represented by a separate HttpOnly admin session cookie.
- Outage UX decision: rider and driver clients show `Trying to reconnect` while short health/ride-state requests fail. Once the server responds, the rider explicitly confirms either that the ride is still active or that they finished; the driver then sees the authoritative resumed, rider-ended, or interrupted result. A terminal interruption offers optional driver feedback for the private admin inbox.
- Feedback implementation decision: optional driver interruption messages are stored as plain text in SQLite, associated only with the interrupted ride, and displayed in the private admin dashboard. They are parameterized and limited to 300 characters; no email address, PayID, IP, or device identifier is collected. Existing ride metrics and GPS records are not duplicated in feedback.
- Navigation decision: the shared app shell now uses a Felizmente-inspired global menu. Desktop shows Home, How it works, Activity, and Admin login in the top header; mobile uses a three-line hamburger that opens a sliding side drawer with large buttons. The home page no longer repeats auxiliary navigation at the bottom; its main content retains the primary BEGIN RIDE action.
- Page hierarchy decision: Home is intentionally the exception without a blue eyebrow. Other main tabs use a blue menu-aligned eyebrow followed by a distinct black heading. Admin login presents blank username and password fields; the username is never prefilled in the UI.
- Admin reporting decision: the dashboard's daily ride count is limited to rides completed today using `completed_at`. Its ride reports can be filtered across every ride status and sorted by created date, newest first by default.
- Mobile session diagnosis: mobile browsers can reject the cross-site Vercel-to-Pi HttpOnly cookie even when the API request succeeds. Guest clients now retain the opaque session token returned by ride creation or QR join and send it as an authorization bearer token fallback; the server still prefers a valid cookie and enforces the same session ownership rules.
- Driver join diagnosis: the driver page previously started ride-status polling before the QR join request had completed. The expected unauthenticated pre-join status request could therefore surface as `Connection interrupted. Reconnecting…` on the scanning device. Driver polling now starts only after QR join succeeds or an existing joined driver session is recovered from session storage.
- Trial observation: server polling every three seconds made elapsed time visibly jump. Both rider and driver meters now tick locally each second from the server-issued `startedAt`, while the server remains authoritative for the completed duration and fare. Both active screens show the same journey-evidence map.
- Finalization decision: PayID is optional. A rider may select PayID, cash, or no recorded method; this records a settlement handoff preference only, never a verified payment. PayID completion provides copy-ready recipient, amount, description, and reference values for manual banking-app entry. PayID itself offers Mobile, Email, and Other (for example ABN/organisation) identifier types.
- Driver finalization decision: a paired driver may finalize an active ride if the rider cannot. This preserves the calculated fare and completed record but deliberately records no PayID or settlement method, because payment entry remains on the rider's device. The driver must first manually confirm they checked that the rider has their payment details; this is a local handoff check, not payment confirmation.
- Rider start decision: after pairing and server-accepted fresh GPS checks from both phones, either participant may begin the ride. Rider and driver use the same paired-ready panel and direct `BEGIN RIDE` action.
- Pairing proximity decision: `BEGIN RIDE` is server-rejected unless the two fresh accepted pre-flight coordinates are no more than 250 m apart. This generous threshold accommodates normal indoor GPS uncertainty while preventing clearly remote pairings.
- Fare policy decision: the current Lime Wheels trial policy has an A$5.00 base fare and A$5.00 minimum fare. Distance and time charges remain configurable and are added above that base; the authoritative payable fare rounds down to 10-cent increments for cash-friendly, calmer meter changes.
- Fare policy visibility decision: public Help states the A$5.00 minimum fare but does not list the distance, time, or rounding details. The authenticated admin Overview privately shows the full active policy.
- Driver history decision: after rider finalization, the driver is sent to private completed trips associated with the same guest session. The opaque session credential—not trip content—lives in browser storage/cookie; authoritative trip records remain in SQLite. Cookie access is 30 days and browser storage may persist until cleared, but history cannot be recovered after device-site data is removed without an account.
- Guest-history display decision: rider Activity and driver Completed trips show the server-recorded completion date and time in the device's local format, with the creation time only as a fallback for legacy incomplete records.
- Activity routing decision: the global Activity page loads both applicable rider and driver guest histories and labels each record by role. A device that scanned as the driver therefore sees its completed driver trips from the standard menu as well as the post-completion redirect.
- Detail parity decision: a driver may open a completed trip to see the same read-only meter, completion time, and journey-evidence map as the rider, while PayID and banking handoff fields stay rider-only. Admin Trip inspector is a dedicated dashboard tab, distinct from the filterable Trips list.

## Frontend reference inspected

## Brand palette

Home Screen PNG exports use the original lime and wheel characters from Google's detailed Apache-2.0 Noto 3D artwork (512px sources, never upscaled), retained with attribution in `public/brand/noto-emoji`. Rebuild with `node scripts/build-apple-icon.mjs` (uses Sharp supplied by the existing Next.js install). Noto styling differs from Apple's system emoji artwork; the two-character identity is unchanged. The flat 2D draft was replaced before committing at the user's request.

The iPhone Home Screen icon keeps the original 🍋‍🟩🛞 emoji pair together on an opaque white background, not a redesigned logo. `public/apple-touch-icon.png` is the 180px Safari asset and `public/brand/lime-wheels-app-icon.png` is the 1024px export. Root metadata declares the Apple touch icon. The existing emoji browser-tab icon and in-page branding remain unchanged. No standalone display mode or service worker is introduced. After deployment, remove and re-add an old Home Screen shortcut if iOS retains its previous icon.

Lime Wheels uses a restrained, high-contrast palette across the product and its public materials:

- **Navy** `#082A5E` — logo-derived primary brand colour and wordmark base.
- **Lime** `#8CE000` — logo-derived Lime Wheels accent and the `LIME` wordmark treatment.
- **Cobalt blue** `#1E40AF` — secondary product-UI accent for fine rules and interactive emphasis.
- **White** `#FFFFFF` — high-contrast text on navy.

The brand direction is simple, geometric and original: a clean sans-serif wordmark, with no imitation of another company’s typography. The LinkedIn banner uses a white field, logo-derived lime `LIME`, and logo-derived navy `WHEELS`.

The reference frontend is `/home/jmos0905/central-hub/dave-workspace/sydremoapp`.

- Next.js App Router with TypeScript and React.
- Tailwind CSS with a small custom palette: navy primary (`#0f172a`), blue accent (`#1e40af`), muted blue-grey (`#64748b`).
- Root `app/` routes, shared `components/`, and a simple responsive header/footer shell.
- Layout style is deliberately restrained: centered max-width containers, white surfaces, light neutral borders, compact typography, and mobile-first spacing.
- Lime Wheels should reuse these conventions, but active ride and driver-join screens should use a focused app shell without unnecessary marketing navigation or footer content.

## Additional GitHub reference inspected

The public Opcient project was inspected from [github.com/Opcient/opcient-website](https://github.com/Opcient/opcient-website).

- It confirms the same stable baseline: Next.js `16.1.0`, React `19.2.3`, Tailwind CSS 4, TypeScript, and App Router.
- Its flat ESLint setup imports `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript` directly; Lime Wheels now follows this pattern.
- Its `prettier.config.mjs`, metadata setup, `app/` route layout, and simple `Header`/`Footer` components are useful structural references.
- Its public website shell is appropriate for informational pages, but Lime Wheels's rider, driver, and active-meter pages must remain focused, phone-first application screens.
- It is a reference only; Lime Wheels does not copy Opcient branding, content, or business logic.

## Final architecture (implemented, pending physical trial)

This is the implementation blueprint. It is intentionally small and remains reversible where trial evidence may change product behavior.

### Application shape

- A Next.js frontend/page shell hosted in the cloud, with a separate authoritative Node.js API on the Raspberry Pi.
- The frontend calls the Pi API through a dedicated HTTPS tunnel; the cloud page can remain reachable while the API is unavailable.
- App Router pages and frontend components live in the same repository as the API and schema, but cloud/server deployment boundaries remain explicit.
- TypeScript throughout, with Tailwind used for the initial visual system.
- Server-side ride service owns state transitions, fare calculation, location filtering, and public-data sanitization.
- Browser clients use ordinary HTTP polling first; add push transport only after a measured need.

### User-facing routes

```text
/                         Landing / create a ride
/ride/[publicId]          Passenger ride screen and QR
/join/[publicId]          Driver QR landing and BEGIN RIDE
/activity                 Public live activity
/history                  Passenger guest-session history
```

The public URL uses the ride alias plus an opaque join token where required. Internal UUIDs must not appear in browser URLs or public responses.

### Initial code organization

```text
app/
  page.tsx
  ride/[publicId]/page.tsx
  join/[publicId]/page.tsx
  activity/page.tsx
  history/page.tsx
  api/rides/route.ts
  api/rides/[publicId]/route.ts
  api/rides/[publicId]/pair/route.ts
  api/rides/[publicId]/begin/route.ts
  api/rides/[publicId]/location/route.ts
  api/rides/[publicId]/finalize/route.ts
  api/public/rides/route.ts
components/
  corridor-shell.tsx
  ride-meter.tsx
  ride-map.tsx
  ride-qr.tsx
  payid-handoff.tsx
  public-activity.tsx
lib/
  rides/
    service.ts
    state.ts
    fare.ts
    location-filter.ts
  sessions.ts
  public-sanitizer.ts
  db.ts
```

The concrete technology versions and repository layout are recorded in [`FINAL_ARCHITECTURE.md`](FINAL_ARCHITECTURE.md).

## MVP readiness review

### Already defined

- Product hypothesis and low-friction guest-first flow.
- QR presentation: standard QR with `Lime Wheels` underneath.
- Two-sided QR pairing with a driver-generated four-digit code entered by the passenger.
- Server-owned ride state and restart recovery direction.
- Guest sessions, fresh ride IDs, privacy boundary, fare semantics, and external payment handoff.
- Ten-second initial GPS sampling and short-ride trial assumption.
- Browser GPS-reported speed is stored as optional telemetry only. Server distance uses accepted coordinate checkpoints and timestamp-derived jump validation; speed is not used as the fare meter.
- The former unauthenticated activity view is no longer public. `/activity` redirects to the protected admin dashboard, and the dashboard API requires admin authentication.
- Leaflet map approach and Raspberry Pi hosting direction.

### Still required before the first run

- Configure the dedicated HTTPS tunnel and set the cloud deployment's server-side `CORRIDOR_API_PROXY_TARGET` if overriding the configured named-tunnel default.
- Verify same-origin browser requests through the cloud proxy and tunnel.
- Run [TRIAL_CHECKLIST.md](TRIAL_CHECKLIST.md) on two phones and record observations.

### Deliberately deferred

- Accounts, ratings, matching, dispatch, navigation, payment verification, WebSockets/SSE, complex map matching, redundant hosting, and second-copy database backups.

### Current status

The product structure is sufficiently defined to continue implementation. Phase 2 provides guest sessions and pairing; Phase 3 provides server-filtered GPS, distance, fare, active meter, and map; Phase 4 provides external PayID capture, normal completion, rider history, and sanitized public activity; Phase 5 provides persisted heartbeat recovery, rider resume/interrupt decisions, timeout interruption, and explicit UI states. Deployment instructions, API/web systemd units, environment template, and health check are now in `deploy/`. The Lime Wheels API is healthy on port 5050 and the optional LAN frontend is healthy on port 3000; the next step is a dedicated tunnel, followed by the physical trial.

## QR branding direction (proposed)

The attached concept uses a 12-sided outer ring and a 12-point Lime Wheels `C`. The QR should remain a standards-compliant QR matrix; the distinctive geometry should be used as a branded carrier around it and, only if scan testing supports it, as a small central logo treatment.

Constraints for the MVP QR:

- The encoded payload is a fresh opaque ride join URL/token for every ride.
- The 12-sided ring is outside the QR quiet zone and must not touch the encoded modules.
- Preserve the three finder patterns, timing patterns, high contrast, and generous quiet zone.
- Use high error correction if a central logo covers any modules.
- Do not make every QR module arbitrarily rounded or decorative until real-device scans pass.
- Test the rider-held QR at phone-camera distance, low light, glare, motion, and different screen brightnesses.
- The branding signals “Lime Wheels ride request”; it is not a security mechanism. The HTTPS domain and opaque token remain the trust signals.

The selected MVP presentation is option B from the concept sheet: a standard black-and-white QR with the `Lime Wheels` wordmark directly underneath. The 12-sided logo geometry is deferred; a central logo or framed variant can be tested later only if scan reliability remains strong.

### Leaflet reference inspected

The existing implementation is `/home/jmos0905/central-hub/dave-workspace/mvp-frontend`.

- It is a Create React App frontend using React 19, Leaflet 1.9, and `react-leaflet` 5.
- Useful pieces include `MapContainer`, `TileLayer`, `Polyline`, `CircleMarker`, `Marker`, Haversine distance, and bearing/path helpers.
- Its current map data is demo/static: fixed coordinates, corridors, representative cars, and animated flow. Lime Wheels should reuse the rendering approach but replace those values with the server-backed accepted ride points.
- The Leaflet map should be a client-only component when moved into the Next.js frontend.

### Hosting assessment

“Verso” appears likely to mean Vercel. The final direction is cloud frontend/page shell plus the authoritative Raspberry Pi Node.js API and SQLite database through a dedicated HTTPS tunnel. The architecture must not depend on in-memory function state: rides, pairing state, sessions, and points belong in the Pi database.

The first version should use short HTTP requests: QR/pairing/begin/finalize writes, periodic location writes, and periodic status reads. No ride should hold an open server request. Rough load planning is approximately 0.4 requests/second per active ride if location and meter polling both run every five seconds; at scale, database writes and polling frequency are likely to become the bottleneck before application code.

Vercel is therefore an optional initial frontend deployment candidate, not the authoritative backend. Revisit ingestion batching/queues, database scaling, and possibly a dedicated service only after measured traffic requires them.

### Raspberry Pi host checked

The current environment is the Raspberry Pi itself:

- Hostname: `0905rp5`
- Architecture: `aarch64`
- CPU: 4 × ARM Cortex-A76, up to 2.4 GHz
- Memory: 7.9 GiB RAM, approximately 6.6 GiB available at check time
- Storage: 119.1 GB `mmcblk0`; root filesystem is 117 GB with 91 GB available and 22 GB used
- Swap: 2 GB zram
- Current load at check time: low

This is more than enough for the first low-traffic Lime Wheels backend. The storage capacity is comfortable for ride records and GPS points, but the boot device is a microSD card; write volume, backups, and eventual USB/SSD migration should be considered before sustained production use.

An existing Cloudflare Tunnel launcher is present at `/home/jmos0905/services/cloudflared/cloudflared.sh`, configured to expose `localhost:5000`. At the time of inspection no process was listening on port 5000 and the tunnel was not active. Phones outside the Pi's local network will need a working tunnel, public reverse proxy, or other reachable HTTPS endpoint.

The tunnel being used for Codex/Tailscale phone access is not evidence for Lime Wheels capacity. It has been stable in single-user testing, but multi-user tunnel behavior must be measured separately once the Lime Wheels server is running.

For the current experiment, automated backup infrastructure is deferred because the Pi has ample free storage. Local database snapshots can be added later. Free disk space is capacity, not a backup: protection from microSD failure or accidental deletion will eventually require a second copy on separate storage.

The immediate recovery requirement is narrower: after a process crash or power outage, the server should reload the durable database, preserve completed rides, and use the rider confirmation flow for stale `ACTIVE` rides. A rider who confirms can resume; a rider who declines or does not answer produces terminal `INTERRUPTED`. This is restart recovery, not fault tolerance or a second-copy backup. The recovery grace period remains to be chosen during implementation.

### Candidate outage-recovery policy

This is still exploratory. Persist an approximate server heartbeat while the process is running, then compare the last persisted heartbeat with startup time after recovery. Also evaluate each ride's own `lastActivityAt`/`lastLocationAt`; outage duration alone is not enough.

Current recovery rule to implement and test:

- `COMPLETED`: always preserve.
- `READY` or pairing-pending: allow continuation only if its normal expiry window has not passed.
- `ACTIVE` with a short outage (for example, under one minute): show the rider an explicit resume/terminate prompt.
- Rider confirms: resume `ACTIVE` metering after a fresh server acknowledgment.
- Rider declines or does not answer: transition to terminal `INTERRUPTED`, preserving last known measurements but labelling unknown/untrusted fields clearly.
- `ACTIVE` with a longer outage: show the same recovery prompt if the rider reconnects; otherwise transition to `INTERRUPTED` after the recovery window.

The exact recovery grace period and how to handle a finalize request sent during the outage remain open. Do not automatically mark an interrupted ride as paid or normally completed.

For maximum simplicity, the Pi can own both the Node.js API and the initial database. SQLite is a reasonable first database if one backend process owns writes; migrate to Postgres when measured concurrency, backups, or operational needs justify it. Do not have Vercel serverless functions and the Pi write to the same local SQLite file.

## Trial measurements to add later

- Sustained tunnel requests with multiple phones.
- API latency and error rate under concurrent active rides.
- GPS sample acceptance/rejection rate at ten-second intervals.
- Actual ride duration and sample counts.
- SQLite write rate, database size growth, and microSD health.
- Upload bandwidth and behavior during simultaneous public activity polling.

### Initial Vercel Hobby estimate

The current Vercel Hobby documentation lists, per month, 1,000,000 function invocations, 4 active CPU-hours, 100 GB-hours of provisioned memory, and 100 GB of fast data transfer. Function concurrency can autoscale much higher than this, but the monthly included usage and external database limits are more likely to matter for this product.

At one location write and one status poll every five seconds, one 30-minute ride creates roughly 720 API invocations before ordinary page requests. That gives a rough ceiling of about 1,300 such rides per month from the invocation allowance alone, or about 40–45 per day, before other usage. Ten-second intervals roughly halve the request count. These are planning estimates, not guarantees.

Vercel documents Hobby as personal/non-commercial use only. A private founder test may fit that posture; an investor-facing or publicly operated commercial deployment should be checked against the current Vercel terms and may require Pro even at low traffic.

## Decisions already in force

The stable product and architecture decisions are in [`AGENTS.md`](AGENTS.md). In brief:

1. Physical-world matching comes first; Lime Wheels does not dispatch or match rides.
2. The driver joins as a guest by scanning a passenger QR and presses **BEGIN RIDE**.
3. The server owns authoritative ride state: `READY → ACTIVE → COMPLETED`, with eventual `EXPIRED` cleanup.
4. Each ride has a fresh random internal identity and unrelated public ride alias.
5. Guest sessions are token-based; no mandatory accounts or passwords.
6. GPS is used for distance and journey evidence, not navigation.
7. Fare is configurable and is only a calculated fare until external payment is verified.
8. PayID is entered by the passenger and must remain private.
9. Public activity is sanitized and ride-centric, with no persistent person identity.
10. Connectivity and individual subsystem failures must not destroy an active ride.
11. MVP public activity may show exact calculated fares, rough distances, and approximate start/end areas for investor/demo visibility. Fresh per-ride public IDs prevent direct ID-based linking, but do not guarantee that timing or route clues cannot create an inference.
12. QR scanning must be followed by a one-time four-digit driver pairing code entered by the passenger before the driver can begin the ride.

## Pairing-code flow

The pairing code is generated by the server after the driver scans the passenger's QR. The driver sees/tells the code to the passenger. The passenger types the code on the passenger screen, completing the pairing. Only then does the driver receive the **BEGIN RIDE** action.

Implementation requirements:

- Never put the code in the QR URL or public ride payload.
- Create a pending driver guest session on QR scan and bind the first successful verification to it.
- Expire the code after a short READY-period window and invalidate it after success.
- Rate-limit failed attempts and cap attempts per ride/session.
- Treat the code as proximity confirmation, not proof of a person's identity.

## Proposed first implementation shape

### Passenger

- Create a ride/session.
- Show a QR containing a short-lived/random join URL or token, never personal information.
- Display active meter: status, elapsed time, distance, fare, and small route map.
- Enter/copy the driver's PayID at completion.
- Finalize the ride and view the completed record in history.

### Driver

- Scan the QR with the normal phone camera.
- Open a mobile web join page as a guest.
- Press **BEGIN RIDE**.
- Remain minimally involved afterward.

### Server

- Create and validate ride/session identities.
- Enforce legal state transitions.
- Accept and filter location points while active.
- Calculate duration, distance, and configurable fare.
- Persist completed history.
- Expose sanitized public activity.

## Candidate endpoints

These are placeholders for implementation, not an API contract:

```text
POST /rides
POST /rides/{id}/join
POST /rides/{id}/begin
POST /rides/{id}/location
GET  /rides/{id}
POST /rides/{id}/finalize
GET  /rides/history
GET  /public/rides
```

## Open questions

- What GPS sampling interval and accuracy/jump thresholds work in local trials?
- What fare policy and expiry timeout make the first experiment understandable?
- Should the first public activity feed poll, or is a push transport needed after observation?
- Which Australian banking/payment handoff, if any, is usable; otherwise is copy-to-bank sufficient?
- How should route and location be generalized before public display?
- What consent, safety, legal, insurance, and privacy requirements must be addressed before real public use?

## Next actions

1. Configure a dedicated HTTPS tunnel to Pi port 5050.
2. Verify frontend-to-Pi API health, cookies, pairing, and location requests over HTTPS.
3. Run the two-phone moving-vehicle trial and record observations.
4. Promote only validated core changes to `AGENTS.md`.

## Change log

### 2026-09-23

- Created the durable agent guide and current-context handoff.
- Added initial package/configuration/SQLite scaffolding.
- Finalized the phone-first split deployment architecture in [`FINAL_ARCHITECTURE.md`](FINAL_ARCHITECTURE.md).
- Implemented Phase 2 guest sessions, ride creation, QR single-use, four-digit pairing, driver begin authorization, and phone-first rider/driver screens.
- Verified Phase 2 with four domain tests, TypeScript, lint, production build, and a real two-client HTTP smoke test.
- Implemented Phase 3 GPS filtering, distance accumulation, configurable fare, active meter, and Leaflet route map.
- Verified Phase 3 with seven domain tests, TypeScript, lint, production build, and a real two-client HTTP GPS smoke test.
- Implemented Phase 4 PayID capture/copy, normal completion, rider history, and sanitized public activity.
- Verified Phase 4 with nine domain tests, TypeScript, lint, production build, and a real two-client HTTP finalization/history/public smoke test.
- Implemented Phase 5 runtime heartbeat, restart recovery prompts, rider resume/interrupt actions, timeout interruption, and interrupted-ride UI.
- Verified Phase 5 with eleven domain tests, TypeScript, lint, and production build.
- Added Pi deployment artifacts, runtime environment template, systemd service definition, health check, and restart-recovery smoke test.
- Fixed Leaflet to load client-only and verified all six built frontend routes serve successfully.
- Added [TRIAL_CHECKLIST.md](TRIAL_CHECKLIST.md) for the first two-phone physical experiment.
- Added automatic same-device active/ready ride recovery from the home screen and persisted the QR in local storage.
- Installed and enabled the Pi API service on dedicated port 5050; verified localhost/LAN health and rebuilt the frontend with the LAN API origin.
- Installed and enabled the optional Pi frontend trial service on port 3000; verified the LAN page and API are both reachable.
- Fixed the driver QR-join/polling race that could show a false reconnecting state immediately after scanning. Lint, all 15 domain tests, and the production build pass.
- Routed cloud browser API calls through Vercel's same-origin `/api/*` rewrite to the Pi tunnel, removing device-side dependency on resolving the custom API hostname.
- Implemented the initial physical-trial refinements: locally smooth one-second timers, driver journey map, pairing-state-specific screens, optional PayID/cash/other settlement handoff, copy-ready banking details, and private driver completed-trip history. Schema startup migrates existing Pi databases with `settlement_method`.
- Refined the live meter after two-device testing: each browser ticks locally from the server-issued start time only while its status reads are succeeding; on an outage it freezes at the last confirmed duration and labels the meter as reconnecting/last known. Added Mobile, Email, and Other (ABN/organisation) PayID input modes without adding a login or payment verification step. Lint, 17 domain tests, and the production build pass.
- Physical trial finding: locking/backgrounding the rider phone caused a six-minute GPS-upload gap. Active rider screens now offer a browser screen-wake-lock toggle when available and record a visible warning after the page is backgrounded. This improves the browser trial but does not claim native-app background GPS capability.
- On returning to a visible active rider page, the browser now requests and uploads a fresh location immediately. The server accumulates the direct segment from the last accepted point, which is a conservative lower bound for an unrecorded background gap rather than reconstructed route distance.
- GPS readiness and dual-device trial decision: after pairing, rider and driver must each obtain a fresh high-accuracy browser fix before the server accepts `BEGIN RIDE`; readiness is valid for five minutes. During an active ride, rider uploads at 0/20/40 seconds and driver uploads at 10/30/50 seconds relative to the server-issued start time. The two traces are never summed; the meter uses the furthest accepted cumulative trace, while rider points remain the preferred map trace and driver points are the fallback. Per-role readiness and accepted-sample events are retained privately for the admin Trip inspector.
- Opening GPS diagnostic decision: immediately after a ride becomes active, both rider and driver submit one location sample. This opening pair is recorded in the admin timeline as a non-blocking operational check, then the staggered schedule takes over. Every inspector location entry is labelled Rider phone or Driver phone.
- Offline GPS resilience decision: every captured active-ride point is first persisted in a per-role, per-ride IndexedDB outbox on the phone. The browser retries in capture-time order after online/API recovery and the server records whether each accepted point arrived `DIRECT` or from `INDEXEDDB`; the private inspector displays this as an explicit Yes/No field. The queue is bounded to 5,000 samples and 25 hours, is cleared on a terminal ride, and does not imply background GPS capture when the OS suspends the browser. An `ACTIVE` ride may remain open for 24 hours since its last accepted activity, after which it becomes `EXPIRED` as abandoned.
- Safari readiness/pre-flight adjustment: after pairing, each phone automatically obtains a fresh browser coordinate and sends latitude, longitude, estimated accuracy, and capture time to the Pi. The Pi validates and persists the receipt; `BEGIN RIDE` refuses to proceed unless both pre-flights are accepted and fresh. When accepted, no action is shown; only a failed or unresolved check exposes Check location. That explicit action calls browser geolocation immediately—before any asynchronous server bookkeeping—to preserve the user-gesture context Safari may require for permission. A fresh readiness fix permits up to 100 m estimated accuracy, while active-meter samples retain the stricter 50 m filter; the UI distinguishes blocked permission, timeout, and insufficient accuracy.
- Paired pre-flight recovery: before a ride starts, the rider can abandon the paired driver and generate a new QR. This returns the same `READY` ride to unpaired pairing state; it does not create a second open rider ride. Browser API requests now have a 15-second timeout, so a failed server confirmation returns to a retryable state rather than leaving the location check indefinitely pending.
- Driver browser transfer: an already paired, unstarted driver can generate a single-use five-minute link and paste it into another browser. It transfers the anonymous driver session to the new browser, invalidates the old browser’s access for that ride, clears driver GPS readiness, and requires a new accepted pre-flight. This permits Safari/Chrome comparison without reusing the consumed QR token.
- Pre-flight display invariant: client ride state now calls a pre-flight ready only when it has the same coordinate-backed, received, fresh record required by the server. Legacy status-only `READY` rows no longer produce a misleading green state; begin errors identify which endpoint needs a new check.
- GPS scheduling trial finding: Pi logs showed driver slots arriving correctly every 20 seconds while the rider was sporadic because scheduled uploads depended on opportunistic `watchPosition` callbacks. Active slots now request a fresh browser position directly at their assigned staggered time. `INDEXEDDB` remains absent during a successful online run by design; it appears only after a captured sample first fails to upload and later retries.
- Offline recovery trial finding: a rider airplane-mode test produced accepted `INDEXEDDB` samples on reconnection, confirming the outbox works. The same flush also labelled later queued backlog samples `DIRECT` because they had not individually attempted upload. A recovery flush now labels every remaining queued sample in that batch `INDEXEDDB`, making the operational dashboard accurate.
- Rider/driver recovery UX: Home shows only the descriptive current-ride link while a rider ride is open; the duplicate primary continuation button is hidden. A non-fatal skipped GPS sample is retained in private operational logs but is not shown as a distracting passenger or driver page message.
- Added private admin trip inspection: the admin dashboard has Overview, Trips, and Feedback sections. Selecting a ride loads its accepted GPS-point timeline and map, including recorded/received time, accuracy, segment/cumulative distance, and a 3 m movement/no-material-movement label. The endpoint is admin-session protected and is not part of public activity.
