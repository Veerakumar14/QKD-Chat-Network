import { useState } from "react";
import { Link } from "react-router-dom";
import { QBER_THRESHOLD, encodePolarization, type Basis, type Bit } from "@qkd/bb84-engine";
import { PRESET_INFO } from "@qkd/protocol";
import { formatPercent, polarizationLabel, stateLabel } from "../lib/trace";
import Footer from "../components/Footer";
import PublicNav from "../components/PublicNav";
import {
  ActivityIcon,
  ArrowRightIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  LockIcon,
  MessageIcon,
  ShieldIcon,
  SparklesIcon,
  ZapIcon,
} from "../components/Icons";

interface Stage {
  id: string;
  num: string;
  title: string;
  short: string;
  body: string;
  input: string;
  output: string;
  visual: "prepare" | "transmit" | "measure" | "sift" | "qber" | "reconcile" | "amplify" | "confirm" | "chat";
}

const STAGES: Stage[] = [
  {
    id: "prepare",
    num: "01",
    title: "Photon Preparation",
    short: "Encode a random bit into a photon polarization.",
    body: "Alice generates two random bits per photon: the secret bit and the basis. The rectilinear basis (+) encodes 0 as 0° and 1 as 90°. The diagonal basis (×) encodes 0 as 45° and 1 as 135°. Only the polarization leaves her device.",
    input: "Random bit + random basis",
    output: "One of four photon polarizations: 0°, 45°, 90°, 135°",
    visual: "prepare",
  },
  {
    id: "transmit",
    num: "02",
    title: "Photon Transmission",
    short: "Photons cross the simulated quantum channel.",
    body: "The encoded photons travel from Alice to Bob through the simulated channel. If Eve is enabled she may intercept a photon, measure it in a random basis and resend a new photon. Channel noise may also flip a photon's polarization.",
    input: "Prepared photon sequence",
    output: "Received photon sequence (possibly intercepted or noisy)",
    visual: "transmit",
  },
  {
    id: "measure",
    num: "03",
    title: "Basis Measurement",
    short: "Bob guesses a basis and measures each photon.",
    body: "Bob does not know Alice's basis, so he randomly chooses + or × for every photon. If his basis matches Alice's, he recovers her bit correctly in an ideal channel. If it differs, his result is random and carries no reliable information.",
    input: "Received photon + Bob's random basis",
    output: "Measured bit per photon (reliable only when bases match)",
    visual: "measure",
  },
  {
    id: "sift",
    num: "04",
    title: "Sifting",
    short: "Keep only the positions where both used the same basis.",
    body: "Alice and Bob publicly compare their basis choices — not their bits. Positions with matching bases survive; all other positions are discarded. In this simulator about half the photons survive sifting, and a random 10% sample is set aside for QBER estimation.",
    input: "Alice's bases + Bob's bases",
    output: "Sifted positions + public 10% sample positions",
    visual: "sift",
  },
  {
    id: "qber",
    num: "05",
    title: "QBER Calculation",
    short: "Compare the sample to estimate the error rate.",
    body: "Only the sampled sifted bits are revealed to compare Alice's and Bob's values. The Quantum Bit Error Rate is mismatches ÷ sample size. If QBER reaches the 11% threshold, the run aborts and every key candidate is discarded. QBER measures disturbance; it does not by itself prove Eve was present.",
    input: "Revealed 10% sample from both sides",
    output: "QBER estimate + ACCEPT / ABORT decision",
    visual: "qber",
  },
  {
    id: "reconcile",
    num: "06",
    title: "Error Reconciliation",
    short: "Compare block parities and sacrifice mismatching blocks.",
    body: "The remaining sifted bits are split into 8-bit blocks. Alice and Bob publish one parity bit per block. Blocks with equal parity are kept; blocks with differing parity are discarded entirely. The usable secret bits are the kept bits minus the disclosed parity bits, and at least 320 usable bits are required.",
    input: "Remaining sifted bits after removing the sample",
    output: "Kept block list + usable secret bits",
    visual: "reconcile",
  },
  {
    id: "amplify",
    num: "07",
    title: "Privacy Amplification",
    short: "Compress kept material into a uniform 256-bit key.",
    body: "Each browser applies HKDF-SHA-256 with a run-bound salt to the kept bits, producing an exact 256-bit (32-byte) key. This is an educational simplification of privacy amplification: it compresses and domain-separates the material, not a formal leftover-hash proof.",
    input: "Kept bits from matching-parity blocks",
    output: "256-bit final key in each browser's memory",
    visual: "amplify",
  },
  {
    id: "confirm",
    num: "08",
    title: "Key Confirmation",
    short: "Both browsers prove they derived the same key.",
    body: "Each side computes a fingerprint (first 8 bytes of SHA-256 of the key) and an HMAC-SHA-256 tag over the canonical public transcript. The relay compares the two tags and fingerprints — raw keys never leave the browser. Only if both match does the room become chat-active.",
    input: "Local final key + public transcript",
    output: "Confirmed match (chat unlocks) or failure (keys discarded)",
    visual: "confirm",
  },
  {
    id: "chat",
    num: "09",
    title: "Encrypted Communication",
    short: "Exchange messages with AES-256-GCM and fresh nonces.",
    body: "Two independent directional AES-256-GCM keys are derived from the final key. Every message uses a fresh 96-bit nonce and associated data binding the room, run, sender, message ID and sequence number. The relay stores and forwards ciphertext only — never message plaintext.",
    input: "Plaintext typed in the unlocked chat",
    output: "Authenticated ciphertext relayed to the other participant",
    visual: "chat",
  },
];

const SCENARIO_ORDER = ["NO_EVE", "EVE_FULL", "EVE_PARTIAL", "NOISY"] as const;
const SCENARIO_ICONS = {
  NO_EVE: EyeOffIcon,
  EVE_FULL: EyeIcon,
  EVE_PARTIAL: ZapIcon,
  NOISY: ActivityIcon,
};

export default function HowItWorksPage() {
  const [activeId, setActiveId] = useState(STAGES[0].id);
  const stage = STAGES.find((s) => s.id === activeId) ?? STAGES[0];
  const stageIndex = STAGES.findIndex((s) => s.id === stage.id);

  return (
    <div className="public-page">
      <PublicNav />
      <main className="content-page">
        <header className="page-heading">
          <span className="eyebrow">Education · BB84 protocol</span>
          <h1>How It Works</h1>
          <p>
            A step-by-step tour of the BB84 key distribution protocol used by this simulator — from a single polarized
            photon to an authenticated AES-256-GCM message.
          </p>
        </header>

        <div className="how-layout">
          <ol className="how-timeline" aria-label="BB84 protocol stages">
            {STAGES.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={`how-step ${s.id === activeId ? "active" : ""} ${i < stageIndex ? "visited" : ""}`}
                  onClick={() => setActiveId(s.id)}
                  aria-current={s.id === activeId ? "step" : undefined}
                >
                  <span className="how-num">{s.num}</span>
                  <span className="how-step-copy">
                    <strong>{s.title}</strong>
                    <small>{s.short}</small>
                  </span>
                  <ArrowRightIcon size={14} />
                </button>
              </li>
            ))}
          </ol>

          <section className="panel stage-detail" aria-live="polite">
            <div className="stage-detail-head">
              <div>
                <span className="eyebrow">Stage {stage.num} of 09</span>
                <h2>{stage.title}</h2>
              </div>
              <div className="stage-detail-nav">
                <button
                  type="button"
                  className="btn ghost small icon-only"
                  aria-label="Previous stage"
                  disabled={stageIndex === 0}
                  onClick={() => setActiveId(STAGES[Math.max(0, stageIndex - 1)].id)}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="btn ghost small icon-only"
                  aria-label="Next stage"
                  disabled={stageIndex === STAGES.length - 1}
                  onClick={() => setActiveId(STAGES[Math.min(STAGES.length - 1, stageIndex + 1)].id)}
                >
                  →
                </button>
              </div>
            </div>

            <StageVisual visual={stage.visual} />

            <p className="stage-detail-body">{stage.body}</p>
            <div className="io-grid">
              <div className="io-card">
                <span>Input</span>
                <strong>{stage.input}</strong>
              </div>
              <div className="io-card output">
                <span>Output</span>
                <strong>{stage.output}</strong>
              </div>
            </div>
          </section>
        </div>

        <section className="section-block">
          <div className="section-heading">
            <span className="eyebrow">Four experiment scenarios</span>
            <h2>What changes when Eve or noise is present?</h2>
          </div>
          <div className="scenario-grid">
            {SCENARIO_ORDER.map((key) => {
              const info = PRESET_INFO[key];
              const Icon = SCENARIO_ICONS[key];
              return (
                <article className={`panel scenario-card scenario-${key.toLowerCase()}`} key={key}>
                  <span className="scenario-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <h3>{info.label}</h3>
                  <p>{info.description}</p>
                  <div className="scenario-meta">
                    <span>Eve interception {Math.round(info.eveFraction * 100)}%</span>
                    <span>Noise {Math.round(info.noiseRate * 100)}%</span>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="guardrail-banner">
            <ShieldIcon size={16} />
            <p>
              <strong>Interpretation guardrail:</strong> high QBER means the channel is too disturbed under the model. It
              is evidence of disturbance, not proof that Eve was present — noise and device imperfections can raise QBER
              too.
            </p>
          </div>
        </section>

        <section className="how-cta panel">
          <div>
            <span className="eyebrow">Ready to experiment?</span>
            <h2>Run BB84 with a partner in a private room.</h2>
            <p className="muted small">Create a room as Alice, have Bob join with the Room ID and password, then inspect every photon.</p>
          </div>
          <div className="cta-row">
            <Link to="/create" className="btn primary">
              Create a Room <ArrowRightIcon size={15} />
            </Link>
            <Link to="/lab" className="btn secondary">
              Open BB84 Lab
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

/* ------------------------------- visual demos ------------------------------ */

function StageVisual({ visual }: { visual: Stage["visual"] }) {
  if (visual === "prepare") return <PrepareDemo />;
  if (visual === "measure") return <MeasureDemo />;
  if (visual === "qber") return <QberDemo />;
  if (visual === "confirm") return <ConfirmDemo />;
  return <StaticVisual visual={visual} />;
}

function PolarDial({ angle }: { angle: number }) {
  return (
    <div className="polar-dial" aria-label={`Polarization ${angle} degrees`}>
      <span className="dial-ring" />
      <span className="dial-axis horizontal" />
      <span className="dial-axis vertical" />
      <span className="dial-axis diagonal-a" />
      <span className="dial-axis diagonal-b" />
      <span className="dial-vector" style={{ transform: `rotate(${angle}deg)` }} />
    </div>
  );
}

function PrepareDemo() {
  const [bit, setBit] = useState<Bit>(1);
  const [basis, setBasis] = useState<Basis>(0);
  const angle = encodePolarization(bit, basis);

  return (
    <div className="demo-box">
      <div className="demo-controls">
        <div className="demo-group">
          <span className="demo-label">Alice&apos;s secret bit</span>
          <div className="segmented">
            {([0, 1] as Bit[]).map((b) => (
              <button key={b} type="button" className={bit === b ? "seg active" : "seg"} onClick={() => setBit(b)}>
                {b}
              </button>
            ))}
          </div>
        </div>
        <div className="demo-group">
          <span className="demo-label">Alice&apos;s basis</span>
          <div className="segmented">
            <button type="button" className={basis === 0 ? "seg active" : "seg"} onClick={() => setBasis(0)}>
              + Rectilinear
            </button>
            <button type="button" className={basis === 1 ? "seg active" : "seg"} onClick={() => setBasis(1)}>
              × Diagonal
            </button>
          </div>
        </div>
      </div>
      <div className="prepare-output">
        <PolarDial angle={angle} />
        <div className="prepare-readout">
          <div>
            <span>Quantum state</span>
            <strong className="ket">{stateLabel(bit, basis)}</strong>
          </div>
          <div>
            <span>Encoded polarization</span>
            <strong>{polarizationLabel(angle)}</strong>
          </div>
          <code>
            encode({bit}, {basis === 0 ? "+" : "×"}) → {angle}°
          </code>
        </div>
      </div>
    </div>
  );
}

function MeasureDemo() {
  const [bobBasis, setBobBasis] = useState<Basis>(0);
  const [eveOn, setEveOn] = useState(false);
  // Illustrative pair determined by the toggles on the right: Alice sent bit 1 in + basis.
  const matched = bobBasis === 0;
  const bobResult = matched ? "1 (reliable)" : "random — no information";

  return (
    <div className="demo-box">
      <div className="measure-row">
        <div className="measure-node">
          <span className="mini-avatar alice">A</span>
          <strong>Photon from Alice</strong>
          <small>bit 1 · + basis · 90°</small>
        </div>
        <div className="measure-arrow" aria-hidden="true">
          {eveOn && <span className="eve-chip">Eve intercepts</span>}
          <span className="arrow-line">→</span>
        </div>
        <div className="measure-node">
          <span className="mini-avatar bob">B</span>
          <strong>Bob measures</strong>
          <small>Bob does not know Alice&apos;s basis</small>
        </div>
      </div>
      <div className="demo-controls">
        <div className="demo-group">
          <span className="demo-label">Bob&apos;s measurement basis</span>
          <div className="segmented">
            <button type="button" className={bobBasis === 0 ? "seg active" : "seg"} onClick={() => setBobBasis(0)}>
              + Rectilinear
            </button>
            <button type="button" className={bobBasis === 1 ? "seg active" : "seg"} onClick={() => setBobBasis(1)}>
              × Diagonal
            </button>
          </div>
        </div>
        <div className="demo-group">
          <span className="demo-label">Eve during transmission</span>
          <div className="segmented">
            <button type="button" className={!eveOn ? "seg active" : "seg"} onClick={() => setEveOn(false)}>
              Off
            </button>
            <button type="button" className={eveOn ? "seg active" : "seg"} onClick={() => setEveOn(true)}>
              On
            </button>
          </div>
        </div>
      </div>
      <div className={`demo-result ${matched ? "ok" : "warn"}`}>
        <strong>
          {matched ? <CheckIcon size={14} /> : <ZapIcon size={14} />} Bases {matched ? "match" : "differ"} — Bob&apos;s result:{" "}
          {bobResult}
        </strong>
        <span>
          {eveOn
            ? "Eve's measurement can disturb the photon. On matching bases, some of those disturbances show up as QBER mismatches."
            : "When bases match, Bob recovers Alice's bit. When they differ, Bob's result is random."}
        </span>
      </div>
    </div>
  );
}

function QberDemo() {
  const [mismatches, setMismatches] = useState(2);
  const sampleSize = 40;
  const qber = mismatches / sampleSize;
  const abort = qber >= QBER_THRESHOLD;

  return (
    <div className="demo-box">
      <div className="qber-demo-head">
        <div>
          <span className="demo-label">Sample size</span>
          <strong>{sampleSize} sifted bits</strong>
        </div>
        <div>
          <span className="demo-label">Sample mismatches</span>
          <strong>{mismatches}</strong>
        </div>
        <div>
          <span className="demo-label">QBER</span>
          <strong className={abort ? "bad-text" : "good-text"}>{formatPercent(qber)}</strong>
        </div>
      </div>
      <label className="demo-slider">
        <span className="sr-only">Sample mismatches</span>
        <input
          type="range"
          min={0}
          max={10}
          step={1}
          value={mismatches}
          onChange={(e) => setMismatches(Number(e.target.value))}
        />
      </label>
      <div className="qber-scale" aria-hidden="true">
        <span className="qber-scale-fill" style={{ width: `${Math.min(100, (qber / 0.3) * 100)}%` }} />
        <span className="qber-scale-threshold" style={{ left: `${(QBER_THRESHOLD / 0.3) * 100}%` }}>
          <i />
          <small>11% abort</small>
        </span>
        <span className="qber-scale-eve" style={{ left: `${(0.25 / 0.3) * 100}%` }}>
          <i />
          <small>~25% full Eve</small>
        </span>
      </div>
      <div className={`demo-result ${abort ? "bad" : "ok"}`}>
        <strong>{abort ? "ABORT — discard key" : "ACCEPT — continue to reconciliation"}</strong>
        <span>
          {abort
            ? "QBER is at or above the 11% line. Under the configured model the channel is too disturbed."
            : "QBER is below the 11% line, so the remaining sifted bits can be reconciled — but this does not prove Eve was absent."}
        </span>
      </div>
    </div>
  );
}

function ConfirmDemo() {
  const [match, setMatch] = useState(true);
  const fingerprint = "73BA-878A-CD3E-ADD6";

  return (
    <div className="demo-box">
      <div className="confirm-chips">
        <div className={`confirm-chip ${match ? "ok" : "bad"}`}>
          <span className="mini-avatar alice">A</span>
          <div>
            <small>Alice&apos;s browser</small>
            <code>{fingerprint}</code>
          </div>
        </div>
        <span className="confirm-vs">{match ? "=" : "≠"}</span>
        <div className={`confirm-chip ${match ? "ok" : "bad"}`}>
          <span className="mini-avatar bob">B</span>
          <div>
            <small>Bob&apos;s browser</small>
            <code>{match ? fingerprint : "A19C-0F42-9DE1-7C08"}</code>
          </div>
        </div>
      </div>
      <div className="demo-controls">
        <div className="demo-group">
          <span className="demo-label">What do the confirmation tags say?</span>
          <div className="segmented">
            <button type="button" className={match ? "seg active" : "seg"} onClick={() => setMatch(true)}>
              Tags match
            </button>
            <button type="button" className={!match ? "seg active" : "seg"} onClick={() => setMatch(false)}>
              Tags differ
            </button>
          </div>
        </div>
      </div>
      <div className={`demo-result ${match ? "ok" : "bad"}`}>
        <strong>{match ? <CheckIcon size={14} /> : <LockIcon size={14} />} {match ? "Key confirmed — chat unlocked" : "Confirmation failed — chat stays locked"}</strong>
        <span>
          {match
            ? "Both sides derived the same key. The raw key is never sent; only the fingerprint and HMAC tag are compared."
            : "Residual errors or mismatched keys were caught. Temporary key material is discarded and a new run is required."}
        </span>
      </div>
    </div>
  );
}

function StaticVisual({ visual }: { visual: Stage["visual"] }) {
  if (visual === "transmit") {
    return (
      <div className="demo-box static-visual">
        <div className="static-channel">
          <span className="mini-avatar alice">A</span>
          <div className="static-wire">
            <span className="static-photon p1">0°</span>
            <span className="static-photon p2">45°</span>
            <span className="static-photon p3">135°</span>
          </div>
          <span className="mini-avatar bob">B</span>
        </div>
        <div className="visual-legend">
          <span><i className="legend-dot cyan" /> Photon polarization</span>
          <span><i className="legend-dot red" /> Optional Eve intercept-resend</span>
          <span><i className="legend-dot amber" /> Optional channel noise</span>
        </div>
      </div>
    );
  }
  if (visual === "sift") {
    const basesA = [0, 0, 1, 0, 1, 1, 0, 1, 0, 1];
    const basesB = [0, 1, 1, 0, 0, 1, 0, 1, 1, 1];
    return (
      <div className="demo-box static-visual">
        <div className="sift-strip" aria-label="Illustrative basis comparison">
          {basesA.map((a, i) => {
            const b = basesB[i];
            const same = a === b;
            return (
              <div key={i} className={`sift-cell ${same ? "match" : "mismatch"}`}>
                <small>#{i + 1}</small>
                <div>
                  <span className={`basis-chip basis-${a}`}>{a === 0 ? "+" : "×"}</span>
                  <span className={`basis-chip basis-${b}`}>{b === 0 ? "+" : "×"}</span>
                </div>
                <strong>{same ? "Keep" : "Drop"}</strong>
              </div>
            );
          })}
        </div>
        <p className="small muted">Illustrative basis pairs. Matching positions survive; mismatching positions are discarded.</p>
      </div>
    );
  }
  if (visual === "reconcile") {
    const kept = [true, false, true, true, false, true, true, true, false, true, true, true];
    return (
      <div className="demo-box static-visual">
        <div className="block-strip large">
          {kept.map((k, i) => (
            <span key={i} className={`blk ${k ? "blk-kept" : "blk-discarded"}`} title={`Block ${i}: ${k ? "parities match — kept" : "parity differs — discarded"}`} />
          ))}
        </div>
        <div className="visual-legend">
          <span><i className="legend-dot green" /> Matching parity — kept</span>
          <span><i className="legend-dot red" /> Differing parity — discarded</span>
          <span>8 bits per block · 1 parity bit disclosed per block</span>
        </div>
      </div>
    );
  }
  if (visual === "amplify") {
    return (
      <div className="demo-box static-visual">
        <div className="flow-row">
          <div className="flow-node"><SparklesIcon size={16} /><span>Kept bits</span></div>
          <span className="flow-arrow">→</span>
          <div className="flow-node accent"><KeyIcon size={16} /><span>HKDF-SHA-256</span></div>
          <span className="flow-arrow">→</span>
          <div className="flow-node good"><LockIcon size={16} /><span>256-bit key</span></div>
        </div>
        <p className="small muted">Run-bound salt + info label, output exactly 32 bytes. The key stays in browser memory.</p>
      </div>
    );
  }
  // chat
  return (
    <div className="demo-box static-visual">
      <div className="flow-row">
        <div className="flow-node"><MessageIcon size={16} /><span>Plaintext</span></div>
        <span className="flow-arrow">→</span>
        <div className="flow-node accent"><LockIcon size={16} /><span>AES-256-GCM + fresh nonce</span></div>
        <span className="flow-arrow">→</span>
        <div className="flow-node"><ShieldIcon size={16} /><span>Relay: ciphertext only</span></div>
      </div>
      <p className="small muted">Associated data binds room ID, run ID, sender, message ID and sequence number. Any tampering fails authentication.</p>
    </div>
  );
}
