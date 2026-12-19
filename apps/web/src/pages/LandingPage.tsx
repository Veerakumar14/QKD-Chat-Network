import { Link } from "react-router-dom";
import { DEFAULT_PHOTON_COUNT, FINAL_KEY_BITS, QBER_THRESHOLD } from "@qkd/bb84-engine";
import { PRESET_INFO } from "@qkd/protocol";
import Footer from "../components/Footer";
import HeroBB84 from "../components/HeroBB84";
import {
  ArrowRightIcon,
  EyeIcon,
  FlaskIcon,
  KeyIcon,
  LockIcon,
  MessageIcon,
  ShieldIcon,
  UsersIcon,
} from "../components/Icons";
import PublicNav from "../components/PublicNav";

const FEATURES = [
  {
    Icon: FlaskIcon,
    title: "BB84 Simulation",
    body: "Watch real photons travel from Alice to Bob, then sift bases and sample QBER.",
  },
  {
    Icon: EyeIcon,
    title: "Eavesdropping Detection",
    body: "Switch Eve on at 100% or 35% interception and see disturbance rise in the numbers.",
  },
  {
    Icon: KeyIcon,
    title: "Shared Key Generation",
    body: "Parity reconciliation, privacy amplification and HMAC confirmation derive a 256-bit key.",
  },
  {
    Icon: MessageIcon,
    title: "AES-256-GCM Encrypted Chat",
    body: "Once both sides confirm the same key, exchange authenticated messages through the relay.",
  },
];

export default function LandingPage() {
  const presetCount = Object.keys(PRESET_INFO).length;

  return (
    <div className="public-page">
      <PublicNav />

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <span className="eyebrow-pill">
              <span className="live-dot" aria-hidden="true" />
              Educational BB84 quantum key distribution lab
            </span>
            <h1>
              Secure Communication,
              <br />
              <span className="gradient-text">Inspired by Quantum Physics.</span>
            </h1>
            <p className="landing-subtitle">
              Explore BB84 quantum key distribution, observe photon transmission, detect eavesdropping, and exchange
              encrypted messages.
            </p>
            <div className="landing-cta">
              <Link to="/create" className="btn primary large">
                Create a Room <ArrowRightIcon size={16} />
              </Link>
              <Link to="/join" className="btn secondary large">
                <UsersIcon size={16} /> Join a Room
              </Link>
            </div>
            <Link to="/lab" className="text-link">
              <FlaskIcon size={15} /> Explore BB84 Lab <ArrowRightIcon size={13} />
            </Link>
            <p className="landing-disclaimer">
              <LockIcon size={13} />
              Educational simulator. Keys are derived and kept in each browser&apos;s memory — not production QKD security.
            </p>
          </div>

          <HeroBB84 />
        </section>

        <section className="feature-strip" aria-label="Core capabilities">
          {FEATURES.map(({ Icon, title, body }) => (
            <article className="feature-item" key={title}>
              <span className="feature-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <h2>{title}</h2>
              <p>{body}</p>
            </article>
          ))}
        </section>

        <section className="landing-stats" aria-label="Simulation parameters">
          <div className="stats-heading">
            <span className="eyebrow">Experiment parameters</span>
            <h2>Built around a real BB84 policy</h2>
          </div>
          <div className="stats-grid">
            <div className="stat-item">
              <strong>{DEFAULT_PHOTON_COUNT.toLocaleString()}</strong>
              <span>default photons per run</span>
            </div>
            <div className="stat-item">
              <strong>{Math.round(QBER_THRESHOLD * 100)}%</strong>
              <span>QBER abort threshold</span>
            </div>
            <div className="stat-item">
              <strong>{FINAL_KEY_BITS}</strong>
              <span>bit confirmed AES key</span>
            </div>
            <div className="stat-item">
              <strong>{presetCount}</strong>
              <span>experiment scenarios</span>
            </div>
          </div>
          <div className="stats-foot">
            <span>
              <ShieldIcon size={14} /> 10% sifted sample · 8-bit parity blocks · HKDF-SHA-256 privacy amplification
            </span>
            <Link to="/how-it-works" className="text-link">
              See how the protocol works <ArrowRightIcon size={13} />
            </Link>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
