import { useMemo } from "react";
import { Link } from "react-router-dom";
import { QBER_THRESHOLD } from "@qkd/bb84-engine";
import { useRoomSession } from "../context/RoomSessionContext";
import QBERChart from "../components/QBERChart";
import {
  ActivityIcon,
  AlertIcon,
  EyeIcon,
  EyeOffIcon,
  FlaskIcon,
  ShieldIcon,
  SparklesIcon,
  ZapIcon,
} from "../components/Icons";
import { formatPercent, presetShort } from "../lib/trace";
import {
  SCENARIO_THEORY,
  expectedDisturbanceText,
  runDisplayStatus,
  scenarioLabel,
  scenarioTheory,
} from "../lib/room";

export default function AnalysisPage() {
  const { room, uiRun } = useRoomSession();

  const runs = useMemo(() => {
    if (!room) return [];
    return [...room.runs].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.runNumber - a.runNumber,
    );
  }, [room]);

  const completed = useMemo(
    () => runs.filter((r) => r.status === "COMPLETED" && r.qber !== null),
    [runs],
  );

  if (!room) return null;

  const averageQber =
    completed.length > 0
      ? completed.reduce((sum, r) => sum + (r.qber ?? 0), 0) / completed.length
      : null;
  const latestCompleted = completed[0] ?? null;
  const activePreset = uiRun?.preset ?? latestCompleted?.preset ?? null;
  const activeTheory = activePreset ? scenarioTheory(activePreset) : null;
  const referenceRun = uiRun ?? latestCompleted;
  const eveInterception = uiRun
    ? uiRun.config.eveEnabled
      ? uiRun.config.eveFraction
      : 0
    : latestCompleted
      ? latestCompleted.eveEnabled
        ? latestCompleted.eveFraction
        : 0
      : null;
  const noiseRate = uiRun ? uiRun.config.noiseRate : latestCompleted ? latestCompleted.noiseRate : null;
  const currentQber = uiRun?.qber?.qber ?? null;
  const threshold = uiRun?.qber?.threshold ?? QBER_THRESHOLD;

  const summary: {
    label: string;
    value: string;
    hint: string;
    tone?: "good" | "bad" | "warn" | "accent";
    Icon: typeof ShieldIcon;
  }[] = [
    {
      label: "Current run QBER",
      value: currentQber !== null ? formatPercent(currentQber) : "—",
      hint: uiRun
        ? uiRun.qber
          ? `Run #${uiRun.runNumber} · ${uiRun.qber.decision === "ABORT" ? "above threshold" : "below threshold"}`
          : `Run #${uiRun.runNumber} · QBER not measured yet`
        : "No active run in this browser",
      tone: currentQber !== null ? (currentQber >= threshold ? "bad" : "good") : undefined,
      Icon: SparklesIcon,
    },
    {
      label: "Historical QBER",
      value: averageQber !== null ? formatPercent(averageQber) : "—",
      hint:
        completed.length > 0
          ? `Average of ${completed.length} completed run${completed.length === 1 ? "" : "s"}`
          : "No completed runs yet",
      tone: averageQber !== null ? (averageQber >= threshold ? "bad" : "good") : undefined,
      Icon: ActivityIcon,
    },
    {
      label: "Abort threshold",
      value: formatPercent(threshold, 0),
      hint: "Configured QBER policy",
      Icon: ShieldIcon,
    },
    {
      label: "Expected disturbance",
      value: activeTheory ? expectedDisturbanceText(activeTheory.preset) : "—",
      hint: activeTheory ? `Theoretical · ${activeTheory.label}` : "Run BB84 to compare",
      tone: "accent",
      Icon: ZapIcon,
    },
    {
      label: "Eve interception",
      value: eveInterception !== null ? formatPercent(eveInterception, 0) : "—",
      hint: uiRun
        ? `This run · ${presetShort(uiRun.preset)}`
        : referenceRun
          ? `Latest run · ${presetShort(referenceRun.preset)}`
          : "No run data yet",
      Icon: eveInterception ? EyeIcon : EyeOffIcon,
    },
    {
      label: "Channel noise",
      value: noiseRate !== null ? formatPercent(noiseRate, 0) : "—",
      hint: referenceRun ? "Configured bit-flip noise" : "No run data yet",
      Icon: ActivityIcon,
    },
  ];

  const scenarioIcons: Record<string, typeof EyeIcon> = {
    NO_EVE: EyeOffIcon,
    EVE_FULL: EyeIcon,
    EVE_PARTIAL: ZapIcon,
    NOISY: ActivityIcon,
  };

  return (
    <div className="analysis-page">
      <section className="panel guardrail-card" aria-label="QBER interpretation">
        <span className="guardrail-icon" aria-hidden="true">
          <AlertIcon size={18} />
        </span>
        <div>
          <h2>QBER indicates disturbance — it does not prove Eve is present</h2>
          <p className="small">
            The Quantum Bit Error Rate is the mismatch rate in a public 10% sample of sifted bits. Channel noise, detector
            imperfections or misalignment can raise it without an eavesdropper; a careful Eve intercepting only a fraction
            of photons can stay below the 11% abort threshold. Use the patterns below to build intuition, not as a
            production security proof.
          </p>
        </div>
      </section>

      <div className="summary-grid" aria-label="QBER summary metrics">
        {summary.map(({ label, value, hint, tone, Icon }) => (
          <article className={`panel summary-card ${tone ? `tone-${tone}` : ""}`} key={label}>
            <div className="summary-card-head">
              <span className="summary-icon" aria-hidden="true">
                <Icon size={16} />
              </span>
              <span>{label}</span>
            </div>
            <strong className="summary-value">{value}</strong>
            <small>{hint}</small>
          </article>
        ))}
      </div>

      <QBERChart runs={room.runs} />

      <section className="panel history-panel" aria-label="Experiment history">
        <div className="panel-heading-row">
          <div>
            <span className="eyebrow">All experiments in this room</span>
            <h2>Run history</h2>
          </div>
          <span className="count-pill">{runs.length} run{runs.length === 1 ? "" : "s"}</span>
        </div>

        {runs.length === 0 ? (
          <div className="table-empty">
            <span className="empty-orbit small" aria-hidden="true">
              <FlaskIcon size={20} />
            </span>
            <h3>No experiments recorded</h3>
            <p className="small muted">Start your first BB84 run to build the room&apos;s QBER history.</p>
            <Link to="/lab" className="btn primary small">
              Open BB84 Laboratory
            </Link>
          </div>
        ) : (
          <div className="table-scroll" tabIndex={0}>
            <table className="data-table history-table">
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Scenario</th>
                  <th scope="col">QBER</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const status = runDisplayStatus(run);
                  return (
                    <tr key={run.id}>
                      <td>
                        <strong className="run-number">Run #{run.runNumber}</strong>
                      </td>
                      <td>
                        <span className="scenario-cell">
                          <strong>{scenarioLabel(run.preset)}</strong>
                          <small>
                            {run.photonCount.toLocaleString()} photons · {presetShort(run.preset)}
                          </small>
                        </span>
                      </td>
                      <td>
                        {run.qber !== null ? (
                          <span className={`qber-value ${run.qber >= QBER_THRESHOLD ? "bad" : "good"}`}>
                            {formatPercent(run.qber)}
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <span className={`pill pill-${status.tone}`}>{status.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="scenario-explainers" aria-label="Scenario interpretation">
        <div className="section-heading">
          <span className="eyebrow">Reading the numbers</span>
          <h2>Ideal, Full Eve, Partial Eve &amp; Noisy channel</h2>
        </div>
        <div className="scenario-grid">
          {SCENARIO_THEORY.map((theory) => {
            const Icon = scenarioIcons[theory.preset] ?? EyeIcon;
            const isActive = activePreset === theory.preset;
            return (
              <article
                className={`panel scenario-card scenario-${theory.preset.toLowerCase()} ${isActive ? "active" : ""}`}
                key={theory.preset}
              >
                <div className="scenario-card-head">
                  <span className="scenario-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  {isActive && <span className="active-tag">Current scenario</span>}
                </div>
                <h3>{theory.label}</h3>
                <p className="scenario-summary">{theory.summary}</p>
                <div className="scenario-meta">
                  <span>
                    Expected QBER <strong>{formatPercent(theory.expectedQber, theory.preset === "EVE_PARTIAL" ? 2 : 0)}</strong>
                  </span>
                  <span>
                    Eve <strong>{formatPercent(theory.eveInterception, 0)}</strong>
                  </span>
                  <span>
                    Noise <strong>{formatPercent(theory.noiseRate, 0)}</strong>
                  </span>
                </div>
                <p className="scenario-detail small muted">{theory.detail}</p>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
