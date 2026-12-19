import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PRESET_INFO } from "@qkd/protocol";
import { apiRequest, saveSession, type Role } from "../lib/session";

function Brand() {
  return (
    <Link to="/" className="brand" aria-label="QKD Chat Network home">
      <span className="brand-mark" aria-hidden="true">
        ⌬
      </span>
      <span>
        QKD <strong>Chat Network</strong>
      </span>
    </Link>
  );
}

export function LandingPage() {
  return (
    <div className="page">
      <header className="topbar">
        <Brand />
        <nav className="nav" aria-label="Primary">
          <Link to="/create" className="btn primary">
            Create room
          </Link>
          <Link to="/join" className="btn ghost">
            Join room
          </Link>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="badge">Educational BB84 simulation · two-party rooms</span>
            <h1>
              Watch a key travel from <span className="accent">photons</span> to encrypted chat.
            </h1>
            <p className="lede">
              QKD Chat Network is a hands-on quantum key distribution lab. Alice creates a private room, Bob joins with its
              ID and password, both watch a BB84 run, test an eavesdropper, inspect QBER, confirm a shared 256-bit key and
              then exchange AES-256-GCM messages.
            </p>
            <div className="cta-row">
              <Link to="/create" className="btn primary large">
                Create secure room
              </Link>
              <Link to="/join" className="btn ghost large">
                Join with Room ID
              </Link>
            </div>
            <div className="notice warn" role="note">
              <strong>Educational demo — not production QKD security.</strong> The quantum channel is simulated over the
              internet. Keys are derived and held in each browser; the relay stores and forwards ciphertext only, but a
              malicious server could observe simulated photons or alter the protocol transcript. Do not use for real secrets.
            </div>
          </div>

          <div className="hero-panel" aria-label="How the key flow works">
            <div className="hero-panel-head">
              <span className="live-chip">
                <i aria-hidden="true" /> Simulated trace
              </span>
              <code>BB84 · 1400 photons</code>
            </div>
            <div className="hero-lane" aria-hidden="true">
              <div className="hero-node alice">
                <span>A</span>
                <strong>Alice</strong>
                <small>prepare</small>
              </div>
              <div className="hero-beam">
                <span className="hero-photon p1">0°</span>
                <span className="hero-photon p2">45°</span>
                <span className="hero-photon p3">135°</span>
              </div>
              <div className="hero-node bob">
                <span>B</span>
                <strong>Bob</strong>
                <small>measure</small>
              </div>
            </div>
            <div className="hero-kpis">
              <div className="hero-kpi">
                <span>Ideal QBER</span>
                <strong>~0%</strong>
              </div>
              <div className="hero-kpi good">
                <span>Confirmed key</span>
                <strong>256 bits</strong>
              </div>
              <div className="hero-kpi amber">
                <span>Full Eve QBER</span>
                <strong>~25%</strong>
              </div>
            </div>
            <div className="meter-row">
              <span>QBER decision line</span>
              <strong>11% abort</strong>
            </div>
            <div className="meter" aria-hidden="true">
              <span className="meter-fill" style={{ width: "74%" }} />
              <span className="meter-threshold" style={{ left: "31.4%" }} title="11% threshold" />
              <span className="meter-eve" style={{ left: "71.4%" }} title="Full intercept-resend expectation ~25%" />
            </div>
            <div className="meter-labels">
              <span>0% clean</span>
              <span>11% abort</span>
              <span>~25% full Eve</span>
            </div>
            <ul className="mini-list">
              <li>Eve OFF: QBER stays near 0% in the ideal channel.</li>
              <li>Eve ON: intercept-resend should push sifted QBER toward ~25%.</li>
              <li>Noise can raise QBER without Eve — disturbance is not proof.</li>
              <li>Accepted runs derive a key of exactly 256 bits (32 bytes).</li>
            </ul>
          </div>
        </section>

        <section className="pipeline-strip" aria-label="BB84 pipeline from photon to chat">
          {[
            "Prepare qubits",
            "Quantum channel",
            "Sift bases",
            "Sample QBER",
            "Reconcile parity",
            "Confirm & chat",
          ].map((label, index) => (
            <div className="pipeline-step" key={label}>
              <i aria-hidden="true">{index + 1}</i>
              <span>{label}</span>
            </div>
          ))}
        </section>

        <section className="section">
          <h2>The room, stage by stage</h2>
          <div className="steps-grid">
            {[
              ["01", "Create & join", "Alice creates a room; Bob joins with Room ID + password. Exactly two participants, enforced server-side."],
              ["02", "Prepare & transmit", "Alice's browser prepares random bits, bases and photon polarizations. Only polarizations cross the simulated channel."],
              ["03", "Eve lab", "Enable Eve to intercept and resend photons, or inject channel noise. Compare QBER across runs."],
              ["04", "Sift & sample", "Bases are reconciled publicly; only matching positions survive. A random 10% sample is revealed to estimate QBER."],
              ["05", "Reconcile & verify", "Blocks with differing parity are sacrificed. Both browsers derive a 256-bit key and exchange HMAC confirmation tags."],
              ["06", "Encrypted chat", "Only after both confirmations does chat unlock. Messages use AES-256-GCM with per-message nonces and bound metadata."],
            ].map(([num, title, body]) => (
              <article className="card step-card" key={num}>
                <span className="step-num">{num}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section">
          <h2>What runs in your browser</h2>
          <div className="features-grid">
            <article className="card">
              <h3>Real authenticated encryption</h3>
              <p>
                Messages use AES-256-GCM through the Web Crypto API. Each message gets a fresh 96-bit nonce and associated
                data binding room, run, sender, message ID and sequence. The relay only sees ciphertext.
              </p>
            </article>
            <article className="card">
              <h3>Keys stay client-side</h3>
              <p>
                Raw bits, sifted bits, parity blocks, the final key and directional chat keys live in browser memory only.
                Bases become public at sifting so both tabs can render the same trace. The server stores public protocol
                metadata and ciphertext — never plaintext or keys.
              </p>
            </article>
            <article className="card">
              <h3>An inspectable BB84 engine</h3>
              <p>
                Photon encoding, Eve intercept-resend, measurement, sifting, QBER sampling, block reconciliation and privacy
                amplification are one shared TypeScript package, ready for a future hardware-adapter provider.
              </p>
            </article>
          </div>
        </section>

        <section className="section presets">
          <h2>Experiment presets</h2>
          <div className="presets-grid">
            {Object.values(PRESET_INFO).map((preset) => (
              <article className="card" key={preset.label}>
                <h3>{preset.label}</h3>
                <p>{preset.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>QKD Chat Network · educational BB84 simulation</span>
        <span>No production-grade QKD security is claimed.</span>
      </footer>
    </div>
  );
}

function AuthShell({ children, title, subtitle }: { children: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="page">
      <header className="topbar">
        <Brand />
        <nav className="nav">
          <Link to="/" className="btn ghost">
            Home
          </Link>
        </nav>
      </header>
      <main className="center-page">
        <section className="card narrow auth-card">
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
          {children}
        </section>
      </main>
    </div>
  );
}

function saveAndReturn<T extends { roomId: string; participantId: string; role: Role; token: string; expiresAt: string }>(
  data: T,
  displayName: string,
): void {
  saveSession({
    token: data.token,
    roomId: data.roomId,
    participantId: data.participantId,
    role: data.role,
    displayName,
    expiresAt: data.expiresAt,
  });
}

export function CreateRoomPage() {
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const data = await apiRequest<{ roomId: string; participantId: string; role: Role; token: string; expiresAt: string }>(
        "/api/rooms",
        { method: "POST", body: { displayName: displayName.trim(), password } },
      );
      saveAndReturn(data, displayName.trim());
      navigate(`/room/${data.roomId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Create a room" subtitle="You will be Alice, the room creator. Share the Room ID and password with Bob.">
      <form onSubmit={onSubmit} className="form">
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Alice" minLength={2} maxLength={24} required autoComplete="nickname" />
        </label>
        <label>
          Room password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" minLength={6} maxLength={128} required autoComplete="new-password" />
        </label>
        {error && <div className="notice error" role="alert">{error}</div>}
        <button className="btn primary" disabled={busy} type="submit">
          {busy ? "Creating room…" : "Create room"}
        </button>
        <p className="small muted">The password is stored as a salted scrypt hash and checked when Bob joins.</p>
      </form>
    </AuthShell>
  );
}

export function JoinRoomPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [roomId, setRoomId] = useState((params.get("room") ?? "").toUpperCase());
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const cleanId = roomId.trim().toUpperCase();
      const data = await apiRequest<{ roomId: string; participantId: string; role: Role; token: string; expiresAt: string }>(
        `/api/rooms/${encodeURIComponent(cleanId)}/join`,
        { method: "POST", body: { displayName: displayName.trim(), password } },
      );
      saveAndReturn(data, displayName.trim());
      navigate(`/room/${data.roomId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Join a room" subtitle="Enter the Room ID and password from Alice. Rooms hold exactly two participants.">
      <form onSubmit={onSubmit} className="form">
        <label>
          Room ID
          <input value={roomId} onChange={(e) => setRoomId(e.target.value.toUpperCase())} placeholder="QKD-1A2B3C4D" required pattern="QKD-[0-9A-Fa-f]{8}" autoCapitalize="characters" spellCheck={false} />
        </label>
        <label>
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Bob" minLength={2} maxLength={24} required autoComplete="nickname" />
        </label>
        <label>
          Room password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password from Alice" minLength={6} maxLength={128} required autoComplete="off" />
        </label>
        {error && <div className="notice error" role="alert">{error}</div>}
        <button className="btn primary" disabled={busy} type="submit">
          {busy ? "Joining…" : "Join room"}
        </button>
      </form>
    </AuthShell>
  );
}
