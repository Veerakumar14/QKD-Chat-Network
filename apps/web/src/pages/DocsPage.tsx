import { Link } from "react-router-dom";
import Footer from "../components/Footer";
import PublicNav from "../components/PublicNav";
import { ArrowRightIcon, BookOpenIcon, ShieldIcon } from "../components/Icons";

const SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "quick-start", label: "Quick start" },
  { id: "architecture", label: "Architecture" },
  { id: "protocol", label: "BB84 protocol & policy" },
  { id: "realtime", label: "API & WebSocket events" },
  { id: "photon-trace", label: "Full photon trace" },
  { id: "key-material", label: "Key material visibility" },
  { id: "trust", label: "Privacy & trust boundary" },
  { id: "limitations", label: "Limitations" },
];

export default function DocsPage() {
  return (
    <div className="public-page">
      <PublicNav />
      <main className="content-page docs-page">
        <header className="page-heading">
          <span className="eyebrow">Documentation</span>
          <h1>QKD Chat Network Docs</h1>
          <p>Technical reference for the educational BB84 laboratory, two-party rooms, and authenticated encrypted chat.</p>
        </header>

        <div className="docs-layout">
          <aside className="docs-toc" aria-label="Documentation contents">
            <span className="eyebrow">On this page</span>
            <nav>
              {SECTIONS.map((s) => (
                <a key={s.id} href={`#${s.id}`}>
                  {s.label}
                </a>
              ))}
            </nav>
          </aside>

          <article className="docs-body">
            <section id="overview" className="doc-section panel">
              <h2>Overview</h2>
              <p>
                QKD Chat Network turns an educational BB84 quantum key distribution simulation into a private two-person
                encrypted chat room. Alice creates a room, Bob joins with the Room ID and password, both browsers run the
                same synchronized simulation, and chat unlocks only after both sides confirm the same 256-bit key.
              </p>
              <div className="doc-callout">
                <ShieldIcon size={16} />
                <span>
                  This is an educational simulator. The quantum channel is modeled classically over the internet and is
                  not production QKD security.
                </span>
              </div>
            </section>

            <section id="quick-start" className="doc-section panel">
              <h2>Quick start</h2>
              <ol className="doc-steps">
                <li>
                  <strong>Create a room.</strong> Enter a display name and room password. You become Alice, and a Room ID
                  such as <code>QKD-3F1251F2</code> is generated.
                </li>
                <li>
                  <strong>Join from a second browser or device.</strong> Bob opens <code>/join</code> with the Room ID
                  and password. A third participant is rejected.
                </li>
                <li>
                  <strong>Start a BB84 run.</strong> In the BB84 Laboratory choose a scenario and photon budget, then
                  start the run. The room must have exactly two connected participants.
                </li>
                <li>
                  <strong>Watch the trace.</strong> Photons stream, bases sift, the 10% sample gives QBER, blocks
                  reconcile, and HMAC confirmation completes.
                </li>
                <li>
                  <strong>Inspect and chat.</strong> The full photon table, QBER analysis, key material panel and
                  encrypted chat are available from the room sidebar.
                </li>
              </ol>
            </section>

            <section id="architecture" className="doc-section panel">
              <h2>Architecture</h2>
              <div className="doc-grid">
                <div>
                  <h3>Frontend</h3>
                  <p>React + Vite + TypeScript single-page app with Web Crypto for all key derivation and encryption.</p>
                </div>
                <div>
                  <h3>Backend</h3>
                  <p>Fastify REST API + WebSocket relay. Coordinates rooms, run phases, confirmation and ciphertext routing.</p>
                </div>
                <div>
                  <h3>Shared packages</h3>
                  <p>
                    <code>@qkd/bb84-engine</code> — pure simulation engine. <code>@qkd/crypto</code> — HKDF, HMAC,
                    AES-256-GCM. <code>@qkd/protocol</code> — Zod schemas and shared message types.
                  </p>
                </div>
                <div>
                  <h3>Storage</h3>
                  <p>In-memory store by default; optional PostgreSQL/Prisma path when configured. Only public metadata and ciphertext are stored.</p>
                </div>
              </div>
            </section>

            <section id="protocol" className="doc-section panel">
              <h2>BB84 protocol &amp; policy</h2>
              <p>The simulator keeps the real protocol phases and policy values visible in the laboratory:</p>
              <div className="doc-table-wrap">
                <table className="doc-table">
                  <tbody>
                    <tr><th>Default photon budget</th><td>1,400 photons (options: 1,400 / 2,048 / 4,096)</td></tr>
                    <tr><th>Photon encoding</th><td>+ basis: bit 0 → 0°, bit 1 → 90°; × basis: bit 0 → 45°, bit 1 → 135°</td></tr>
                    <tr><th>Sifting</th><td>Positions where Alice and Bob chose the same basis</td></tr>
                    <tr><th>QBER sample</th><td>Random 10% of sifted positions</td></tr>
                    <tr><th>QBER abort threshold</th><td>11% — QBER at or above this aborts and discards the run</td></tr>
                    <tr><th>Reconciliation</th><td>8-bit blocks; one parity bit disclosed per block; differing blocks discarded</td></tr>
                    <tr><th>Usable secret bits</th><td>Kept bits minus disclosed parity bits; at least 320 required</td></tr>
                    <tr><th>Final key</th><td>Exactly 256 bits (32 bytes) via HKDF-SHA-256 privacy amplification</td></tr>
                    <tr><th>Key confirmation</th><td>SHA-256 fingerprint + HMAC-SHA-256 tag over the canonical transcript</td></tr>
                    <tr><th>Chat encryption</th><td>AES-256-GCM with directional keys, fresh 96-bit nonce, associated data</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section id="realtime" className="doc-section panel">
              <h2>API &amp; WebSocket events</h2>
              <p>
                REST endpoints create and join rooms and start runs. The authenticated WebSocket at <code>/ws?token=…</code>{" "}
                carries the simulation handshake and encrypted chat routing.
              </p>
              <div className="doc-code-grid">
                <div>
                  <h3>REST endpoints</h3>
                  <pre><code>{`POST /api/rooms
GET  /api/rooms/:roomId
POST /api/rooms/:roomId/join
POST /api/rooms/:roomId/runs
POST /api/rooms/:roomId/leave
GET  /api/rooms/:roomId/messages
GET  /api/health`}</code></pre>
                </div>
                <div>
                  <h3>Server → client events</h3>
                  <pre><code>{`welcome, room.state, run.started
sim.channel, sim.eveTrace, sim.sifted
sim.qber, sim.reconcile
key.confirmed, run.finished
chat.message, chat.ack, chat.locked
error, pong`}</code></pre>
                </div>
              </div>
              <h3>Client → server events</h3>
              <pre><code>{`sim.photons, sim.alice-bases, sim.bob-bases
sim.sample, sim.parity, key.confirm
chat.message, chat.ack, ping`}</code></pre>
              <p className="small muted">
                <code>sim.sifted</code> includes both public basis arrays after both sides commit, so each browser can
                reconstruct the complete photon table without exchanging peer raw bits.
              </p>
            </section>

            <section id="photon-trace" className="doc-section panel">
              <h2>Full photon trace</h2>
              <p>
                Every generated photon is retained in the browser&apos;s trace for the run. The laboratory photon stream table
                renders the complete record with:
              </p>
              <ul className="doc-list">
                <li>Search by photon ID and filters for matching bases, discarded bits, Eve interceptions and QBER samples.</li>
                <li>Sortable columns, selectable page sizes (25 / 50 / 100 / 250), and click-to-inspect photon detail.</li>
                <li>CSV export of the entire experiment trace.</li>
              </ul>
              <p className="small muted">
                Each browser displays only its own raw bit (Alice&apos;s prepared bit or Bob&apos;s measurement). The peer&apos;s raw
                bit column is marked as device-local and is never sent over the relay.
              </p>
            </section>

            <section id="key-material" className="doc-section panel">
              <h2>Key material visibility</h2>
              <p>
                After successful key confirmation, the Key Material panel reveals the local participant&apos;s complete
                256-bit key in binary or hexadecimal, with a SHA-256 fingerprint, Show/Hide control, copy button, and
                reconciliation summary. The peer key is compared via the confirmed fingerprint; the raw peer key never
                leaves the peer&apos;s browser.
              </p>
              <p className="small muted">
                Revealing keys in the UI is for educational inspection only. Keys live in browser memory and are cleared on
                reload, new run or leaving the room.
              </p>
            </section>

            <section id="trust" className="doc-section panel">
              <h2>Privacy &amp; trust boundary</h2>
              <div className="doc-grid">
                <div>
                  <h3>Stays in each browser</h3>
                  <p>
                    Alice&apos;s raw prepared bits, Bob&apos;s measurement outcomes, sifted secret bits, parity inputs, kept
                    bits, the final key, directional chat keys, and message plaintext.
                  </p>
                </div>
                <div>
                  <h3>Relayed / stored metadata</h3>
                  <p>
                    Room ID, hashed passwords and tokens, display names, presence, run config and public protocol data:
                    both bases, sampled bits, block parities, counts, confirmation fingerprint/tag, simulated
                    polarizations, Eve trace metadata, chat ciphertext + IV and routing metadata.
                  </p>
                </div>
              </div>
              <div className="doc-callout warn">
                <ShieldIcon size={16} />
                <span>
                  A malicious relay could observe the simulated photons or alter the public transcript. The demo protects
                  message payloads from the relay but does not claim production-grade QKD or malicious-server security.
                </span>
              </div>
            </section>

            <section id="limitations" className="doc-section panel">
              <h2>Limitations</h2>
              <ul className="doc-list">
                <li>The quantum channel is a classical simulation, not optical hardware.</li>
                <li>Reconciliation is a simplified one-pass block parity sacrifice, not full Cascade.</li>
                <li>Privacy amplification uses HKDF as an educational compression step, not a formal leftover-hash proof.</li>
                <li>Keys are memory-only; reloading the page clears them and requires a new run.</li>
                <li>The peer&apos;s raw key is not displayed in the local browser by design.</li>
                <li>Room state uses an in-memory store unless PostgreSQL is configured; optional PostgreSQL path is not verified locally.</li>
              </ul>
            </section>
          </article>
        </div>

        <section className="how-cta panel">
          <div>
            <span className="eyebrow">
              <BookOpenIcon size={13} /> Next step
            </span>
            <h2>Open the laboratory and run a trace.</h2>
          </div>
          <div className="cta-row">
            <Link to="/lab" className="btn primary">
              Open BB84 Lab <ArrowRightIcon size={15} />
            </Link>
            <Link to="/how-it-works" className="btn secondary">
              How It Works
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
