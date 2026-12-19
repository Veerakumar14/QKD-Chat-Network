import { useEffect, useState } from "react";
import { groupKey, groupKeyBits, keyToBinary, keyToHex, type KeyMaterial } from "../lib/key";
import type { UiRun } from "../lib/trace";
import {
  AlertIcon,
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  LockIcon,
  ShieldIcon,
  SparklesIcon,
} from "./Icons";

interface Props {
  material: KeyMaterial | null;
  run: UiRun | null;
  playbackFinished: boolean;
}

type KeyFormat = "hex" | "binary";

function GroupedKey({ keyBytes, format }: { keyBytes: Uint8Array; format: KeyFormat }) {
  if (format === "hex") {
    const hex = keyToHex(keyBytes);
    const groups: string[] = [];
    for (let i = 0; i < hex.length; i += 8) groups.push(hex.slice(i, i + 8));
    return (
      <code className="key-value">
        {groups.map((g, i) => (
          <span key={i}>{g}</span>
        ))}
      </code>
    );
  }
  const bits = keyToBinary(keyBytes);
  const groups = groupKeyBits(bits, 8);
  return (
    <code className="key-value binary">
      {groups.map((g, i) => (
        <span key={i}>{g}</span>
      ))}
    </code>
  );
}

export default function KeyMaterialPanel({ material, run, playbackFinished }: Props) {
  const [format, setFormat] = useState<KeyFormat>("hex");
  const [revealed, setRevealed] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const ready = Boolean(
    material &&
      run &&
      run.phase === "CONFIRMED" &&
      playbackFinished &&
      material.runId === run.runId,
  );

  useEffect(() => {
    if (!material) return;
    setRevealed(true);
    setCopied(false);
    setCopyError(null);
  }, [material?.runId]);

  const copyKey = async () => {
    if (!material) return;
    setCopyError(null);
    const raw = format === "hex" ? keyToHex(material.key) : keyToBinary(material.key);
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopyError("Clipboard access was blocked by the browser.");
    }
  };

  if (!ready || !material || !run) {
    return (
      <section className="panel key-panel key-locked" aria-label="Key material">
        <div className="panel-heading-row">
          <div>
            <span className="eyebrow">Reconciliation &amp; key material</span>
            <h2>Key Material</h2>
          </div>
          <span className="lock-pill locked">
            <LockIcon size={13} /> Locked
          </span>
        </div>
        <div className="key-locked-body">
          <span className="key-locked-icon" aria-hidden="true">
            <KeyIcon size={24} />
          </span>
          <div>
            <h3>Key material is revealed only after successful confirmation.</h3>
            <p className="small muted">
              Run BB84, pass the 11% QBER check, reconcile blocks, and let both browsers confirm the same key with HMAC
              tags. Until then no final key exists or is displayed. Failed runs keep chat locked and no key is shown.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const rec = run.reconcile;
  const isAliceLocal = material.role === "ALICE";
  const localLabel = isAliceLocal ? "Alice's Final Key" : "Bob's Final Key";
  const peerLabel = isAliceLocal ? "Bob's Final Key" : "Alice's Final Key";
  const confirmationCount = material.confirmedBy?.length ?? 0;

  return (
    <section className="panel key-panel key-ready" aria-label="Confirmed key material">
      <div className="panel-heading-row">
        <div>
          <span className="eyebrow">Reconciliation &amp; key material</span>
          <h2>Confirmed Key Material</h2>
          <p className="small muted">
            Run #{material.runNumber} · 256-bit educational key derived locally after HMAC confirmation
          </p>
        </div>
        <span className="lock-pill unlocked">
          <CheckIcon size={13} /> Confirmed
        </span>
      </div>

      <div className="key-warning" role="note">
        <AlertIcon size={15} />
        <span>
          <strong>Educational inspection only.</strong> The complete key is displayed from this browser&apos;s memory after
          confirmation. Never use this demo for real secrets and never share the key. Keys clear on reload, new run or
          leaving the room.
        </span>
      </div>

      <div className="key-meta-grid">
        <div className="key-meta-card">
          <span>Key length</span>
          <strong>256 bits</strong>
          <small>32 bytes</small>
        </div>
        <div className="key-meta-card wide">
          <span>SHA-256 key fingerprint (first 8 bytes)</span>
          <code>{material.fingerprint}</code>
          <small>Both browsers confirmed the same fingerprint and HMAC transcript tag</small>
        </div>
        <div className="key-meta-card">
          <span>Key comparison</span>
          <strong className="good-text">
            <CheckIcon size={14} /> Match confirmed
          </strong>
          <small>
            {confirmationCount ? `${confirmationCount}/2 clients confirmed` : "Alice and Bob derived identical keys"}
          </small>
        </div>
      </div>

      <div className="key-toolbar">
        <div className="segmented" role="group" aria-label="Key format">
          <span className="segmented-label">Format</span>
          <button
            type="button"
            className={format === "hex" ? "seg active" : "seg"}
            aria-pressed={format === "hex"}
            onClick={() => setFormat("hex")}
          >
            Hexadecimal
          </button>
          <button
            type="button"
            className={format === "binary" ? "seg active" : "seg"}
            aria-pressed={format === "binary"}
            onClick={() => setFormat("binary")}
          >
            Binary
          </button>
        </div>
        <div className="key-actions">
          <button type="button" className="btn ghost small" onClick={() => setRevealed((v) => !v)}>
            {revealed ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
            {revealed ? "Hide key" : "Show key"}
          </button>
          <button type="button" className="btn secondary small" onClick={copyKey}>
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            {copied ? "Copied" : format === "hex" ? "Copy hex key" : "Copy binary key"}
          </button>
        </div>
      </div>
      {copyError && (
        <div className="notice error" role="alert">
          {copyError}
        </div>
      )}

      <div className="key-compare-grid">
        <article className="key-card local">
          <div className="key-card-head">
            <div>
              <span className="eyebrow">A · {localLabel}</span>
              <h3>
                Alice <span className="key-eq">=</span> Bob?
              </h3>
            </div>
            <span className="key-origin local">This browser</span>
          </div>
          <div className={`key-display ${revealed ? "" : "masked"}`}>
            {revealed ? (
              <GroupedKey keyBytes={material.key} format={format} />
            ) : (
              <div className="key-masked" aria-label="Key hidden">
                {Array.from({ length: 8 }, (_, i) => (
                  <span key={i}>••••••••</span>
                ))}
              </div>
            )}
          </div>
          <p className="small muted">
            {format === "hex" ? "64 hexadecimal characters · 8 bytes per group" : "256 binary bits · 32 bits per group"}.
            Derived in this browser from kept bits via HKDF-SHA-256.
          </p>
        </article>

        <article className="key-card peer">
          <div className="key-card-head">
            <div>
              <span className="eyebrow">B · {peerLabel}</span>
              <h3>Confirmed equal</h3>
            </div>
            <span className="key-origin peer">
              <ShieldIcon size={12} /> Peer confirmed
            </span>
          </div>
          <div className={`key-display peer ${revealed ? "" : "masked"}`}>
            {revealed ? (
              <GroupedKey keyBytes={material.key} format={format} />
            ) : (
              <div className="key-masked" aria-label="Key hidden">
                {Array.from({ length: 8 }, (_, i) => (
                  <span key={i}>••••••••</span>
                ))}
              </div>
            )}
          </div>
          <p className="small muted">
            <ShieldIcon size={12} /> The peer&apos;s raw key never crosses the relay. HMAC confirmation over the transcript
            proves both browsers hold this same 256-bit value; it is shown here as the confirmed shared key, not received
            from the peer.
          </p>
        </article>
      </div>

      <div className="key-reconcile">
        <div className="key-reconcile-head">
          <span className="eyebrow">G · Key reconciliation &amp; privacy amplification</span>
          {rec && (
            <span className={`verdict ${rec.sufficient ? "verdict-ok" : "verdict-bad"}`}>
              {rec.sufficient ? "Sufficient usable bits" : "Insufficient bits"}
            </span>
          )}
        </div>
        {rec ? (
          <>
            <div className="key-stat-grid">
              <div>
                <strong>{rec.keptBlocks.length}</strong>
                <span>parity blocks kept</span>
              </div>
              <div>
                <strong>{rec.discardedBlocks.length}</strong>
                <span>blocks discarded</span>
              </div>
              <div>
                <strong>{rec.disclosedParityBits}</strong>
                <span>parity bits disclosed</span>
              </div>
              <div>
                <strong>{rec.keptBitsCount}</strong>
                <span>kept bits</span>
              </div>
              <div>
                <strong>{rec.usableSecretBits}</strong>
                <span>usable secret bits</span>
              </div>
              <div>
                <strong className="good-text">256 bits</strong>
                <span>final key (HKDF-SHA-256)</span>
              </div>
            </div>
            <div className="rec-meter-row">
              <span>
                <SparklesIcon size={13} /> Privacy amplification: kept bits → HKDF-SHA-256 → 32-byte key
              </span>
              <span className="small muted">
                {rec.usableSecretBits} / {rec.minUsableSecretBits} minimum usable bits
              </span>
            </div>
            <div className="rec-meter">
              <span
                className={`rec-meter-fill ${rec.sufficient ? "ok" : "bad"}`}
                style={{ width: `${Math.min(100, (rec.usableSecretBits / Math.max(1, rec.minUsableSecretBits)) * 100)}%` }}
              />
            </div>
          </>
        ) : (
          <p className="small muted">Reconciliation summary is not available for this run.</p>
        )}
      </div>
    </section>
  );
}
