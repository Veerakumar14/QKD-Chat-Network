import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { apiRequest, saveSession, type Role } from "../lib/session";
import Footer from "../components/Footer";
import PublicNav from "../components/PublicNav";
import {
  AlertIcon,
  ArrowRightIcon,
  CheckIcon,
  KeyIcon,
  LockIcon,
  UsersIcon,
} from "../components/Icons";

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

function AuthLayout({
  eyebrow,
  title,
  subtitle,
  children,
  asideTitle,
  asideBody,
  steps,
  Icon,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: ReactNode;
  asideTitle: string;
  asideBody: string;
  steps: string[];
  Icon: typeof KeyIcon;
}) {
  return (
    <div className="public-page">
      <PublicNav />
      <main className="auth-main">
        <div className="auth-grid">
          <section className="panel auth-card">
            <span className="eyebrow">{eyebrow}</span>
            <h1>{title}</h1>
            <p className="muted">{subtitle}</p>
            {children}
          </section>
          <aside className="auth-aside">
            <span className="auth-aside-icon" aria-hidden="true">
              <Icon size={22} />
            </span>
            <h2>{asideTitle}</h2>
            <p>{asideBody}</p>
            <ol className="auth-steps">
              {steps.map((step, i) => (
                <li key={step}>
                  <span>{i + 1}</span>
                  <p>{step}</p>
                </li>
              ))}
            </ol>
            <div className="auth-aside-note">
              <LockIcon size={14} /> Exactly two participants per room. Server-side validation enforces the capacity and
              password check.
            </div>
          </aside>
        </div>

        <div className="auth-links-row">
          <Link to="/how-it-works" className="text-link">
            Learn how BB84 works <ArrowRightIcon size={13} />
          </Link>
          <Link to="/docs" className="text-link">
            Read documentation <ArrowRightIcon size={13} />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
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
      navigate("/lab");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Create a room"
      title="Open a private quantum room"
      subtitle="You become Alice, the room creator. A Room ID is generated and displayed in the laboratory so Bob can join."
      asideTitle="Start a two-party BB84 session"
      asideBody="Your browser prepares the photons. Bob's browser measures them, and both sides reconcile keys locally."
      Icon={KeyIcon}
      steps={[
        "Enter a display name and a room password (at least 6 characters).",
        "Share the generated Room ID and password with Bob.",
        "Bob joins from his own browser or device with the Room ID.",
        "Run BB84 together, inspect the trace and chat once confirmed.",
      ]}
    >
      <form onSubmit={onSubmit} className="form auth-form">
        <label>
          <span>Display name</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Alice"
            minLength={2}
            maxLength={24}
            required
            autoComplete="nickname"
          />
          <small>2–24 characters, shown to your partner.</small>
        </label>
        <label>
          <span>Room password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            minLength={6}
            maxLength={128}
            required
            autoComplete="new-password"
          />
          <small>Stored as a salted scrypt hash and checked when Bob joins.</small>
        </label>
        {error && (
          <div className="notice error" role="alert">
            <AlertIcon size={15} /> {error}
          </div>
        )}
        <button className="btn primary large auth-submit" disabled={busy} type="submit">
          {busy ? "Creating room…" : "Create Room"} <ArrowRightIcon size={15} />
        </button>
        <p className="auth-switch">
          Already have a Room ID? <Link to="/join">Join a room</Link>
        </p>
      </form>
    </AuthLayout>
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
  const invitedRoom = params.get("room")?.toUpperCase() || roomId;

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
      navigate("/lab");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Join a room"
      title="Join Bob's seat"
      subtitle="Enter the Room ID and password from Alice. You become Bob, the invited participant."
      asideTitle="One partner, one key"
      asideBody="As Bob, your browser receives the simulated photons from the channel and measures them in independently chosen bases."
      Icon={UsersIcon}
      steps={[
        "Paste the Room ID shared by Alice (format QKD-XXXXXXXX).",
        "Enter the same room password Alice used.",
        "Get connected to the room — exactly two seats are allowed.",
        "Wait for both browsers to show Online, then start the BB84 run.",
      ]}
    >
      <form onSubmit={onSubmit} className="form auth-form">
        {invitedRoom && (
          <div className="invite-banner">
            <CheckIcon size={14} /> Invitation detected for room <code>{invitedRoom}</code>
          </div>
        )}
        <label>
          <span>Room ID</span>
          <input
            value={roomId}
            onChange={(e) => setRoomId(e.target.value.toUpperCase())}
            placeholder="QKD-1A2B3C4D"
            required
            pattern="QKD-[0-9A-Fa-f]{8}"
            autoCapitalize="characters"
            spellCheck={false}
            autoComplete="off"
          />
          <small>Format: QKD- followed by 8 hexadecimal characters.</small>
        </label>
        <label>
          <span>Display name</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Bob"
            minLength={2}
            maxLength={24}
            required
            autoComplete="nickname"
          />
        </label>
        <label>
          <span>Room password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password from Alice"
            minLength={6}
            maxLength={128}
            required
            autoComplete="off"
          />
        </label>
        {error && (
          <div className="notice error" role="alert">
            <AlertIcon size={15} /> {error}
          </div>
        )}
        <button className="btn primary large auth-submit" disabled={busy} type="submit">
          {busy ? "Joining…" : "Join Room"} <ArrowRightIcon size={15} />
        </button>
        <p className="auth-switch">
          Need to host instead? <Link to="/create">Create a room</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
