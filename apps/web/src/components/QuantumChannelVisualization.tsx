import type { TracePlayback } from "../hooks/useTracePlayback";
import { PRESET_INFO } from "@qkd/protocol";
import {
  basisGlyph,
  formatPercent,
  polarizationLabel,
  presetShort,
  stateLabel,
  type UiRun,
} from "../lib/trace";
import BlochSphere from "./BlochSphere";
import { ActivityIcon, EyeIcon, EyeOffIcon, ShieldIcon, ZapIcon } from "./Icons";

interface Props {
  run: UiRun | null;
  playback: Pick<TracePlayback, "step" | "revealed" | "paused">;
  role: "ALICE" | "BOB";
}

const PACKET_ANGLES = ["0°", "45°", "90°", "135°", "45°", "90°", "135°", "0°"];

function statusFor(run: UiRun | null, playback: Props["playback"], hasRow: boolean): { label: string; tone: string } {
  if (!run) return { label: "Idle", tone: "neutral" };
  if (!hasRow) return { label: "Preparing photons", tone: "active" };
  switch (playback.step) {
    case "PHOTONS":
      return playback.paused ? { label: "Paused", tone: "warn" } : { label: "Streaming photons", tone: "live" };
    case "SIFT":
      return { label: "Sifting bases", tone: "active" };
    case "QBER":
      return { label: "Checking QBER", tone: "active" };
    case "RECONCILE":
      return { label: "Reconciling parity", tone: "active" };
    case "CONFIRM":
      return { label: "Confirming key", tone: "warn" };
    case "DONE":
      if (run.phase === "CONFIRMED") return { label: "Key confirmed", tone: "success" };
      if (run.phase === "CONFIRM_FAILED") return { label: "Confirmation failed", tone: "danger" };
      if (run.phase === "INSUFFICIENT") return { label: "Insufficient bits", tone: "danger" };
      return { label: "Aborted", tone: "danger" };
    default:
      return { label: "Idle", tone: "neutral" };
  }
}

export default function QuantumChannelVisualization({ run, playback, role }: Props) {
  const rows = run?.trace ?? [];
  const revealed =
    !run ? 0 : playback.step === "PHOTONS" ? Math.min(playback.revealed, rows.length) : rows.length;
  const row = revealed > 0 ? rows[revealed - 1] : null;
  const hasRow = Boolean(row);
  const live = playback.step === "PHOTONS" && !playback.paused && hasRow;
  const eveOn = Boolean(run?.config.eveEnabled);
  const status = statusFor(run, playback, hasRow);
  const localName = role === "ALICE" ? "Alice" : "Bob";
  const info = run ? PRESET_INFO[run.preset as keyof typeof PRESET_INFO] : null;
  const intercepted = run?.channel?.interceptedCount;
  const eveFraction = run ? run.config.eveFraction : 0;

  return (
    <section className="panel channel-viz" aria-label="Quantum experiment visualization">
      <div className="channel-viz-head">
        <div>
          <span className="eyebrow">Quantum experiment visualization</span>
          <h2>Alice → Quantum Channel → Bob</h2>
          <p className="small muted">
            {run
              ? `${presetShort(run.preset)} · ${run.config.photonCount.toLocaleString()} photons · paced view of the actual run trace`
              : "Configure a run below to stream polarized photons from Alice to Bob."}
          </p>
        </div>
        <span className={`status-chip tone-${status.tone}`}>
          {status.tone === "live" && <i className="live-dot" aria-hidden="true" />}
          {status.label}
        </span>
      </div>

      <div className={`channel-stage ${live ? "live" : "static"} ${eveOn ? "has-eve" : ""} ${playback.paused ? "paused" : ""}`}>
        <div className={`channel-node alice ${hasRow ? "engaged" : ""}`}>
          <span className="channel-avatar alice">A</span>
          <div className="channel-node-copy">
            <strong>
              Alice {role === "ALICE" && <span className="you-tag">you</span>}
            </strong>
            <small>Prepare · random bit + basis</small>
          </div>
          <div className="channel-node-readout">
            <span>Own bit</span>
            <strong>{hasRow && role === "ALICE" ? row!.ownBit : hasRow ? "sealed" : "—"}</strong>
          </div>
        </div>

        <div className="channel-track">
          <div className="channel-rail" aria-hidden="true">
            <span className="channel-beam" />
            {PACKET_ANGLES.map((angle, i) => (
              <span
                key={i}
                className="channel-packet"
                style={{ animationDelay: `${i * 0.34}s` }}
              >
                {angle}
              </span>
            ))}
          </div>
          <div className="channel-caption">
            <span>Quantum channel</span>
            <small>Simulated polarization encoding</small>
          </div>

          <div className={`eve-station ${eveOn ? "active" : ""}`}>
            <span className="eve-branch" aria-hidden="true" />
            <span className="channel-avatar eve">E</span>
            <div className="eve-station-copy">
              <strong>
                Eve {eveOn ? <EyeIcon size={12} /> : <EyeOffIcon size={12} />}
              </strong>
              <small>
                {eveOn
                  ? intercepted !== undefined
                    ? `${intercepted.toLocaleString()} intercepted · configured ${formatPercent(eveFraction, 0)}`
                    : `Intercepts ${formatPercent(eveFraction, 0)} of photons, measures & resends`
                  : "Eve OFF for this run"}
              </small>
            </div>
          </div>
        </div>

        <div className={`channel-node bob ${hasRow ? "engaged" : ""}`}>
          <span className="channel-avatar bob">B</span>
          <div className="channel-node-copy">
            <strong>
              Bob {role === "BOB" && <span className="you-tag">you</span>}
            </strong>
            <small>Measure · random basis</small>
          </div>
          <div className="channel-node-readout">
            <span>Own measurement</span>
            <strong>{hasRow && role === "BOB" ? row!.ownBit : hasRow ? "sealed" : "—"}</strong>
          </div>
        </div>
      </div>

      <div className="channel-readout">
        <div className="channel-bloch">
          <BlochSphere bit={row?.ownBit ?? 0} basis={row?.ownBasis ?? 0} active={hasRow} compact />
        </div>
        <div className="channel-state-panel">
          <div className="channel-state-head">
            <div>
              <span className="eyebrow">Current photon · {localName}&apos;s local view</span>
              <h3>{row ? `Photon #${row.index + 1}` : "Waiting for photons"}</h3>
            </div>
            {row && (
              <span className={`eve-badge ${row.intercepted ? "danger" : ""}`}>
                {row.intercepted ? <ZapIcon size={12} /> : <ShieldIcon size={12} />}
                {row.intercepted ? "Eve intercepted" : "No interception"}
              </span>
            )}
          </div>

          <div className="channel-state-grid">
            <div className="state-cell">
              <span>Quantum state</span>
              <strong className="ket">{row ? stateLabel(row.ownBit, row.ownBasis) : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>Your basis</span>
              <strong>
                {row ? (
                  <>
                    <span className={`basis-chip basis-${row.ownBasis}`}>{basisGlyph(row.ownBasis)}</span>{" "}
                    {row.ownBasis === 0 ? "Rectilinear" : "Diagonal"}
                  </>
                ) : (
                  "—"
                )}
              </strong>
            </div>
            <div className="state-cell">
              <span>Your bit</span>
              <strong>{row ? row.ownBit : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>Polarization</span>
              <strong>
                {row ? (
                  <span className="pol-cell">
                    <span className="pol-dial" aria-hidden="true">
                      <span style={{ transform: `rotate(${row.ownPolarization ?? 0}deg)` }} />
                    </span>
                    {polarizationLabel(row.ownPolarization)}
                  </span>
                ) : (
                  "—"
                )}
              </strong>
            </div>
            <div className="state-cell">
              <span>Bases match?</span>
              <strong className={row ? (row.sameBasis ? "yes" : "no") : ""}>{row ? (row.sameBasis ? "Yes" : "No") : "—"}</strong>
            </div>
            <div className="state-cell">
              <span>Status</span>
              <strong className={row && row.sampled ? "amber-text" : ""}>
                {row ? (row.sampled ? "QBER sample" : row.sameBasis ? "Sifted" : "Discard") : "—"}
              </strong>
            </div>
          </div>

          <div className="channel-tags">
            {row?.noisy && (
              <span className="tag tag-amber">
                <ActivityIcon size={11} /> Channel noise flip
              </span>
            )}
            {row?.intercepted && (
              <span className="tag tag-danger">
                <ZapIcon size={11} /> Eve intercept &amp; resend
              </span>
            )}
            {!eveOn && !row && (
              <span className="tag tag-muted">
                <EyeOffIcon size={11} /> Eve disabled
              </span>
            )}
            {info && <span className="tag tag-muted">{info.label}</span>}
          </div>
        </div>
      </div>

      <p className="channel-note small muted">
        <ShieldIcon size={13} /> Each browser displays only its own local bit. The peer&apos;s raw bit and both final keys remain
        in their own browser; bases are public at sifting.
      </p>
    </section>
  );
}
