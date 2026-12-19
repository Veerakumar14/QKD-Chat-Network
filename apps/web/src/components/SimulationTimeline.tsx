import type { TracePlayback } from "../hooks/useTracePlayback";
import type { UiRun } from "../lib/trace";
import { AlertIcon, CheckIcon } from "./Icons";

type StageState = "pending" | "active" | "done" | "failed";

const STAGES = [
  { label: "Prepare", detail: "Bits, bases & polarizations" },
  { label: "Transmit", detail: "Photons cross the channel" },
  { label: "Sift", detail: "Match bases · 10% sample" },
  { label: "QBER", detail: "Compare sample vs 11%" },
  { label: "Reconcile", detail: "8-bit parity blocks" },
  { label: "Confirm", detail: "HMAC tags · unlock chat" },
];

function statesFor(run: UiRun | null, playback: Pick<TracePlayback, "step">): StageState[] {
  if (!run) return STAGES.map(() => "pending");

  const doneThrough = (active: number): StageState[] =>
    STAGES.map((_, i) => (i < active ? "done" : i === active ? "active" : "pending"));

  switch (playback.step) {
    case "PHOTONS":
      return STAGES.map((_, i) => (i === 0 ? "done" : i === 1 ? "active" : "pending"));
    case "SIFT":
      return doneThrough(2);
    case "QBER":
      return doneThrough(3);
    case "RECONCILE":
      return doneThrough(4);
    case "CONFIRM":
      return doneThrough(5);
    case "DONE": {
      if (run.phase === "CONFIRMED") return STAGES.map(() => "done");
      let failed = 1;
      if (run.phase === "CONFIRM_FAILED") failed = 5;
      else if (run.reconcile && !run.reconcile.sufficient) failed = 4;
      else if (run.qber?.decision === "ABORT") failed = 3;
      else if (run.qber) failed = 4;
      else if (run.siftedCount !== undefined) failed = 2;
      return STAGES.map((_, i) => (i < failed ? "done" : i === failed ? "failed" : "pending"));
    }
    default:
      return STAGES.map(() => "pending");
  }
}

export default function SimulationTimeline({ run, playback }: { run: UiRun | null; playback: Pick<TracePlayback, "step"> }) {
  const states = statesFor(run, playback);
  const activeIndex = states.findIndex((s) => s === "active" || s === "failed");

  return (
    <section className="panel timeline-panel" aria-label="Simulation progress">
      <div className="panel-heading-row">
        <div>
          <span className="eyebrow">Simulation progress</span>
          <h2>BB84 protocol timeline</h2>
        </div>
        <span className="small muted">
          {run ? `Run #${run.runNumber} · ${STAGES[Math.max(0, activeIndex)].label}` : "Idle — start a run to begin"}
        </span>
      </div>

      <ol className="timeline">
        {STAGES.map((stage, i) => {
          const state = states[i];
          return (
            <li
              key={stage.label}
              className={`timeline-step state-${state}`}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span className="timeline-node" aria-hidden="true">
                {state === "done" ? <CheckIcon size={13} /> : state === "failed" ? <AlertIcon size={13} /> : i + 1}
              </span>
              <span className="timeline-copy">
                <strong>{stage.label}</strong>
                <small>{stage.detail}</small>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
