import { useState, type FormEvent } from "react";
import { PRESET_INFO, type Preset } from "@qkd/protocol";
import { useRoomSession } from "../context/RoomSessionContext";
import {
  ActivityIcon,
  AlertIcon,
  CheckIcon,
  EyeIcon,
  EyeOffIcon,
  PauseIcon,
  PlayIcon,
  ReplayIcon,
  ShieldIcon,
  SkipIcon,
  ZapIcon,
} from "./Icons";

export type ExperimentPreset = "NO_EVE" | "EVE_FULL" | "EVE_PARTIAL" | "NOISY";

const PHOTON_COUNTS: { value: number; hint: string }[] = [
  { value: 1400, hint: "Default" },
  { value: 2048, hint: "More headroom" },
  { value: 4096, hint: "Max" },
];

const PRESET_META: Record<
  ExperimentPreset,
  { short: string; tag: string; tone: string; Icon: typeof EyeIcon }
> = {
  NO_EVE: { short: "No Eve", tag: "Ideal channel", tone: "cyan", Icon: EyeOffIcon },
  EVE_FULL: { short: "Full Eve", tag: "100% interception", tone: "red", Icon: EyeIcon },
  EVE_PARTIAL: { short: "Partial Eve", tag: "35% interception", tone: "amber", Icon: ZapIcon },
  NOISY: { short: "Noisy channel", tag: "6% noise · no Eve", tone: "violet", Icon: ActivityIcon },
};

const PRESETS = Object.keys(PRESET_INFO) as ExperimentPreset[];
const SPEEDS: { value: "SLOW" | "MEDIUM" | "FAST"; label: string }[] = [
  { value: "SLOW", label: "Slow" },
  { value: "MEDIUM", label: "Medium" },
  { value: "FAST", label: "Fast" },
];

export default function ExperimentControls() {
  const { room, uiRun, playback, busy, bothOnline, startRun } = useRoomSession();
  const [preset, setPreset] = useState<ExperimentPreset>("NO_EVE");
  const [photonCount, setPhotonCount] = useState(1400);

  if (!room) return null;

  const waiting = room.status === "WAITING";
  const serverBusy = room.status === "SIMULATING";
  const canStart =
    !busy && !waiting && !serverBusy && bothOnline && room.status !== "CLOSED" && room.status !== "EXPIRED";
  const hasActivePlayback = Boolean(uiRun && !playback.finished);
  const canPause = Boolean(uiRun && !playback.finished);
  const selectedInfo = PRESET_INFO[preset];

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canStart) return;
    await startRun(preset, photonCount);
  };

  return (
    <section className="panel experiment-controls" aria-label="Experiment configuration">
      <div className="panel-heading-row">
        <div>
          <span className="eyebrow">Experiment configuration</span>
          <h2>Configure BB84 run</h2>
        </div>
        <span className="policy-chip">
          <ShieldIcon size={13} /> 11% QBER abort line
        </span>
      </div>

      {waiting && (
        <div className="notice info">
          <AlertIcon size={15} />
          <span>Waiting for Bob to join. Share the Room ID and password, then configuration unlocks automatically.</span>
        </div>
      )}
      {!waiting && serverBusy && (
        <div className="notice info">
          <span className="pulse-dot" aria-hidden="true" />
          <span>A BB84 run is in progress. The live trace is streaming in the laboratory below.</span>
        </div>
      )}
      {!waiting && !serverBusy && !bothOnline && (
        <div className="notice warn">
          <AlertIcon size={15} />
          <span>Both participants must be online to start a run or exchange messages.</span>
        </div>
      )}

      <form className="run-form" onSubmit={onSubmit}>
        <fieldset className="preset-fieldset" disabled={busy || !canStart}>
          <legend>Scenario</legend>
          <div className="preset-grid">
            {PRESETS.map((key) => {
              const meta = PRESET_META[key];
              const Icon = meta.Icon;
              return (
                <label
                  key={key}
                  className={`preset-option preset-${meta.tone} ${preset === key ? "selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="preset"
                    value={key}
                    checked={preset === key}
                    onChange={() => setPreset(key)}
                  />
                  <span className="preset-icon" aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <span className="preset-copy">
                    <strong>{meta.short}</strong>
                    <small>{meta.tag}</small>
                  </span>
                  <span className="preset-check" aria-hidden="true">
                    {preset === key && <CheckIcon size={12} />}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="run-options-row">
          <fieldset className="count-fieldset" disabled={busy || !canStart}>
            <legend>Photon budget</legend>
            <div className="count-chips">
              {PHOTON_COUNTS.map((c) => (
                <label key={c.value} className={`count-chip ${photonCount === c.value ? "selected" : ""}`}>
                  <input
                    type="radio"
                    name="photonCount"
                    value={c.value}
                    checked={photonCount === c.value}
                    onChange={() => setPhotonCount(c.value)}
                  />
                  <strong>{c.value.toLocaleString()}</strong>
                  <small>{c.hint}</small>
                </label>
              ))}
            </div>
          </fieldset>

          <button className="btn primary start-run-btn" disabled={!canStart} type="submit">
            <PlayIcon size={15} />
            {busy ? "Starting…" : "Start New Run"}
          </button>
        </div>

        <p className="preset-note small">
          <strong>{selectedInfo.label}.</strong> {selectedInfo.description}
        </p>
      </form>

      <div className="playback-bar" aria-label="Trace playback controls">
        <div className="playback-buttons">
          <button
            type="button"
            className="btn secondary small"
            onClick={playback.togglePause}
            disabled={!canPause}
            aria-pressed={playback.paused}
          >
            {playback.paused ? <PlayIcon size={14} /> : <PauseIcon size={14} />}
            {playback.paused ? "Resume trace" : "Pause trace"}
          </button>
          <button
            type="button"
            className="btn ghost small"
            onClick={playback.replay}
            disabled={!playback.canReplay}
          >
            <ReplayIcon size={14} />
            Replay trace
          </button>
          {hasActivePlayback && (
            <button type="button" className="btn ghost small" onClick={playback.skipToEnd}>
              <SkipIcon size={14} />
              Skip trace
            </button>
          )}
        </div>

        <div className="speed-control" role="group" aria-label="Simulation speed">
          <span className="small muted">Speed</span>
          <div className="segmented">
            {SPEEDS.map((s) => (
              <button
                key={s.value}
                type="button"
                className={`seg ${playback.speed === s.value ? "active" : ""}`}
                aria-pressed={playback.speed === s.value}
                onClick={() => playback.setSpeed(s.value)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {room.status === "CHAT_ACTIVE" && canStart && (
        <p className="small muted controls-foot">
          Starting a new run rotates the session key and clears the current chat history.
        </p>
      )}
    </section>
  );
}
