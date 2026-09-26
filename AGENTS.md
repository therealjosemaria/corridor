# Lime Wheels Agent Guide

This file is the durable, repository-wide source of truth for Lime Wheels. Agents must read it before changing the product. Keep it current when a core product behavior, architecture decision, or invariant is decided.

## Product

Lime Wheels is a low-friction protocol for spontaneous, same-direction rides. A passenger physically encounters a willing driver, shows a ride QR code, the driver scans it, and—after both phones pass the location pre-flight—either participant may press **BEGIN RIDE** when it is safe. The journey is metered and the passenger finalizes the fare. Lime Wheels initially records and explains the transaction; it does not need to dispatch drivers, match users, provide navigation, or process payment.

The first question is whether this interaction works in the real world. Optimize for speed, clarity, resilience, and minimal onboarding.

## Non-negotiable UX

The key transition is:

`Passenger creates ride → shows QR → driver scans → either participant presses BEGIN RIDE when it is safe`

The driver must be able to start as a guest through a lightweight web page, while the paired rider may also start once both fresh GPS pre-flights are accepted. The target interaction is:

`SCAN → BEGIN RIDE`

Do not require an app install, account creation, password, payment setup, destination, or driver profile for the initial experiment. The passenger may carry the remaining interaction: GPS tracking, PayID entry, finalization, and history.

After pairing, the driver screen shows the current calculated fare, distance, elapsed time, and the same journey-evidence map as the rider. The one-time pairing code and its “tell the rider” instruction disappear immediately after pairing; ordinary reconnect/recovery status is handled separately by server-state polling. The meter ticks elapsed time locally once per second between server reads, while server state remains authoritative. The driver session is held in an HttpOnly browser cookie so a refresh or revisit can recover the assigned READY/ACTIVE ride; the cookie identifies the guest session, while the server remains authoritative for the ride.

Lime Wheels is phone-first. Design and test portrait widths around 320–430px before desktop. Use large touch targets, one-column layouts, full-width primary actions, and no hover-only or wide-screen-dependent interactions. Desktop is secondary.

Global navigation is consistent across the app: desktop shows `Home`, `How it works`, `Activity`, and `Admin login` in the top header; phone widths collapse these into a hamburger button and a sliding side drawer with large touch-friendly links. Do not duplicate these navigation actions as bottom buttons on the home page; the home page keeps only its primary `BEGIN RIDE` action in the content.

## QR pairing confirmation

A QR scan alone is not sufficient to pair a driver with a ride because another nearby person could scan the QR. Use a two-sided handshake: the passenger initiates the ride and shows the QR; the driver scans it and receives a one-time four-digit code; the driver tells the code to the passenger; and the passenger enters it to complete pairing.

The initial pairing flow is:

```text
Passenger initiates ride
  → server creates READY ride
  → passenger shows QR
  → driver scans QR
  → server creates pending driver session and code
  → driver shows/tells the four-digit code
  → passenger enters the code
  → server verifies and binds the driver session
  → both phones pass fresh GPS pre-flight and either participant may press BEGIN RIDE
```

This direction is intentional: the driver does not need to type while preparing to drive, and the passenger retains final authority over which scanned driver is paired. The code is a minimal proximity/pairing check, not identity authentication. It must be short-lived, attempt-limited, rate-limited, invalidated after successful pairing, and never placed in the QR URL or public response.

The QR join token is single-use: it expires after five minutes initially or immediately after a successful scan, whichever comes first. The four-digit pairing code then has its own five-minute expiry. Rider QR regeneration invalidates the previous QR and any pending pairing attempt.

## QR presentation

Use the selected MVP presentation: a conventional black-and-white QR code with the `Lime Wheels` wordmark directly underneath. Keep the QR matrix, finder patterns, contrast, and quiet zone standard and untouched. The wordmark is the recognition cue for drivers, not part of the encoded security payload. Every ride still receives a fresh encoded join URL/token.

## Authoritative ride model

The server owns ride state. Phones are interfaces and telemetry sources, not the authoritative record. Refreshes, browser closure, intermittent connectivity, failed GPS samples, failed analytics, and failed public-feed updates must not destroy an active ride.

Each rider guest session may have at most one open rider-created ride in `READY` or `ACTIVE`. Repeated taps, refreshes, or requests to begin another ride must return or continue the existing open ride. A new ride becomes available after the prior ride reaches a terminal state.

Initial state machine:

```text
READY → ACTIVE → COMPLETED
                  ↘ INTERRUPTED

READY → EXPIRED   (only after an experimentally chosen timeout since the last meaningful pairing or QR activity)
ACTIVE → EXPIRED  (only for ordinary stale/abandoned cleanup when no recovery prompt is possible)
```

Every ride receives a new cryptographically random internal ID and an unrelated public alias such as `RIDE-X7K2M9`. Public IDs identify rides, never persistent people. Never infer a driver identity or history from public IDs.

## Guest-first identity

Use cryptographically random browser/session tokens, stored securely and associated server-side with rides. Attempt to recover an active/recent passenger session on the same device without requiring username/password authentication.

Because the cloud frontend and Pi API are different sites, guest ride clients use the HttpOnly session cookie when available and may fall back to the returned opaque session token in browser storage sent as an `Authorization: Bearer` header. Never place this session token in a QR URL or public response. The server must enforce the same session and one-open-ride rules for either transport.

Do not add accounts, profiles, ratings, verification, or persistent driver identity until real trial evidence justifies them.

Rider and driver guest histories show the local completion date and time alongside each completed record. The global Activity view loads the applicable private rider and driver records for the browser guest session, clearly labels the role, and never treats a driver trip as public data. These timestamps describe the server-recorded completion; they do not require an account and remain private to the browser guest session that owns the ride.

## GPS, metering, and map

Both rider and driver browser/devices supply location. Before every ride, after pairing and before `BEGIN RIDE`, each endpoint automatically performs a GPS pre-flight: it obtains a fresh high-accuracy coordinate and sends latitude, longitude, estimated accuracy, and capture time to the server. The server validates and persists that receipt; it refuses to enable or accept `BEGIN RIDE` until both pre-flights are accepted, less than five minutes old, and no more than 250 m apart. If the browser succeeds and the server accepts the pre-flight, no location action is shown. Only when the automatic pre-flight cannot establish readiness is an explicit Check location action shown. That action must call browser geolocation immediately in the tap handler, before asynchronous bookkeeping, to preserve Safari permission behavior. A readiness fix allows up to 100 m estimated accuracy so an indoor Safari user is not blocked by a transient coarse first fix; active-meter samples retain the stricter 50 m filtering rule. A browser may not display a permission prompt again if the user already granted or denied location; the required invariant is a fresh successful fix per ride, not a forced repeated prompt. Record the smallest useful point model:

The displayed readiness state must use the identical coordinate-backed, server-accepted, five-minute validation as `BEGIN RIDE`; never render a historical `READY` marker as a successful pre-flight.

Before `ACTIVE`, the rider may cancel a pending or paired but unstarted driver and generate a new QR. This invalidates the pending/paired driver association and returns the existing ride to its QR-pairing state; it is a recovery route for changed plans or a failed pre-flight, not a second open ride. While the four-digit code is pending, both rider and driver see the same server-issued five-minute expiry countdown.

A paired but unstarted driver may move to a different browser using a one-time, five-minute browser-transfer link. It transfers the anonymous driver session—not the single-use QR token—to the new browser, invalidates the old browser session for that ride, clears that driver’s pre-flight, and requires a new server-accepted pre-flight before `BEGIN RIDE` is enabled.

```text
latitude, longitude, timestamp, accuracy, speed
```

The browser's optional GPS-reported speed is retained as telemetry and corroborating evidence, but is not required for distance or fare calculation. Distance is calculated from accepted coordinate checkpoints and timestamps; submitted speed must never be treated as the authoritative meter.

While `ACTIVE`, both endpoints immediately submit one opening location sample as a non-blocking operational check, then periodically send samples to the server. Their continuing schedules are staggered from the server-issued start time: rider at 0/20/40 seconds and driver at 10/30/50 seconds of each minute. Each scheduled slot invokes a fresh `getCurrentPosition` request; do not rely on opportunistic `watchPosition` callbacks, which mobile browsers may not issue for a stationary device. Before attempting an upload, each phone persists its own active-ride samples to a bounded IndexedDB outbox. A failed upload remains queued and is retried in captured-time order after an `online` event, a successful Lime Wheels API response, or the next sampling slot. Server records label each sample `DIRECT` or `INDEXEDDB` for private operational analysis; this is diagnostic provenance, not public data. Once a recovered batch begins, every remaining queued point in that flush is labelled `INDEXEDDB`, even if it had not individually attempted an upload before the outage recovered. IndexedDB preserves samples already captured while reception is unavailable, but a browser cannot capture new samples after the OS suspends it due to manual lock/backgrounding. Apply basic filtering: reject clearly inaccurate samples and physically impossible jumps, then accumulate distance within each device trace. Never add rider and driver distance together; it would charge the same road twice. The meter retains the furthest accepted cumulative trace so the driver can cover a rider-location failure. The map prefers rider points and falls back to driver points when no rider points exist. Do not make sophisticated map matching a prerequisite. The ride screen is a digital meter first: status, elapsed time, distance, fare, then a small journey-evidence map.

For the first physical trial, use a roughly 10-second location-sampling interval and optimize for short rides of approximately five minutes. Treat these as starting parameters to measure, not permanent product rules.

The browser MVP cannot guarantee location collection while the rider locks the device or backgrounds Lime Wheels. During an active ride, offer a rider-controlled screen wake lock when supported, visibly warn when the page has been backgrounded, and instruct the rider to keep the active ride page visible and unlocked. A wake lock prevents ordinary automatic screen locking only; it cannot override a manual lock or keep browser GPS reliable after the user switches apps.

When the active rider page becomes visible again, request and persist a fresh location immediately. The server adds the straight-line segment from the last accepted point to this returned point, subject to normal accuracy and impossible-jump filtering. This recovers a lower-bound distance for the gap, but cannot reconstruct unobserved detours or claim the exact route travelled while the browser was suspended.

The map needs no destination search, routing, ETA, turn-by-turn navigation, or route optimization. Leaflet/OpenStreetMap or an equivalent lightweight solution is sufficient for the first slice, subject to normal tile and attribution requirements.

## Fare and payment semantics

Keep fare policy configurable. A first implementation may expose:

```text
baseFare + distance × distanceRate + duration × timeRate
```

with a configurable minimum fare. Do not hard-wire business policy into UI or domain logic.

For the cash-first trial, calculated fares are rounded down to 10-cent increments before display and finalization. This keeps the live meter and recorded handoff amount consistent and avoids one-cent cash amounts.

Lime Wheels calculates a **FARE**; it does not know whether an external bank transfer completed. Never label an unverified amount as `PAID`, `REVENUE`, or equivalent.

At finalization, the rider may select `PayID`, `Cash`, or leave the settlement method unrecorded. The paired driver may also finalize an active ride when the rider cannot, but that driver path records no settlement method or PayID. Before the driver can finalize, they must manually confirm that they checked the rider has their payment details; that local acknowledgement is not evidence that a payment occurred. For PayID, offer `Mobile`, `Email`, and `Other` (for example an ABN or organisation identifier) as an input aid; Lime Wheels does not verify the PayID recipient. PayID is optional; when supplied, it is kept privately with the ride and the completed screen provides individually copyable PayID, fare, description, and ride-reference values for the banking app. After finalization, keep the rider on that completed ride so those values remain immediately available; use a short transient confirmation after each copy action. The selected settlement method is only a recorded handoff preference: it never means payment was verified. Investigate banking deep links only as an enhancement; fallback copy actions must remain excellent. Never publish PayIDs or phone numbers.

## Public activity and privacy

Public activity is a simple investor/demo view, not an internal database view. Each ride must receive a fresh unrelated random public ID, so two rides cannot be linked by the identifier alone. This prevents direct ride-history linking through IDs, but is not a guarantee that observers cannot infer a relationship from timing, unusual fares, or recognizable locations/routes.

For the MVP, public activity may show the fare as calculated and may show rough distance and approximate start/end areas. It must not expose session tokens, internal IDs, exact sensitive GPS history, PayIDs, phone numbers, IP addresses, device/browser identifiers, or persistent guest identifiers. Do not publish more exact route or person-identifying data merely because it could potentially be hidden later: public data may be copied or retained externally.

Keep internal and public models separate. Aggregate labels must distinguish `FARES CALCULATED` from revenue.

The initial public activity feed is more important than a public map. Polling is acceptable for the first prototype; use SSE or WebSocket only when the observed product need warrants it.

## Admin dashboard

Operational ride reports are private. The normal guest experience must not expose public activity or ride reports. The site may show an **Admin login** link, but guests remain guest users and do not need to log in for rides.

The temporary MVP admin account is configured by `CORRIDOR_ADMIN_USERNAME` and `CORRIDOR_ADMIN_PASSWORD`, defaulting to `admin` / `cayetano` only for this controlled experiment. The password must be stored as a salted scrypt hash in SQLite, never plaintext. Admin authentication uses a separate short-lived HttpOnly session cookie and protects the dashboard API. No password-reset or account-management flow is required yet.

The admin login screen includes blank username and password fields. Do not prefill or hard-code the username in the UI; the submitted username and password are sent to the configured admin login endpoint.

The private dashboard may show running trips, recent ride reports, calculated fares, distance, duration, pairing state, GPS-point counts, interruption information, and the active fare policy. Its internal navigation separates overview, trips, trip inspector, and feedback: reports and filters belong only in Trips, while one selected ride's telemetry belongs only in Trip inspector. Inspector telemetry polling runs only while that tab is visible with a selected ride, and is cleaned up immediately on leaving the tab or selecting a different ride. An authenticated admin may inspect one chronological private GPS timeline containing readiness/pre-flight events and accepted location samples. The display calls the first accepted active point from each phone `Initial point`, later direct submissions `Active location`, and queued/recovered submissions `Recovered location`; it retains point time, accuracy, per-segment and cumulative distance, and a conservative movement/no-material-movement label. It is newest GPS-recorded time first, with deterministic type and phone ordering for equal timestamps. An accepted sample is stored once as the authoritative point, not duplicated as a separate diagnostic event. Exact points remain private operational data and must not be published through unauthenticated endpoints.

The dashboard's daily ride metric means rides completed today, based on `completed_at`; it must not count rides merely created today. Private ride reports include every ride status (`READY`, `ACTIVE`, `COMPLETED`, `INTERRUPTED`, and `EXPIRED`) and support status filtering plus ascending or descending date ordering, newest first by default.

Optional driver failure feedback is stored in a private `incident_feedback` table and shown in the admin dashboard. It is plain text only, parameterized, limited to 300 characters, and has no email field. Do not expose it publicly or store unnecessary device, IP, PayID, or identity data. The driver remains anonymous to the product while the feedback is associated with the interrupted ride for operational investigation. Ride metrics, GPS points, and state details remain in their existing records and are not copied into the message.

## Failure behavior

- A temporary client disconnect does not end an active ride.
- A failed GPS sample is retried or skipped.
- A failed map render does not stop metering.
- A failed analytics/public-feed update is retried or ignored.
- An abandoned active ride may expire only after a server-side timeout. The current maximum is 24 hours since the last accepted ride activity; a stale active ride becomes `EXPIRED` with reason `ABANDONED`.
- The server remains authoritative after refresh or browser closure.

During a client-visible outage, both rider and driver screens must show a clear `Trying to reconnect` state and continue short authenticated status/health requests until the API responds again. `navigator.onLine` is only a hint; a successful server ride-state response is the meaningful recovery signal.

When the server returns after a restart or interruption, the rider receives the recovery decision. The rider can confirm `RIDE IS STILL ACTIVE`, which resumes the ride after server acknowledgment, or confirm `I FINISHED THE RIDE`, which ends the ride from the rider side using an explicitly labelled post-outage completion path. If the rider cannot confirm a trustworthy continuation, the ride becomes terminal `INTERRUPTED`. The driver screen follows the server state and shows either the resumed ride, the rider-ended completion, or a recorded failure.

For a terminal interruption, the driver sees: `This failure has been recorded. Lime Wheels will look into it immediately. Sorry for the inconvenience.` The driver may optionally submit a message explaining what happened. The plain-text message is stored in the private `incident_feedback` table for admin review and is not sent by email in the MVP.
- A server interruption must not be represented as a normal completed ride or an ordinary fare payment.
- The cloud-hosted frontend must distinguish page availability from Lime Wheels API availability.
- If the API is unavailable, show a clear temporary service-outage message and disable ride creation, QR generation, pairing, BEGIN RIDE, location submission, and finalization actions that require the server.
- An active rider or driver page may remain visible with its last known state, but must freeze its elapsed-time display, label the reading as last known, show that it is reconnecting, and must not present stale readings as live.
- A driver who scans a QR while the API is unavailable must see the same service-outage explanation rather than a misleading pairing screen.

## Recovery after server interruption

The first prototype does not require a redundant server or automatic failover. A Pi power loss or process crash is handled as restart recovery:

- Persist completed rides and accepted points before acknowledging writes.
- On startup, reload the database rather than relying on process memory.
- Inspect rides left in `ACTIVE` and use their last activity/location timestamp to determine whether recovery is possible.
- If recovery is possible, ask the rider whether the ride is still happening. If confirmed, resume metering; if declined, end the ride as `INTERRUPTED`.
- If the rider does not respond within the recovery window, end the ride as `INTERRUPTED`.
- Do not blindly resume an old meter and do not mark an interrupted ride as normally completed.
- Preserve completed rides and their records.
- Let clients reconcile on their next request and show a clear system-interruption explanation when applicable.

An `INTERRUPTED` ride preserves the last known measurements for context, but unknown/untrusted fields must be labelled clearly. It must not be presented as `PAID`, normal `COMPLETED`, or verified final fare. This is different from a database backup. A backup would be a second copy protecting against microSD corruption, accidental deletion, or unrecoverable filesystem damage. A second copy is intentionally deferred for the first experiment.

## Smallest coherent vertical slice

Build and test this path on two real phones in a moving vehicle:

```text
QR → Begin → GPS / timer / map / fare → PayID → Finalize → history / public activity
```

Avoid premature work on dispatch, matching, navigation, native apps, wallets, cryptocurrency, surge pricing, social features, elaborate analytics, sophisticated authentication, or complex map matching.

## Initial hosting posture

The first controlled prototype uses a split availability model: the frontend/page shell may be hosted in the cloud (for example, Vercel), while the authoritative Node.js API and SQLite database run on the always-on Raspberry Pi through HTTPS tunnel access. The cloud page may remain reachable while the Pi API is down. Keep deployment-specific limits out of application logic.

In a cloud deployment, browser clients use same-origin `/api/*` URLs and the Next.js deployment forwards them server-side to the named Pi tunnel hostname. This prevents a rider's device from independently resolving or connecting to the tunnel hostname. Configure that upstream as the non-public `CORRIDOR_API_PROXY_TARGET`; do not expose it as a browser build variable. The Pi remains authoritative and no Vercel function writes directly to SQLite.

The application must use short HTTP requests for GPS, status, pairing, begin, and finalize operations. Do not hold one server request open for the duration of a ride. Durable ride state remains on disk/database, not process memory.

When the frontend is served from a different HTTPS site than the Pi API, authenticated guest/admin cookies must be issued as `SameSite=None; Secure`. For local LAN HTTP testing, retain `SameSite=Lax` so the browser accepts the cookie. Cookie attributes are selected from the request origin; the API must allow only configured frontend origins.

## Core domain shape

Conceptual entities are:

- `Ride`: internal ID, public ID, status, pairing status, timestamps, distance, duration, fare, PayID, rider/driver guest-session references, last activity/location timestamps, recovery/interruption timestamps, and expiry/interruption reason where relevant.
- `RidePoint`: ride reference, latitude, longitude, accuracy, speed, recorded time.
- `GuestSession`: token hash, role, creation time, last-seen time.
- `FarePolicy`: base fare, per-distance rate, per-time rate, minimum fare.
- Pairing secrets: store only a hash of the one-time code, with expiry and failed-attempt count; never persist or publish the raw code as ride data.
- Runtime heartbeat: a small persisted server heartbeat used during restart recovery.

Candidate API boundaries include ride creation, QR join, pairing-code verification, begin, location ingestion, ride retrieval, finalize, history, and sanitized public rides. Names and transport may change, but the server-owned state and separation of public/private data must not.

## Documentation and decision hygiene

`CURRENT_CONTEXT.md` contains the active implementation state, next work, trial observations, and unresolved questions. It may be edited frequently. When an item becomes a core product or architecture decision, update both this file and `CURRENT_CONTEXT.md`; put the stable rule here and the rationale/status in the context file.

When implementing, prefer the smallest reversible change that tests the hypothesis. Record meaningful decisions and observed behavior rather than speculative features.
