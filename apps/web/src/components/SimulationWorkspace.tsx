import { useMemo } from "react";
import { PRESET_INFO, type RunSummary } from "@qkd/protocol";
import type { PlaybackStep, TracePlayback } from "../hooks/useTracePlayback";
import {
  basisGlyph,
  formatPercent,
  polarizationLabel,
  presetShort,
  stateLabel,
  visibleTraceRows,
  type TraceRow,
  type UiRun,
} from "../lib/trace";
import BlochSphere from "./BlochSphere";
import {
  AlertIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  PauseIcon,
  PlayIcon,
  ReplayIcon,
  ShieldIcon,
  SkipIcon,
  SparklesIcon,
  ZapIcon,
} from "./Icons";

interface SimulationWorkspaceProps {
  run: UiRun | null;
  playback: TracePlayback;
  role: "ALICE" | "BOB";
  roomStatus: string;
  latestRun: RunSummary | null;
}

const STAGES = [
  { label: "Prepare", detail: "Bits, bases & polarizations" },
  { label: "Transmit", detail: "Photons cross the channel" },
  { label: "Sift", detail: "Matching bases survive" },
  { label: "QBER check", detail: "Sample vs 11% line" },
  { label: "Reconcile & confirm", detail: "Parity blocks + HMAC tags" },
  { label: "Unlock chat", detail: "AES-256-GCM active" },
];

const QBER_SCALE_MAX = 0.35;

function presetInfo(preset: string) {
  return PRESET_INFO[preset as keyof typeof PRESET_INFO];
}

/** Which stage index (0-5) stays highlighted red when a run ends in failure. */
function failureStage(run: UiRun, step: PlaybackStep): number {
  if (!run.qber) return step === "PHOTONS" ? 1 : 2;
  if (run.qber.decision === "ABORT") return 3;
  if (!run.reconcile) return 2;
  if (!run.reconcile.sufficient) return 4;
  return 4; // confirmation failure
}

function displayPhase(run: UiRun, step: PlaybackStep, paused: boolean): { label: string; tone: string } {
  if (paused && step !== "DONE") return { label: "Paused", tone: "muted" };
  switch (step) {
    case "PHOTONS":
      return { label: "Transmitting", tone: "active" };
    case "SIFT":
      return { label: "Sifting & sampling", tone: "active" };
    case "QBER":
      return { label: "Checking QBER", tone: "active" };
    case "RECONCILE":
      return { label: "Reconciling", tone: "active" };
    case "CONFIRM":
      return { label: "Confirming key", tone: "warn" };
    case "DONE":
      if (run.phase === "CONFIRMED") return { label: "Confirmed", tone: "success" };
      if (run.phase === "CONFIRM_FAILED") return { label: "Confirm failed", tone: "danger" };
      if (run.phase === "INSUFFICIENT") return { label: "Insufficient", tone: "danger" };
      return { label: "Aborted", tone: "danger" };
  }
}

export default function SimulationWorkspace({ run, playback, role, roomStatus, latestRun }: SimulationWorkspaceProps) {
  if (!run) {
    return (
      <section className="card workspace" aria-label="Simulation workspace">
        <div className="section-head">
          <div>
            <span className="eyebrow">Simulation workspace</span>
            <h2>Photon-by-photon BB84 lab</h2>
            <p className="muted small">
              Start a run and watch photons stream from Alice to Bob, then sift, check QBER, reconcile and confirm the
              256-bit key.
            </p>
          </div>
        </div>
        <div className="workspace-empty">
          <div className="empty-orbit" aria-hidden="true">
            <span className="orbit-core">⌬</span>
            <span className="orbit-ring r1" />
            <span className="orbit-ring r2" />
            <span className="orbit-dot d1" />
            <span className="orbit-dot d2" />
          </div>
          <div>
            <h3>{roomStatus === "WAITING" ? "Waiting for Bob to join" : "Ready when you are"}</h3>
            <p className="muted small">
              {roomStatus === "WAITING"
                ? "Share the Room ID and password with Bob. As soon as he joins, both browsers can start a synchronized BB84 run."
                : "Pick a preset and photon count above, then start the run. Both participants see the same streamed trace while raw bits and keys stay in each browser."}
            </p>
            <ul className="empty-steps">
              <li>
                <span>1</span> Photons stream with live counters, Bloch sphere &amp; photon table
              </li>
              <li>
                <span>2</span> Sifting keeps matching bases; a 10% sample estimates QBER
              </li>
              <li>
                <span>3</span> Parity reconciliation + HMAC confirmation unlock encrypted chat
              </li>
            </ul>
            {latestRun && (
              <p className="small muted latest-line">
                Previous run #{latestRun.runNumber} · {presetShort(latestRun.preset)} ·{" "}
                {latestRun.qber !== null ? `QBER ${formatPercent(latestRun.qber)}` : "no sample"} ·{" "}
                <span className={latestRun.decision === "ACCEPTED" ? "good-text" : "bad-text"}>{latestRun.decision}</span>
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="card workspace" aria-label="Simulation workspace">
      <WorkspaceHeader run={run} playback={playback} />
      <StageStepper run={run} playback={playback} />
      <div className="trace-progress" aria-hidden="true">
        <span style={{ width: `${Math.max(4, (playback.stepIndex / 5) * 100)}%` }} />
      </div>
      <KpiRow run={run} playback={playback} />
      <div className="stage-grid">
        <StatePanel run={run} playback={playback} role={role} />
        <StreamPanel run={run} playback={playback} role={role} />
      </div>
      <div className="analysis-grid">
        <QberGauge run={run} step={playback.step} />
        <ReconcilePanel run={run} step={playback.step} />
      </div>
      <EvePanel run={run} />
      <ResultBanner run={run} playback={playback} />
    </section>
  );
}

/* --------------------------------- header --------------------------------- */

function WorkspaceHeader({ run, playback }: { run: UiRun; playback: TracePlayback }) {
  const info = presetInfo(run.preset);
  const phase = displayPhase(run, playback.step, playback.paused);
  const speeds: { key: PlaybackSpeedKey; label: string }[] = [
    { key: "SLOW", label: "Slow" },
    { key: "MEDIUM", label: "Medium" },
    { key: "FAST", label: "Fast" },
  ];

  return (
    <div className="workspace-head">
      <div className="workspace-title">
        <span className="eyebrow">Simulation workspace</span>
        <div className="workspace-title-row">
          <h2>
            Run #{run.runNumber} <span className="title-sep">·</span> <span className="title-accent">{presetShort(run.preset)}</span>
          </h2>
          <span className={`phase-pill tone-${phase.tone}`}>{phase.label}</span>
        </div>
        <p className="small muted">
          {info?.label ?? run.preset} · {run.config.photonCount} photons · paced replay of this run&apos;s recorded trace
        </p>
      </div>

      <div className="workspace-controls">
        <div className="segmented" role="group" aria-label="Simulation speed">
          <span className="segmented-label">Speed</span>
          {speeds.map((s) => (
            <button
              key={s.key}
              type="button"
              className={playback.speed === s.key ? "seg active" : "seg"}
              aria-pressed={playback.speed === s.key}
              onClick={() => playback.setSpeed(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="playback-buttons">
          {!playback.finished && (
            <>
              <button
                type="button"
                className="btn ghost small icon-btn"
                onClick={playback.togglePause}
                aria-label={playback.paused ? "Resume trace playback" : "Pause trace playback"}
              >
                {playback.paused ? <PlayIcon size={13} /> : <PauseIcon size={13} />}
                {playback.paused ? "Resume" : "Pause"}
              </button>
              <button type="button" className="btn ghost small icon-btn" onClick={playback.skipToEnd}>
                <SkipIcon size={13} />
                Skip to result
              </button>
            </>
          )}
          {playback.finished && (
            <button
              type="button"
              className="btn ghost small icon-btn"
              onClick={playback.replay}
              disabled={!playback.canReplay}
            >
              <ReplayIcon size={13} />
              Replay trace
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type PlaybackSpeedKey = "SLOW" | "MEDIUM" | "FAST";

/* --------------------------------- stepper -------------------------------- */

function StageStepper({ run, playback }: { run: UiRun; playback: TracePlayback }) {
  let currentIdx = 1;
  let failedIdx: number | null = null;
  switch (playback.step) {
    case "PHOTONS":
      currentIdx = 1;
      break;
    case "SIFT":
      currentIdx = 2;
      break;
    case "QBER":
      currentIdx = 3;
      break;
    case "RECONCILE":
      currentIdx = 4;
      break;
    case "CONFIRM":
      currentIdx = 4;
      break;
    case "DONE":
      if (run.phase === "CONFIRMED") {
        currentIdx = 6;
      } else {
        currentIdx = -1;
        failedIdx = failureStage(run, playback.step);
      }
      break;
  }

  return (
    <ol className="stepper" aria-label="BB84 protocol stages">
      {STAGES.map((stage, idx) => {
        const state =
          failedIdx === idx ? "failed" : currentIdx > idx ? "done" : currentIdx === idx ? "active" : "pending";
        return (
          <li key={stage.label} className={`step step-${state}`} aria-current={state === "active" ? "step" : undefined}>
            <span className="step-dot" aria-hidden="true">
              {state === "done" ? <CheckIcon size={13} /> : state === "failed" ? "!" : idx + 1}
            </span>
            <span className="step-copy">
              <strong>{stage.label}</strong>
              <small>{stage.detail}</small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------------------------- KPIs ---------------------------------- */

function KpiRow({ run, playback }: { run: UiRun; playback: TracePlayback }) {
  const rows = run.trace ?? [];
  const revealed = Math.min(playback.revealed, rows.length || run.config.photonCount);
  const total = rows.length || run.config.photonCount;

  const matchedSoFar = useMemo(() => {
    if (rows.length === 0) return 0;
    if (revealed >= rows.length) return run.matchedCount ?? rows.reduce((n, r) => n + (r.sameBasis ? 1 : 0), 0);
    let count = 0;
    for (let i = 0; i < revealed; i++) if (rows[i].sameBasis) count++;
    return count;
  }, [rows, revealed, run.matchedCount]);

  const qberVisible = ["QBER", "RECONCILE", "CONFIRM", "DONE"].includes(playback.step) && Boolean(run.qber);
  const confirmed = playback.step === "DONE" && run.phase === "CONFIRMED";
  const keyValue = confirmed ? "256" : playback.step === "CONFIRM" ? "…" : "0";
  const qber = run.qber;
  const qberTone = qber ? (qber.decision === "ABORT" ? "danger" : "success") : "neutral";
  const siftedPct = revealed > 0 ? matchedSoFar / revealed : 0;

  return (
    <div className="kpi-row">
      <div className="kpi kpi-cyan">
        <span className="kpi-label">Photons sent</span>
        <strong className="kpi-value">{revealed}</strong>
        <span className="kpi-sub">of {total} prepared by Alice</span>
      </div>
      <div className="kpi kpi-blue">
        <span className="kpi-label">Same basis cases</span>
        <strong className="kpi-value">{matchedSoFar}</strong>
        <span className="kpi-sub">{revealed > 0 ? `${(siftedPct * 100).toFixed(1)}% of revealed photons` : "awaiting photons"}</span>
      </div>
      <div className={`kpi ${qberTone === "danger" ? "kpi-danger" : qberTone === "success" ? "kpi-success" : "kpi-violet"}`}>
        <span className="kpi-label">QBER</span>
        <strong className="kpi-value">{qberVisible && qber ? formatPercent(qber.qber) : "—"}</strong>
        <span className="kpi-sub">
          {qberVisible && qber
            ? `${qber.mismatches}/${qber.sampleSize} sample mismatches`
            : "10% sample, revealed after sifting"}
        </span>
      </div>
      <div className={`kpi ${confirmed ? "kpi-success kpi-pop" : "kpi-amber"}`} key={confirmed ? "confirmed" : "pending"}>
        <span className="kpi-label">Final key bits</span>
        <strong className="kpi-value">{keyValue}</strong>
        <span className="kpi-sub">
          {confirmed ? "32 bytes · AES-256-GCM ready" : "derived locally only after confirmation"}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------- state panel ------------------------------ */

function StatePanel({ run, playback, role }: { run: UiRun; playback: TracePlayback; role: "ALICE" | "BOB" }) {
  const rows = run.trace ?? [];
  const revealed = Math.min(playback.revealed, rows.length);
  const currentIndex = revealed > 0 ? revealed - 1 : -1;
  const row = currentIndex >= 0 ? rows[currentIndex] : null;
  const laneLive = playback.step === "PHOTONS" && !playback.paused && Boolean(row);
  const eveOn = run.config.eveEnabled;
  const paused = playback.paused;

  const bit = row ? row.ownBit : 0;
  const basis = row ? row.ownBasis : 0;

  return (
    <div className="state-panel">
      <div className="panel-head">
        <div>
          <h3>Quantum state</h3>
          <p className="small muted">Bloch sphere of the current photon in your local device view.</p>
        </div>
        <span className={`eve-pill ${eveOn ? "on" : "off"}`}>
          {eveOn ? <EyeIcon size={13} /> : <EyeOffIcon size={13} />}
          {eveOn ? `Eve ON · ${formatPercent(run.config.eveFraction, 0)} intercept` : "Eve OFF"}
        </span>
      </div>

      <div className="state-body">
        <div className="bloch-wrap">
          <BlochSphere bit={bit} basis={basis} active={Boolean(row)} />
        </div>
        <div className="state-info">
          <div className="state-grid">
            <div className="state-cell">
              <span>Photon</span>
              <strong>{row ? `#${row.index + 1}` : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>State</span>
              <strong className="state-ket">{row ? stateLabel(row.ownBit, row.ownBasis) : "|0⟩"}</strong>
            </div>
            <div className="state-cell">
              <span>Your basis</span>
              <strong>
                <span className={`basis-chip basis-${row ? row.ownBasis : 0}`}>{basisGlyph(row ? row.ownBasis : 0)}</span>
              </strong>
            </div>
            <div className="state-cell">
              <span>Your bit</span>
              <strong>{row ? row.ownBit : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>Polarization</span>
              <strong>{row ? polarizationLabel(row.ownPolarization) : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>Bases match?</span>
              <strong className={row ? (row.sameBasis ? "yes" : "no") : ""}>
                {row ? (row.sameBasis ? "YES" : "NO") : "—"}
              </strong>
            </div>
          </div>
          <div className="state-legend">
            <span>
              <i className="legend-dot cyan" /> + basis: |0⟩ = 0°, |1⟩ = 90°
            </span>
            <span>
              <i className="legend-dot violet" /> × basis: |+⟩ = 45°, |−⟩ = 135°
            </span>
          </div>
          {row && (
            <div className="state-tags">
              {row.sameBasis ? (
                <span className="tag tag-good">Sifted position</span>
              ) : (
                <span className="tag tag-muted">Bases differ → discarded</span>
              )}
              {row.sampled && playback.step !== "PHOTONS" && <span className="tag tag-amber">QBER sample</span>}
              {row.intercepted && (
                <span className="tag tag-danger">
                  <ZapIcon size={11} /> Eve intercepted
                </span>
              )}
              {row.noisy && <span className="tag tag-amber">Channel noise flip</span>}
            </div>
          )}
        </div>
      </div>

      <div className={`trace-lane ${laneLive ? "live" : ""} ${paused && playback.step === "PHOTONS" ? "paused" : ""} ${eveOn ? "has-eve" : ""}`} aria-hidden="true">
        <div className="lane-node alice">
          <span className="lane-avatar">A</span>
          <small>Alice · prepare</small>
        </div>
        <div className="lane-beam">
          <span className="lane-wire" />
          <span className="lane-packet pk1" />
          <span className="lane-packet pk2" />
          <span className="lane-packet pk3" />
        </div>
        {eveOn && (
          <>
            <div className={`lane-node eve ${playback.step === "PHOTONS" ? "tapped" : ""}`}>
              <span className="lane-avatar">E</span>
              <small>Eve · intercept &amp; resend</small>
            </div>
            <div className="lane-beam">
              <span className="lane-wire" />
              <span className="lane-packet pk1" />
              <span className="lane-packet pk2" />
              <span className="lane-packet pk3" />
            </div>
          </>
        )}
        <div className="lane-node bob">
          <span className="lane-avatar">B</span>
          <small>Bob · measure</small>
        </div>
      </div>
      <p className="lane-note small muted">
        {eveOn
          ? "Eve intercepts, measures in a random basis and resends — mismatches show up as QBER."
          : `${role === "ALICE" ? "Alice" : "Bob"}'s local view: only your own bit is shown; peer bits never leave their browser.`}
      </p>
    </div>
  );
}

/* ------------------------------ stream panel ------------------------------ */

function StreamPanel({ run, playback, role }: { run: UiRun; playback: TracePlayback; role: "ALICE" | "BOB" }) {
  const rows = run.trace ?? [];
  const revealed = Math.min(playback.revealed, rows.length);
  const visible = useMemo(() => visibleTraceRows(rows, revealed, 70), [rows, revealed]);
  const classified = playback.step !== "PHOTONS"; // sample markers appear after sifting
  const total = rows.length || run.config.photonCount;

  return (
    <div className="stream-panel">
      <div className="panel-head">
        <div>
          <h3>Photon stream</h3>
          <p className="small muted">
            {role === "ALICE" ? "Alice" : "Bob"}&apos;s device view · newest first · only your bit is shown
          </p>
        </div>
        <span className={`stream-counter ${playback.step === "PHOTONS" && !playback.paused ? "live" : ""}`}>
          {playback.step === "PHOTONS" && !playback.paused && <i className="pulse-dot" aria-hidden="true" />}
          {revealed} / {total}
        </span>
      </div>

      <div className="table-wrap stream-table" tabIndex={0} aria-label="Photon stream table">
        <table>
          <caption className="sr-only">Photon-by-photon sifting table from this browser's local view</caption>
          <thead>
            <tr>
              <th scope="col">Photon #</th>
              <th scope="col">Alice basis</th>
              <th scope="col">Bob basis</th>
              <th scope="col">Same?</th>
              <th scope="col">Your bit</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="table-empty">
                  {total === 0 ? "Waiting for sifted bases…" : "Waiting for first photon…"}
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <PhotonRow key={row.index} row={row} classified={classified} />
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="small muted table-foot">
        {revealed > visible.length
          ? `Showing newest ${visible.length} of ${revealed} photons · `
          : `${revealed} photon${revealed === 1 ? "" : "s"} shown · `}
        raw bits stay in this browser; samples are the only bits revealed.
      </p>
      <div className="table-legend">
        <span><i className="legend-dot green" /> kept secret</span>
        <span><i className="legend-dot amber" /> QBER sample</span>
        <span><i className="legend-dot muted" /> basis mismatch</span>
      </div>
    </div>
  );
}

function PhotonRow({ row, classified }: { row: TraceRow; classified: boolean }) {
  const sampled = row.sameBasis && row.sampled && classified;
  const cls = !row.sameBasis ? "tr-discard" : sampled ? "tr-sample" : "tr-keep";
  return (
    <tr className={`trace-row ${cls}`}>
      <td className="mono">
        {row.index + 1}
        {row.intercepted && (
          <span className="row-eve" title="Eve intercepted and resent this photon">
            <ZapIcon size={11} />
          </span>
        )}
        {row.noisy && (
          <span className="row-noise" title="Channel noise flipped this photon">
            ~
          </span>
        )}
      </td>
      <td>
        <span className={`basis-chip basis-${row.aliceBasis}`}>{basisGlyph(row.aliceBasis)}</span>
      </td>
      <td>
        <span className={`basis-chip basis-${row.bobBasis}`}>{basisGlyph(row.bobBasis)}</span>
      </td>
      <td className={row.sameBasis ? "yes" : "no"}>{row.sameBasis ? "YES" : "NO"}</td>
      <td className="mono bit-cell">{row.ownBit}</td>
      <td>
        {!row.sameBasis ? (
          <span className="row-result res-discard" title="Bases differed — discarded at sifting">
            Discard
          </span>
        ) : sampled ? (
          <span className="row-result res-sample">QBER sample</span>
        ) : (
          <span className="row-result res-kept">{classified ? "Kept · secret" : "Sifted"}</span>
        )}
      </td>
    </tr>
  );
}

/* ------------------------------- QBER gauge ------------------------------- */

function QberGauge({ run, step }: { run: UiRun; step: PlaybackStep }) {
  const visible = ["QBER", "RECONCILE", "CONFIRM", "DONE"].includes(step) && Boolean(run.qber);
  const qber = run.qber;
  const pct = qber ? Math.min(100, (qber.qber / QBER_SCALE_MAX) * 100) : 0;
  const thresholdPct = (run.config.threshold / QBER_SCALE_MAX) * 100;
  const accept = qber?.decision === "ACCEPT";

  return (
    <div className={`analysis-card qber-card ${qber && visible ? (accept ? "ok" : "bad") : ""}`}>
      <div className="analysis-head">
        <h3>QBER check</h3>
        {visible && qber ? (
          <span className={`verdict ${accept ? "verdict-ok" : "verdict-bad"}`}>
            {accept ? "ACCEPT — continue" : "ABORT — discard key"}
          </span>
        ) : (
          <span className="verdict verdict-pending">Pending</span>
        )}
      </div>
      {visible && qber ? (
        <>
          <div className="gauge-number-row">
            <strong className="gauge-number">{formatPercent(qber.qber)}</strong>
            <span className="gauge-caption">
              {qber.mismatches} mismatches in {qber.sampleSize} sample bits
              <br />
              threshold {formatPercent(qber.threshold, 0)}
            </span>
          </div>
          <div className="qber-gauge" role="img" aria-label={`QBER ${formatPercent(qber.qber)}, threshold ${formatPercent(qber.threshold, 0)}`}>
            <span className={`qber-gauge-fill ${accept ? "ok" : "bad"}`} style={{ width: `${Math.max(2, pct)}%` }} />
            <span className="qber-marker threshold" style={{ left: `${thresholdPct}%` }} title="11% policy threshold" />
            <span className="qber-marker eve" style={{ left: `${(0.25 / QBER_SCALE_MAX) * 100}%` }} title="Expected ~25% for full intercept-resend Eve" />
          </div>
          <div className="gauge-axis">
            <span>0%</span>
            <span>11% abort line</span>
            <span>~25% full Eve</span>
          </div>
          <p className="small muted">
            {accept
              ? "Below the abort threshold, so reconciliation continues. High QBER is evidence of disturbance, not proof that Eve was present."
              : "At or above the abort threshold under the configured model. The key is discarded and chat stays locked. Noise or device imperfections can produce the same effect."}
          </p>
        </>
      ) : (
        <div className="analysis-wait">
          <div className="skeleton-bar">
            <span className="skeleton-fill" />
          </div>
          <p className="small muted">
            {run.qber
              ? "Sample comparison recorded. QBER is revealed after the photon stream and sifting stages."
              : "Alice and Bob reveal only the 10% sampled sifted bits. Their mismatches estimate QBER."}
          </p>
        </div>
      )}
    </div>
  );
}

/* --------------------------- reconciliation panel -------------------------- */

function ReconcilePanel({ run, step }: { run: UiRun; step: PlaybackStep }) {
  const visible = ["RECONCILE", "CONFIRM", "DONE"].includes(step) && Boolean(run.reconcile);
  const rec = run.reconcile;
  const blockSize = run.config.blockSize;

  const blocks = useMemo(() => {
    if (!rec) return [];
    const kept = new Set(rec.keptBlocks);
    const total = rec.keptBlocks.length + rec.discardedBlocks.length;
    const out: { block: number; kept: boolean }[] = [];
    for (let b = 0; b < total; b++) out.push({ block: b, kept: kept.has(b) });
    return out;
  }, [rec]);

  return (
    <div className={`analysis-card rec-card ${rec && visible ? (rec.sufficient ? "ok" : "bad") : ""}`}>
      <div className="analysis-head">
        <h3>Reconciliation &amp; key material</h3>
        {visible && rec ? (
          <span className={`verdict ${rec.sufficient ? "verdict-ok" : "verdict-bad"}`}>
            {rec.sufficient ? "Enough usable bits" : "Insufficient bits"}
          </span>
        ) : (
          <span className="verdict verdict-pending">Pending</span>
        )}
      </div>
      {visible && rec ? (
        <>
          <div className="rec-stats">
            <div>
              <strong className="good-text">{rec.keptBlocks.length}</strong>
              <span>blocks kept</span>
            </div>
            <div>
              <strong className="bad-text">{rec.discardedBlocks.length}</strong>
              <span>blocks discarded</span>
            </div>
            <div>
              <strong>{rec.disclosedParityBits}</strong>
              <span>parity bits disclosed</span>
            </div>
          </div>
          <div className="block-strip" aria-label={`${rec.keptBlocks.length} kept and ${rec.discardedBlocks.length} discarded reconciliation blocks`}>
            {blocks.map((b) => (
              <span
                key={b.block}
                className={`blk ${b.kept ? "blk-kept" : "blk-discarded"}`}
                title={`Block #${b.block} (${blockSize} bits): ${b.kept ? "parities matched — kept" : "parities differed — discarded"}`}
              />
            ))}
          </div>
          <div className="rec-meter-row">
            <span>Usable secret bits</span>
            <strong>
              {rec.usableSecretBits} <span className="muted">/ {rec.minUsableSecretBits} required</span>
            </strong>
          </div>
          <div className="rec-meter">
            <span
              className={`rec-meter-fill ${rec.sufficient ? "ok" : "bad"}`}
              style={{ width: `${Math.min(100, (rec.usableSecretBits / Math.max(1, rec.minUsableSecretBits)) * 100)}%` }}
            />
          </div>
          <p className="small muted">
            {rec.keptBitsCount} bits sit in matching-parity blocks; differing blocks are discarded entirely. Each browser
            then derives a 256-bit key locally via HKDF (educational privacy amplification).
            {!rec.sufficient && " There were not enough usable bits for a key — start a new run with more photons."}
          </p>
        </>
      ) : (
        <div className="analysis-wait">
          <div className="skeleton-bar">
            <span className="skeleton-fill" />
          </div>
          <p className="small muted">
            Each side publishes one parity bit per {blockSize}-bit block. Matching blocks are kept; mismatching blocks are
            discarded.
          </p>
        </div>
      )}
    </div>
  );
}

/* --------------------------------- Eve log -------------------------------- */

function EvePanel({ run }: { run: UiRun }) {
  const ch = run.channel;
  if (!ch) {
    return (
      <div className="channel-panel">
        <div className="panel-head">
          <div>
            <h3>Channel monitor</h3>
            <p className="small muted">Waiting for the channel to report interception and noise statistics.</p>
          </div>
        </div>
      </div>
    );
  }
  const eveEntries = ch.eveTrace.slice(0, 8);
  const hasEve = run.config.eveEnabled && ch.interceptedCount > 0;
  const hasNoise = ch.noiseFlipped.length > 0;

  return (
    <div className="channel-panel">
      <div className="panel-head">
        <div>
          <h3>Channel monitor</h3>
          <p className="small muted">
            {hasEve
              ? `Eve intercepted ${ch.interceptedCount} of ${run.config.photonCount} photons (${formatPercent(run.config.eveFraction, 0)} configured) and resent each after measuring.`
              : "Eve is OFF for this run. Photons travel directly from Alice to Bob in the simulated channel."}
          </p>
        </div>
        <div className="channel-chips">
          <span className="mini-chip">
            <ZapIcon size={12} /> {ch.interceptedCount} intercepted
          </span>
          <span className="mini-chip">{ch.disturbedCount} disturbed</span>
          <span className="mini-chip">{ch.noiseFlipped.length} noise flip{ch.noiseFlipped.length === 1 ? "" : "s"}</span>
        </div>
      </div>

      {eveEntries.length > 0 && (
        <>
          <div className="eve-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Photon #</th>
                  <th scope="col">Eve basis</th>
                  <th scope="col">Eve outcome</th>
                  <th scope="col">Resent polarization</th>
                </tr>
              </thead>
              <tbody>
                {eveEntries.map((e) => (
                  <tr key={e.index}>
                    <td className="mono">{e.index + 1}</td>
                    <td>
                      <span className={`basis-chip basis-${e.eveBasis}`}>{basisGlyph(e.eveBasis)}</span>
                    </td>
                    <td className="mono">{e.eveOutcome}</td>
                    <td className="mono">{e.resentPolarization}°</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ch.eveTrace.length > 8 && (
            <p className="small muted">Showing first 8 of {ch.eveTrace.length} interceptions.</p>
          )}
        </>
      )}
      {hasNoise && (
        <p className="small muted">
          Channel noise flipped {ch.noiseFlipped.length} photon bit{ch.noiseFlipped.length === 1 ? "" : "s"} without any
          eavesdropper.
        </p>
      )}
      <p className="small guardrail">
        <ShieldIcon size={14} /> Interpretation guardrail: high QBER means the channel is too disturbed under the
        configured model. It does not prove Eve was present — noise and device imperfections can cause the same effect.
      </p>
    </div>
  );
}

/* ------------------------------ result banner ------------------------------ */

function ResultBanner({ run, playback }: { run: UiRun; playback: TracePlayback }) {
  if (playback.step !== "DONE") {
    return (
      <div className="run-progress-note small muted">
        <SparklesIcon size={14} />
        {playback.paused
          ? "Trace paused — resume or skip to the result whenever you like."
          : "Streaming the recorded trace. Key confirmation unlocks chat once the trace reaches the end."}
      </div>
    );
  }

  if (run.phase === "CONFIRMED") {
    return (
      <div className="result-banner success" role="status">
        <span className="result-icon">
          <KeyIcon size={20} />
        </span>
        <div>
          <h3>Key confirmed — encrypted chat unlocked</h3>
          <p>
            Both browsers derived the same 256-bit (32-byte) key and confirmed it with HMAC tags over the public
            transcript. Raw key material never crossed the relay.
            {run.fingerprint && (
              <>
                {" "}
                Fingerprint: <code>{run.fingerprint}</code>
              </>
            )}
          </p>
        </div>
      </div>
    );
  }

  const heading =
    run.phase === "CONFIRM_FAILED"
      ? "Key confirmation failed — keys differ"
      : run.phase === "INSUFFICIENT"
        ? "Insufficient secret material — no key derived"
        : "Run aborted — key discarded";
  return (
    <div className="result-banner failure" role="alert">
      <span className="result-icon">
        <AlertIcon size={20} />
      </span>
      <div>
        <h3>{heading}</h3>
        <p>
          {run.message ?? "This run could not produce a confirmed key."} Chat stays locked and temporary key material from
          this run was discarded in this browser. Start a new run to try again.
        </p>
      </div>
    </div>
  );
}
