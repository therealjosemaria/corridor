# Lime Wheels

Lime Wheels is a phone-first protocol for spontaneous same-direction rides.

The first vertical slice is:

```text
QR → four-digit pairing → Begin → GPS/timer/map/fare → PayID → Finalize → history/public activity
```

## Project handoff

- [Final architecture](FINAL_ARCHITECTURE.md)
- [Durable agent guide](AGENTS.md)
- [Current implementation context](CURRENT_CONTEXT.md)
- [MVP schema](MVP_SCHEMA.md)

## Local setup

Requirements:

- Node.js 22.x
- npm
- SQLite through the pinned `better-sqlite3` dependency

Install dependencies and initialize the database:

```bash
npm install
npm run db:init
```

The application and API are being implemented in phases. The Raspberry Pi API is authoritative; the cloud frontend is only a page/client layer.

## Development phases

1. Repository and project foundation
2. Sessions, rides, QR, and pairing
3. Begin, polling, GPS, distance, map, and fare
4. PayID, finalize, history, and public activity
5. Recovery, outage states, tests, Pi process supervision, and tunnel trial

Each phase must pass its focused tests and a manual phone check before the next phase begins.
