# QKD Chat Network

An educational, end-to-end TypeScript monorepo that turns a **simulated BB84 quantum key distribution run** into a **two-participant encrypted chat room**.

Alice creates a private room (display name + password) and shares the generated Room ID. Bob joins with the Room ID + password; a third participant is rejected. Both browsers follow the same BB84 run in a multi-page laboratory workspace — paced photon stream, channel visualization, protocol timeline, QBER analytics and reconciliation view — then chat with **AES-256-GCM** using a **256-bit key derived locally in each browser** from the run's kept secret bits. The complete key is revealed in the browser only after both sides confirm the same key, and chat unlocks only after successful confirmation.

> **Honest scope:** this is an educational BB84 simulation, not production QKD security and not a hardening guide for hostile networks. The "quantum channel" is simulated classically over the internet. Keys live only in browser memory. The relay sees public protocol metadata (including sampled bits, block parities, confirmation tags and the simulated photon polarizations) and ciphertext, and a malicious server could observe the simulated photons or alter the transcript. QBER above the threshold means the channel is too disturbed under the model — it does **not** prove an eavesdropper was present.

## Repository layout

```
qkd-chat-network/
├─ packages/
│  ├─ bb84-engine/   Pure BB84 simulation: photon prep, basis encode/decode, Eve
│  │                 intercept-resend, noise, measurement, sifting, sampling,
│  │                 QBER, block parity reconciliation, transcript building.
│  ├─ crypto/        Web Crypto helpers: HKDF final 256-bit key, SHA-256
│  │                 fingerprint, directional keys, HMAC confirmation tag,
│  │                 AES-256-GCM encrypt/decrypt.
│  └─ protocol/      Shared Zod REST schemas, WS message types, RoomConfig,
│                    PRESET_INFO, message AAD builder.
├─ apps/
│  ├─ api/           Fastify + WebSocket relay/coordinator (TypeScript, Zod,
│  │                 scrypt password hashing, bearer tokens). In-memory store
│  │                 by default; optional PostgreSQL via Prisma.
│  └─ web/           React + TypeScript + Vite SPA (dark navy/cyan UI).
├─ prisma schema      apps/api/prisma/schema.prisma
├─ render.yaml        Render blueprint (API + PostgreSQL)
└─ package.json       pnpm workspace scripts
```

## Quick start (local)

Requirements: Node 22+ (tested on Node 24) and Corepack (bundled with Node). If `pnpm` is not installed globally, prefix commands with `corepack`:

```powershell
cd qkd-chat-network
corepack pnpm install
corepack pnpm --filter @qkd/api dev      # terminal 1: API on http://localhost:8787 (in-memory store)
corepack pnpm --filter @qkd/web dev      # terminal 2: web on http://localhost:5173
```

Or run both with `corepack pnpm dev`. The web app defaults to `http://localhost:8787`; override with `VITE_API_URL` in `apps/web/.env`.

### Web app pages

| Route | Purpose |
| --- | --- |
| `/` | Minimal landing page with conceptual BB84 channel hero and policy summary |
| `/how-it-works` | Nine-stage BB84 timeline with interactive mini-demos and scenario explanations |
| `/docs` | Technical documentation: quick start, architecture, policy, photon trace, key visibility, privacy boundary, limitations |
| `/create`, `/join` | Room creation (Alice) and room join (Bob) forms; after success the tab session is stored and the app navigates to `/lab` |
| `/lab` | BB84 Laboratory: experiment controls (scenario preset + photon budget 1,400 / 2,048 / 4,096, Start New Run, Pause/Resume trace, Replay trace, Skip trace, speed), timeline, channel visualization, live experiment stats, confirmed key panel and the complete photon stream table |
| `/analysis` | QBER Analytics: QBER chart and run history computed from the room's real completed runs, plus scenario interpretation |
| `/chat` | Secure Chat: unlocks only after a confirmed BB84 run; shows room/participants/security details and sends AES-256-GCM ciphertext through the relay |
| `/room/:roomId` | Legacy route. Redirects to `/lab` when the tab already holds the matching room session; otherwise explains that a session is needed and links to join/create |

Authenticated routes share one `RoomSessionProvider` shell, so WebSocket state, playback progress, confirmed key material and chat history survive client-side navigation between Lab, Analytics and Chat. A full page reload clears in-memory keys, so chat locks and a new run is required. `/lab`, `/analysis` and `/chat` without a tab session show an explicit "no active session" state.

The photon table exposes every generated photon of the selected run (all 1,400 / 2,048 / 4,096 rows) with columns for Photon ID, Alice's Bit (sealed unless you are Alice), Alice's Basis, Polarization, Eve Interception Status, Bob's Basis, Bob's Measurement, Basis Match, Sifting Result, QBER Sample Status and Final Result. It supports 25/50/100/250 rows per page, search by photon ID, filter chips (All photons, Matching basis, Discarded bits, Eve intercepted, QBER samples, Reconcile discarded), sortable columns, a row-detail inspector and CSV export of the filtered rows. The peer's raw bit is always shown as sealed because it never leaves the peer's browser.

The key panel stays locked until trace playback finishes and both browsers confirmed the same key. After confirmation it shows the complete 256-bit key from this browser's memory in hexadecimal or binary, its SHA-256 fingerprint, the Alice/Bob comparison and reconciliation stats, with Show/Hide and Copy controls and an educational-use warning. Aborted, insufficient, confirmation-failed, new-run, leave and reload paths never reveal a key.

### Try it with two browser profiles

1. Open http://localhost:5173 in browser profile A (or a normal window) → **Create a Room** → you are Alice. Copy the Room ID (`QKD-XXXXXXXX`) from the workspace sidebar/room card.
2. Open http://localhost:5173 in browser profile B (or a private window — sessions are stored in `sessionStorage`, per tab) → **Join a Room** → enter the Room ID, a display name and the same password → you are Bob.
3. Either browser picks a scenario preset and photon budget and clicks **Start New Run** (both browsers stay open; the run drives both).
4. Follow the paced trace in the laboratory: Prepare → Transmit → Sift → QBER → Reconcile → Confirm. The controls offer Pause/Resume trace, Replay trace, Skip trace and Slow/Medium/Fast speed. The channel visualization and experiment stats update in playback order, and the photon stream table lists every photon of the run.
5. After both browsers confirm the key, the key panel unlocks and reveals the 256-bit key; open **Secure Chat** to exchange encrypted messages. The relay stores ciphertext only.
6. Run again with **Full Eve** to see QBER rise above 11% and the run abort (key panel stays locked, chat stays locked and any active chat session is cleared). Try **Partial Eve** and **Noisy channel** (Eve off) to see that disturbance is not proof of Eve and that below-threshold runs are still kept locked when reconciliation leaves too few usable bits or key confirmation catches residual errors. Use **QBER Analytics** to compare completed runs from the room history.

Reloading a tab clears the in-memory key, so chat becomes locked until a new run is completed. Sessions/tokens survive in `sessionStorage` for that tab. Leaving the room, a new run, or any failed run also keeps chat locked.

## Tests, typecheck, build

```powershell
corepack pnpm -r test        # engine, crypto, web trace helpers, API end-to-end (two WebSocket clients)
corepack pnpm -r typecheck
corepack pnpm -r build       # API typecheck + web production build
```

The API test (`apps/api/test/api.test.ts`) spins up the real Fastify server on an ephemeral port, creates a room, joins Bob, rejects wrong passwords and a third participant, runs a complete no-Eve BB84 handshake over two WebSocket clients, confirms keys, exchanges AES-256-GCM messages, verifies ciphertext-only storage, rejects replay/duplicates, then runs full Eve and checks QBER abort + chat lock.

## Key policy defaults

| Parameter | Value |
| --- | --- |
| Photon count | default 1400; UI offers 1400 / 2048 / 4096; API accepts 1024–4096 (engine cap 4096) |
| Sifted target | 512 bits |
| QBER sample | 10% of sifted bits (`ceil`) revealed for estimation |
| QBER abort threshold | ≥ 11% aborts the run and discards the key |
| Reconciliation | block size 8; publish only per-block parity; blocks whose parities differ are discarded entirely |
| Minimum usable secret material | 320 bits (`keptBits - disclosedParityBits`) and ≥ 256 kept bits |
| Final key | exactly **256 bits / 32 bytes** via HKDF-SHA-256 from the kept bits (≥ 320 usable bits required), salted with the run ID (`qkd-chat-network/v1/salt/<runId>`) and info `final-key-256` |
| Chat cipher | AES-256-GCM, fresh random 96-bit IV per message, 128-bit tag |
| Directional keys | HKDF from final key: `qkd-chat-network/v1/alice-to-bob` and `.../bob-to-alice`, bound to `runId` |
| Message AAD | `qkd-chat-network/v1/message|roomId|runId|senderId|messageId|clientSeq` |
| Key confirmation | public transcript (`buildTranscript`) HMAC-SHA-256 with HKDF-derived confirmation key; server compares tags + fingerprints, never sees the key |

Presets:

- `NO_EVE` — ideal channel, Eve off, QBER ≈ 0%.
- `EVE_FULL` — Eve intercepts 100% of photons with random bases and resends; expected sifted QBER ≈ 25% → abort.
- `EVE_PARTIAL` — Eve intercepts 35% of photons; QBER rises (finite-run variance). A run may abort on QBER, end as `INSUFFICIENT_DATA` because discarding mismatched blocks leaves under 320 usable bits, or fail key confirmation because undetected even-error blocks remain; every failure path keeps chat locked.
- `NOISY` — Eve off, 6% channel noise; QBER rises to ≈ 6%, below the 11% abort line, so the QBER check accepts. Because the one-pass parity check cannot see an even number of flips inside a block, the two sides typically derive different keys and key confirmation fails (chat stays locked). This illustrates both that disturbance is not proof of Eve and why key confirmation matters.

## What stays where (trust boundary)

**In each browser (memory only, never persisted):**
Alice's raw prepared bits and polarizations, Bob's measurement outcomes, both sides' local bases, non-sampled sifted bits, block parity inputs, kept bits, final 256-bit key, confirmation key/tag preimage, directional AES keys, and message plaintext. Raw unsampled bits and derived keys never leave the browser.

**Sent to / stored by the relay:**
Room ID, hashed password (scrypt), hashed bearer tokens, display names, presence, room/run status, run config and public protocol data: both parties' bases (sent for public sifting and broadcast in `sim.sifted` so both tabs can render the same photon table), sampled sifted bits, block parities, QBER counts, kept/discarded block indices, confirmation fingerprint + tag, simulated photon polarizations, Eve trace metadata, and chat ciphertext + IV + routing metadata. In PostgreSQL, only this metadata and ciphertext are stored.

**Known simulation caveats:**
- The BB84 channel is a local simulation; Alice sends simulated polarizations through the server so Bob's browser can "receive" them. A real QKD link would use quantum hardware — the engine exposes plain functions so a hardware-adapter provider can replace the simulation later.
- Reconciliation is a deliberately simplified one-pass block-parity scheme: any block whose published parities differ is discarded, and an even number of bit errors inside an 8-bit block is invisible to a single parity bit. Runs with channel noise (for example `NOISY`) therefore usually fail HMAC key confirmation even when their QBER is below the 11% line. That is the expected, safe outcome in v1; a production system would use an interactive error-correction protocol such as Cascade with proper privacy amplification instead of discarding parity-mismatched blocks.
- The sampling seed is generated by the server per run (`sampleSeed`) and published in the run config; privacy amplification via HKDF is a labelled educational simplification, not information-theoretic PA against a quantum adversary.
- The server coordinates the run (compares QBER, parities, confirmation tags). A malicious server could deny service, observe public data, or tamper with the transcript, though it never learns the raw key bits from honest clients.
- Session tokens travel as `Authorization: Bearer` for REST and `?token=` on the WebSocket URL; terminate TLS in production and treat logs accordingly.
- Rooms expire 2 hours after creation; leaving/closing a room closes it for both participants. The default dev store is in-memory (single instance); use PostgreSQL for persistence and multi-instance deployments.

## REST API

All `/api/rooms/*` routes except creation/join require `Authorization: Bearer <token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness `{ ok: true }` |
| POST | `/api/rooms` | Create room `{ displayName, password }` → `{ roomId, participantId, role: "ALICE", token, expiresAt }` |
| POST | `/api/rooms/:roomId/join` | Join as Bob `{ displayName, password }`; generic 403 on wrong ID/password/full/expired; rejects 3rd participant |
| GET | `/api/rooms/:roomId` | Snapshot `{ room, participantId, role }` (participants, status, runs) |
| POST | `/api/rooms/:roomId/runs` | Start run `{ preset?, photonCount? }` (both participants must be connected; room must be READY or CHAT_ACTIVE) |
| GET | `/api/rooms/:roomId/messages` | Ciphertext history `{ messages }` (ciphertext + IV + routing metadata only) |
| POST | `/api/rooms/:roomId/leave` | Leave / close room for both participants |
| POST | `/api/rooms/:roomId/close` | Same as leave |

WebSocket: `ws://<api>/ws?token=<token>`.

## WebSocket protocol summary

Client → server:
`sim.photons` (Alice: index+polarization) → `sim.alice-bases`; server runs the simulated channel and sends `sim.channel` only to Bob + broadcasts `sim.eveTrace`; Bob measures locally and sends `sim.bob-bases`; server computes matched indices + public `sampleIndices` and broadcasts `sim.sifted`; both send `sim.sample` (sample bits only); server broadcasts `sim.qber` (if ≥ 11%, run finishes `ABORTED` and the room returns to `READY`); if accepted, both send `sim.parity` blocks; server broadcasts `sim.reconcile` (kept/discarded blocks, usable bits, canonical `transcript`); if sufficient, both derive the key and send `key.confirm`; matching tags → `key.confirmed` + `run.finished` + `room.state (CHAT_ACTIVE)`. Chat: `chat.message` (relay enforces active accepted run, unique message IDs and strictly increasing `clientSeq` per sender) → broadcast to both; recipient sends `chat.ack` → broadcast ack. Any abort keeps chat locked.

Server → client types are in `packages/protocol/src/index.ts` (`welcome`, `room.state`, `run.started`, `sim.channel`, `sim.eveTrace`, `sim.sifted`, `sim.qber`, `sim.reconcile`, `key.confirmed`, `run.finished`, `chat.message`, `chat.ack`, `chat.locked`, `error`, `pong`).

## PostgreSQL / Prisma (optional persistence)

The API uses the in-memory store unless `DATABASE_URL` is set, in which case `PrismaStore` is used.

```powershell
# 1. Set DATABASE_URL (see apps/api/.env.example) to a PostgreSQL instance.
corepack pnpm db:generate     # prisma generate
corepack pnpm db:push         # push schema (rooms, participants, simulation_runs, messages)
corepack pnpm --filter @qkd/api dev
```

The schema (`apps/api/prisma/schema.prisma`) stores a salted scrypt `passwordHash` for the room, SHA-256 `tokenHash` for participants, public simulation-run metadata/results, and message ciphertext/IV/metadata. It has **no columns for plaintext messages, raw bits, keys, or passwords**.

## Deployment notes

### Web → Vercel

- Import the repo in Vercel, set **Root Directory** to `apps/web` (pnpm workspace install runs from the repo root automatically).
- Framework preset: Vite. Build command `pnpm build` (or `pnpm --filter @qkd/web build` from root), output `dist`.
- Set environment variable `VITE_API_URL=https://<your-render-api>.onrender.com`.
- `apps/web/vercel.json` rewrites all routes to `/index.html` for client-side routing (`/how-it-works`, `/docs`, `/create`, `/join`, `/lab`, `/analysis`, `/chat`, legacy `/room/:roomId`).

### API + PostgreSQL → Render

- Use the included `render.yaml` blueprint (New → Blueprint) to create the free PostgreSQL database and Node web service.
- Build: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter @qkd/api prisma:generate`; Start: `pnpm --filter @qkd/api start`; health check `/api/health`. Because `DATABASE_URL` is injected from the database, the API uses Prisma. Apply the schema once after the first deploy with `pnpm db:push` (or run `prisma db push` from a Render shell).
- Set `WEB_ORIGIN` to your Vercel URL (comma-separated for previews/custom domains). `http://localhost:*` and `https://*.vercel.app` origins are also allowed by the CORS check; tighten `allowedOrigin` in `apps/api/src/app.ts` for stricter production use.
- WebSockets are supported; make sure the Render instance stays awake for live simulations (free instances spin down when idle).

## Scripts

| Command | Effect |
| --- | --- |
| `corepack pnpm dev` | Run API (tsx watch) and web (Vite) in parallel |
| `corepack pnpm build` | Build all workspace packages (API typecheck + Vite bundle) |
| `corepack pnpm test` | Run Vitest suites in all packages |
| `corepack pnpm typecheck` | Type-check all packages |
| `corepack pnpm db:generate` / `db:push` | Prisma client generation / schema push |
