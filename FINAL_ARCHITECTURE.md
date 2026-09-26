# Lime Wheels Final MVP Architecture

Status: **Implementation handoff**  
Scope: **smallest coherent phone-first vertical slice**

This is the implementation blueprint for the first Lime Wheels experiment. It turns the durable product rules in [AGENTS.md](AGENTS.md) and the table proposal in [MVP_SCHEMA.md](MVP_SCHEMA.md) into one concrete structure. It deliberately leaves future marketplace, account, payment, and scaling work out of the MVP.

## 1. MVP outcome

The MVP is complete when two real phones in a moving vehicle can perform this flow:

```text
Rider opens Lime Wheels
  → BEGIN RIDE
  → QR appears with Lime Wheels wordmark underneath
  → Driver scans with normal camera
  → Driver receives a four-digit code
  → Driver tells code to rider
  → Rider enters code
  → Driver presses BEGIN RIDE
  → Rider phone sends GPS samples about every 10 seconds
  → Server calculates time, distance, and configurable fare
  → Small Leaflet map shows journey evidence
  → Rider optionally records PayID, cash, another method, or no method and finalizes
  → Rider history, private driver completed trips, and sanitized public activity update
```

The driver never needs an account, app installation, destination, payment setup, or separate home-page button.

## 2. Final technology choices

| Concern | Choice | Boundary |
|---|---|---|
| Frontend | Next.js App Router 16.1.0, React 19.2.3, TypeScript | Cloud page shell and mobile UI |
| Styling | Tailwind CSS 4.x, using the `sydremoapp` and Opcient structural conventions | Phone-first presentation |
| Map | Leaflet 1.9.4 + React-Leaflet 5.0.0 | Client-only journey evidence map |
| QR generation | `qrcode` 1.5.4 | Server creates payload; client displays generated image |
| API runtime | Node.js 22.22.0 | Raspberry Pi authoritative service |
| Database | SQLite | Durable Pi-local ride state |
| SQLite adapter | `better-sqlite3` 13.0.3 with direct SQL | Adapter, not a second database or ORM |
| Access | HTTPS tunnel from public frontend to Pi API | Cloud page can be live while Pi is unavailable |
| Live updates | HTTP polling | Simpler first experiment; no long-lived request |
| Process supervision | Existing Pi service tooling/systemd/pm2 choice | Restart API and run recovery on startup |
| Repository | Private GitHub repository `therealjosemaria/corridor` | Source control and handoff |

`better-sqlite3` is the Node.js binding used to access SQLite. SQLite remains the database. It is selected because it gives synchronous, transactional, direct SQL access with minimal moving parts on one Pi-owned Node process. The application does not need an ORM.

Node.js is needed because the Pi must run the API, enforce state transitions, create sessions and tokens, write SQLite, filter GPS, calculate fares, and perform restart recovery. The browser must not write directly to the database.

## 3. Deployment topology

```text
Passenger/driver phones
        │
        │ HTTPS page and assets
        ▼
Cloud frontend / Vercel-compatible Next.js deployment
        │
        │ same-origin /api/* rewrite; short HTTPS API requests
        ▼
Cloudflare Tunnel or equivalent
        │
        ▼
Raspberry Pi
  ├── Node.js Lime Wheels API
  ├── SQLite database on local disk
  └── restart recovery / heartbeat
```

Rules:

1. The Pi API and SQLite database are authoritative.
2. The cloud frontend may render while the Pi API is down.
3. A page being reachable does not mean the ride service is available.
4. Browser clients call same-origin `/api/health` before server-dependent actions and show `AVAILABLE`, `DEGRADED`, or `UNAVAILABLE`. The cloud frontend forwards `/api/*` server-side to the tunnel, so devices do not independently resolve the tunnel hostname.
5. No Vercel function or cloud process may write to the Pi's SQLite file directly.
6. Ride operations are short HTTP requests. No request remains open for the duration of a ride.
7. The tunnel should expose only the API origin and should use HTTPS, restrictive origin checks, and rate limits.

The existing Codex/Tailscale tunnel is not automatically the Lime Wheels tunnel. Create and measure a dedicated reachable API path when implementation begins.

## 4. Repository layout

```text
corridor/
├── AGENTS.md
├── CURRENT_CONTEXT.md
├── FINAL_ARCHITECTURE.md
├── MVP_SCHEMA.md
├── package.json
├── next.config.ts
├── tsconfig.json
├── app/
│   ├── layout.tsx
│   ├── page.tsx
│   ├── help/page.tsx
│   ├── ride/[publicId]/page.tsx
│   ├── join/[publicId]/page.tsx
│   ├── driver/trips/page.tsx
│   ├── activity/page.tsx
│   └── history/page.tsx
├── components/
│   ├── corridor-shell.tsx
│   ├── service-status.tsx
│   ├── ride-qr.tsx
│   ├── pairing-code.tsx
│   ├── ride-meter.tsx
│   ├── ride-map.tsx
│   ├── payid-handoff.tsx
│   └── public-activity.tsx
├── lib/
│   ├── api-client.ts
│   ├── session.ts
│   ├── public-sanitizer.ts
│   ├── validation.ts
│   └── rides/
│       ├── service.ts
│       ├── state.ts
│       ├── pairing.ts
│       ├── fare.ts
│       └── location-filter.ts
├── server/
│   ├── index.ts
│   ├── db.ts
│   ├── migrate.ts
│   ├── schema.sql
│   ├── recovery.ts
│   └── routes/
├── public/
│   └── brand/
├── data/
│   └── corridor.db                 # ignored; Pi runtime data
└── tests/
    ├── state.test.ts
    ├── pairing.test.ts
    ├── fare.test.ts
    └── location-filter.test.ts
```

The repository contains the phone-first UI, authoritative API, SQLite schema/service, focused tests, recovery loop, and Pi deployment handoff. Physical two-phone validation and installing the service/tunnel on the target deployment remain operational steps. The repository is private on GitHub and the local `main` branch tracks `origin/main`.

## 5. Phone-first UX contract

Design and test portrait widths around 320–430px first. Desktop is secondary.

- One-column layouts and full-width primary actions.
- Touch targets at least 44px high.
- No hover-only controls.
- No assumption that the user can type comfortably while moving.
- Driver screen has one obvious action: `BEGIN RIDE`.
- Rider screen keeps status, timer, distance, fare, and `FINALIZE RIDE` visible without hunting.
- Map is compact and secondary to the meter.
- Use plain language and explicit stale/reconnecting states.
- Avoid desktop navigation, marketing sections, and dense tables on active ride screens.

### Routes

| Route | Purpose |
|---|---|
| `/` | App-like rider entry point and service status |
| `/help` | Short explanation of what Lime Wheels is and how QR pairing works |
| `/ride/[publicId]` | Rider QR, pairing entry, meter, map, PayID, finalization, recovery |
| `/join/[publicId]` | Driver QR landing, pairing code display, `BEGIN RIDE` |
| `/driver/trips` | Driver guest-session completed-trip history after rider finalization |
| `/activity` | Sanitized investor/demo activity |
| `/history` | Rider guest-session history |

Home content should be approximately:

```text
Lime Wheels

Need a ride going your way?

[ BEGIN RIDE ]

How it works  (?)
```

There is no separate driver CTA.

## 6. Ride and pairing state

### Ride state

```text
READY → ACTIVE → COMPLETED
  │       │
  │       ├── INTERRUPTED
  │       └── EXPIRED
  └── EXPIRED
```

`COMPLETED`, `INTERRUPTED`, and `EXPIRED` are terminal.

- `READY`: rider created the ride; QR or pairing may still happen.
- `ACTIVE`: paired driver pressed `BEGIN RIDE`; meter is running.
- `COMPLETED`: rider finalized normally; fare is calculated and recorded.
- `INTERRUPTED`: server failure/recovery made normal continuation or finalization untrustworthy.
- `EXPIRED`: normal timeout or abandonment without a trusted active ride completion.

### Pairing state

Pairing is separate from ride state:

```text
UNPAIRED → PENDING → PAIRED
             │          │
             ├── EXPIRED └── ride may begin
             └── INVALIDATED
```

Pairing procedure:

1. `POST /rides` creates a `READY` ride, rider guest session, opaque QR token, and `UNPAIRED` attempt.
2. Driver scans the QR. `POST /join` validates and consumes the token exactly once.
3. Server creates a driver guest session and a random four-digit code. Only a hash is stored.
4. Driver sees the code and tells it to the rider.
5. Rider submits the code to `POST /pair`.
6. Server verifies attempts/rate limits, binds the driver session, invalidates the code, and changes pairing to `PAIRED`.
7. Driver page polls and receives `BEGIN RIDE`.
8. A second QR scan cannot create another driver for the same ride.

QR token rules:

- New cryptographically random token for every QR issuance.
- Five-minute initial expiry.
- Single-use on successful scan.
- Rider QR regeneration invalidates the previous token and pending pairing attempt.
- Token is opaque and contains no personal data, code, PayID, or internal UUID.

Four-digit code rules:

- Generated only after QR scan.
- Five-minute expiry.
- Maximum failed attempts per pairing attempt.
- Rate-limit repeated submissions by session and ride.
- Invalidate immediately after success.
- Never include in QR URL or public responses.

The code is a proximity check, not identity authentication.

## 7. API contract

All requests use JSON over HTTPS. Responses are participant-scoped. Every mutating endpoint must be idempotent or reject duplicate work safely.

| Method | Endpoint | Caller | Result |
|---|---|---|---|
| `GET` | `/api/health` | Anyone | API/database availability only |
| `POST` | `/api/rides` | Anonymous browser | Creates rider session and `READY` ride |
| `GET` | `/api/rides/:publicId` | Rider or paired driver | Current permitted ride view |
| `POST` | `/api/rides/:publicId/join` | QR token | Consumes token; creates pending driver session/code |
| `POST` | `/api/rides/:publicId/pair` | Rider session | Verifies four-digit code |
| `POST` | `/api/rides/:publicId/regenerate-qr` | Rider session | Invalidates old pairing and issues new QR |
| `POST` | `/api/rides/:publicId/begin` | Paired driver session | `READY → ACTIVE` |
| `POST` | `/api/rides/:publicId/location` | Rider session | Filters and persists one GPS point |
| `POST` | `/api/rides/:publicId/finalize` | Rider session | Optionally stores PayID and settlement preference; `ACTIVE → COMPLETED` |
| `GET` | `/api/rides/history` | Rider session | Rider's recent rides only |
| `GET` | `/api/rides/driver-history` | Driver session | Driver's completed trips only |
| `GET` | `/api/admin/rides/:publicId/telemetry` | Admin session | Private accepted GPS points and movement evidence for one ride |
| `GET` | `/api/public/rides` | Anyone | Sanitized activity only |

### Authorization matrix

| Action | Rider session | Paired driver session | Public |
|---|---:|---:|---:|
| Create ride | Created by endpoint | No | No |
| View participant ride | Yes | Yes | No |
| Join QR | No | Token only | No |
| Verify pairing code | Yes | No | No |
| Regenerate QR | Yes | No | No |
| Begin ride | No | Yes | No |
| Send location | Yes | No | No |
| Finalize | Yes | No | No |
| View rider history | Yes | No | No |
| View driver completed trips | No | Yes | No |
| View activity | No | No | Sanitized only |

## 8. Data and privacy boundary

Use the schema in [MVP_SCHEMA.md](MVP_SCHEMA.md). Core tables are:

- `rides`
- `guest_sessions`
- `pairing_attempts`
- `ride_points`
- `fare_policies`
- `runtime_state`

Private/internal data includes exact points, tokens, session hashes, exact timestamps, PayID, IP/device metadata if collected, and internal IDs.

Public activity may include:

- fresh public ride alias;
- `ACTIVE`, `COMPLETED`, or other safe display state;
- exact calculated fare for the investor/demo view;
- rough distance;
- approximate start and end areas;
- rounded duration.

Public activity must not include:

- PayID or phone number;
- QR token, pairing code, session token, or internal UUID;
- exact GPS points or exact route history;
- IP, browser, device, or persistent guest identity;
- a driver/rider profile or cross-ride identifier.

Fresh UUIDs/public aliases prevent direct identifier-based linking, but they do not make routes anonymous if timing or recognizable locations reveal a relationship. Public data should therefore be sanitized at the query/DTO boundary, not hidden only in the UI.

## 9. GPS, map, and fare

The rider browser supplies a point approximately every ten seconds while the ride is `ACTIVE`:

```text
latitude, longitude, timestamp, accuracy, speed
```

The server:

1. validates range and timestamp;
2. rejects clearly poor accuracy samples;
3. rejects physically impossible jumps;
4. calculates Haversine distance from the prior accepted point;
5. persists only accepted points;
6. updates the ride's cumulative distance transactionally.

The client displays the accepted points as a small Leaflet polyline. No destination, navigation, ETA, route optimization, or map matching is required.

Initial configurable trial policy:

```text
base fare:       A$5.00
distance rate:   A$0.40/km
time rate:       A$0.10/minute
minimum fare:    A$5.00
commission:      A$0.00
surge:           disabled
```

Store money as integer cents. The ride stores the policy reference used for its calculation. The cash-first trial rounds payable fares down to 10-cent increments. The UI label is always `FARE`; external PayID payment is not verified by Lime Wheels.

## 10. Interruption and availability behavior

### API unavailable before a ride

The cloud page remains reachable but shows:

```text
Lime Wheels is temporarily unavailable.
Please try again shortly.
```

Disable QR creation, pairing, begin, location submission, and finalization. Never generate a local fake QR, code, fare, or confirmation.

### Temporary outage during a ride

Keep the last known ride view visible with:

```text
Connection interrupted
Reconnecting…
Last updated: <time>
```

Do not claim that the timer, location, fare, or state is currently live.

### Restart recovery

On startup:

1. load SQLite and mark startup time;
2. compare prior heartbeat with startup time;
3. preserve all `COMPLETED` rides;
4. inspect `READY`/pending rides against normal expiry;
5. inspect `ACTIVE` rides using last activity and accepted location timestamps;
6. prompt a reconnecting rider when recovery is plausible;
7. resume only after explicit rider confirmation and a fresh server acknowledgment;
8. transition to terminal `INTERRUPTED` if the rider declines or the recovery window expires;
9. preserve last known measurements but label untrusted/unknown values clearly.

Never blindly resume an old meter. Never label `INTERRUPTED` as normal completion, `PAID`, or revenue.

## 11. Implementation sequence for Luna

Work in small vertical increments, keeping the app runnable after each step.

1. Confirm package versions and initialize SQLite schema.
2. Implement session cookies, token hashing, and request validation.
3. Implement ride creation, state transitions, and QR generation.
4. Implement driver join, code display, rider pairing, and single-use invalidation.
5. Implement driver `BEGIN RIDE` and rider polling.
6. Implement rider geolocation, ten-second sampling, server filtering, and distance accumulation.
7. Add Leaflet client component and route polyline.
8. Add configurable fare calculation and active meter.
9. Add PayID entry/copy and normal finalization.
10. Add history and public sanitizer/activity feed.
11. Add health/reconnecting/outage states.
12. Add restart recovery and `INTERRUPTED` presentation.
13. Add focused tests for state, pairing, fare, idempotency, location filtering, and public sanitization.
14. Run the two-phone moving-vehicle trial and record observations in `CURRENT_CONTEXT.md`.

Do not add accounts, ratings, dispatch, matching, navigation, wallets, payment verification, native apps, push infrastructure, complex map matching, or redundant hosting during this sequence.

## 12. Definition of done

The MVP is ready for the first controlled trial when:

- a rider can create a fresh QR in under a few seconds;
- a driver can scan without installing anything;
- a scan creates a one-time code and a second scan cannot duplicate the ride;
- the rider must confirm the code before the driver can begin;
- refreshes and browser closure do not lose server-owned ride state;
- a driver can begin with one obvious button;
- a rider sees timer, accepted distance, fare, and a small route map;
- poor GPS samples do not create obvious distance spikes;
- PayID remains private and copyable;
- finalization creates a normal `COMPLETED` record only when the server confirms it;
- outage/recovery produces a clear `INTERRUPTED` outcome when continuation is not confirmed;
- history shows only the current rider guest session's rides;
- public activity contains only sanitized demo fields;
- the complete path works on two phones in a moving vehicle;
- no unresolved error blocks the core ride loop.

## 13. Explicit non-goals

The first release is not a ride-hailing marketplace, driver-dispatch system, navigation app, payment processor, social network, reputation system, identity provider, or fault-tolerant production network. It is a measurable protocol experiment for spontaneous same-direction rides.
