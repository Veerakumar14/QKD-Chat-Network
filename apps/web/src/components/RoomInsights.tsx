import type { RunSummary } from "@qkd/protocol";
import type { PlaybackStep } from "../hooks/useTracePlayback";
import { formatPercent, presetShort, type UiRun } from "../lib/trace";
import { CheckIcon, KeyIcon, ShieldIcon, SparklesIcon } from "./Icons";

/* ------------------------------- key status ------------------------------- */

interface KeyStatusProps {
  run: UiRun | null;
  step: PlaybackStep | null;
  chatUnlocked: boolean;
}

type StepState = "pending" | "active" | "done" | "failed";

function KeyStep({
  state,
  label,
  value,
  detail,
}: {
  state: StepState;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <li className={`key-step ks-${state}`}>
      <span className="ks-dot" aria-hidden="true">
        {state === "done" ? <CheckIcon size={12} /> : state === "failed" ? "!" : state === "active" ? "•" : ""}
      </span>
      <div className="ks-copy">
        <div className="ks-top">
          <strong>{label}</strong>
          <span className="ks-value">{value}</span>
        </div>
        <span className="ks-detail">{detail}</span>
      </div>
    </li>
  );
}

export function KeyStatusCard({ run, step, chatUnlocked }: KeyStatusProps) {
  const failed = run?.phase === "ABORTED" || run?.phase === "INSUFFICIENT" || run?.phase === "CONFIRM_FAILED";
  const reachedQber = Boolean(run && step && ["QBER", "RECONCILE", "CONFIRM", "DONE"].includes(step));
  const reachedReconcile = Boolean(run && step && ["RECONCILE", "CONFIRM", "DONE"].includes(step));
  const reachedConfirm = Boolean(run && step && ["CONFIRM", "DONE"].includes(step));
  const done = Boolean(run && step === "DONE");

  const qberState: StepState = !run
    ? "pending"
    : reachedQber && run.qber
      ? run.qber.decision === "ABORT" && done
        ? "failed"
        : "done"
      : reachedReconcile
        ? "active"
        : "pending";
  const qberValue = reachedQber && run?.qber ? formatPercent(run.qber.qber) : "pending";

  const recState: StepState = !run
    ? "pending"
    : reachedReconcile && run?.reconcile
      ? !run.reconcile.sufficient && done
        ? "failed"
        : "done"
      : reachedConfirm
        ? "active"
        : "pending";
  const recValue = reachedReconcile && run?.reconcile ? `${run.reconcile.usableSecretBits} usable bits` : "pending";

  const confirmState: StepState = !run
    ? "pending"
    : step === "CONFIRM"
      ? "active"
      : done
        ? run.phase === "CONFIRMED"
          ? "done"
          : failed && run.phase === "CONFIRM_FAILED"
            ? "failed"
            : "pending"
        : "pending";
  const confirmValue =
    step === "CONFIRM" ? "confirming…" : done && run?.phase === "CONFIRMED" ? "both clients ✓" : failed ? "not confirmed" : "pending";

  const chatState: StepState = chatUnlocked ? "done" : step === "CONFIRM" || (done && run?.phase === "CONFIRMED") ? "active" : "pending";
  const confirmed = done && run?.phase === "CONFIRMED" && Boolean(run.fingerprint);

  return (
    <section className="card key-card" aria-label="Key status">
      <div className="panel-head">
        <div>
          <span className="eyebrow">At a glance</span>
          <h2>Key status</h2>
        </div>
        <span className="card-icon">
          <KeyIcon size={18} />
        </span>
      </div>

      <ol className="key-steps-list">
        <KeyStep
          state={qberState}
          label="QBER checked"
          value={qberValue}
          detail={
            qberState === "failed"
              ? "Above the 11% abort line"
              : qberState === "done"
                ? "Below the 11% abort line"
                : "10% sample comparison"
          }
        />
        <KeyStep
          state={recState}
          label="Reconciliation"
          value={recValue}
          detail={
            recState === "failed"
              ? `Need at least ${run?.reconcile?.minUsableSecretBits ?? 320} usable bits`
              : recState === "done"
                ? `${run?.reconcile?.keptBlocks.length ?? 0} blocks kept · ${run?.reconcile?.discardedBlocks.length ?? 0} discarded`
                : "Parity blocks + confidentiality check"
          }
        />
        <KeyStep
          state={confirmState}
          label="Key confirmation"
          value={confirmValue}
          detail={confirmState === "failed" ? "Fingerprints or HMAC tags differed" : "Both browsers compare HMAC tags"}
        />
        <KeyStep
          state={chatState}
          label="Chat unlocked"
          value={chatUnlocked ? "AES-256-GCM active" : "locked"}
          detail={chatUnlocked ? "Fresh nonce for every message" : "Unlocks after key confirmation"}
        />
      </ol>

      <div className={`key-meter-box ${confirmed ? "ready" : ""}`}>
        <div className="km-head">
          <span>Final key</span>
          <strong>{confirmed ? "256 bits" : "— bits"}</strong>
        </div>
        <div className="key-bars" aria-hidden="true">
          {Array.from({ length: 32 }, (_, i) => (
            <span key={i} className={confirmed ? "on" : ""} style={{ transitionDelay: `${i * 14}ms` }} />
          ))}
        </div>
        <span className="small muted">
          {confirmed ? "32 bytes · derived locally via HKDF · never shown raw" : "Derived in each browser only after accepted QBER & reconciliation"}
        </span>
      </div>

      {confirmed && run?.fingerprint && (
        <div className="fingerprint-box">
          <span className="small muted">Key fingerprint · SHA-256 of final key, first 8 bytes</span>
          <code>{run.fingerprint}</code>
        </div>
      )}

      <p className="small muted key-foot">
        Both browsers must show the same fingerprint after confirmation. A mismatch keeps chat locked.
      </p>
    </section>
  );
}

/* ----------------------------- QBER comparison ---------------------------- */

export function QberComparisonCard({ runs }: { runs: RunSummary[] }) {
  return (
    <section className="card compare-card" aria-label="QBER across runs">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Experiment log</span>
          <h2>QBER across runs</h2>
        </div>
        <span className="card-icon">
          <SparklesIcon size={18} />
        </span>
      </div>
      <p className="small muted">Eve OFF sits near 0%. Full intercept-resend Eve trends toward ~25%. Noise can lift QBER without Eve.</p>
      {runs.length === 0 ? (
        <div className="compare-empty">
          <div className="compare-empty-bars" aria-hidden="true">
            <span style={{ width: "6%" }} />
            <span style={{ width: "34%" }} />
            <span style={{ width: "72%" }} />
          </div>
          <p className="small muted">Completed runs will be plotted here for comparison.</p>
        </div>
      ) : (
        <div className="compare-list">
          {runs.map((run) => {
            const qber = run.qber ?? 0;
            const width = Math.min(100, (qber / 0.35) * 100);
            const accepted = run.decision === "ACCEPTED";
            return (
              <div className="compare-row" key={run.id}>
                <div className="compare-top">
                  <span className="compare-label">
                    <i className={`run-dot ${accepted ? "ok" : "bad"}`} />#{run.runNumber} · {presetShort(run.preset)}
                  </span>
                  <span className={accepted ? "compare-badge ok" : "compare-badge bad"}>
                    {formatPercent(qber)} · {run.decision.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="qber-bar" aria-hidden="true">
                  <span className={`qber-fill ${accepted ? "ok" : "bad"}`} style={{ width: `${Math.max(2, width)}%` }} />
                  <span className="qber-threshold" title="11% policy threshold" />
                  <span className="qber-eve-mark" title="~25% expected for full intercept-resend Eve" />
                </div>
              </div>
            );
          })}
          <div className="compare-axis">
            <span>0%</span>
            <span>11% threshold</span>
            <span>~25% full Eve</span>
          </div>
        </div>
      )}
    </section>
  );
}

/* ----------------------------- trust boundary ----------------------------- */

export function TrustCard() {
  return (
    <section className="card trust-card" aria-label="Trust boundary">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Honest limits</span>
          <h2>Trust boundary</h2>
        </div>
        <span className="card-icon">
          <ShieldIcon size={18} />
        </span>
      </div>
      <ul className="trust-list">
        <li>
          Raw bits, sifted bits, parity blocks, the final key and message plaintext stay in each browser&apos;s memory.
          Bases are exchanged with the relay for public sifting and echoed back after both sides commit so both tabs can
          render the same photon table.
        </li>
        <li>
          The relay coordinates the room and stores public protocol metadata and ciphertext only — no keys or message
          plaintext.
        </li>
        <li>
          Every message uses AES-256-GCM with a fresh 96-bit nonce and associated data bound to room, run, sender, message
          ID and sequence.
        </li>
        <li>
          This is an educational BB84 simulation, not production QKD security. A malicious relay could observe simulated
          photons or alter the public transcript.
        </li>
      </ul>
    </section>
  );
}
