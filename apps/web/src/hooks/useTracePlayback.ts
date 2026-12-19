import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTerminalPhase, type Phase } from "../lib/trace";

export type PlaybackStep = "PHOTONS" | "SIFT" | "QBER" | "RECONCILE" | "CONFIRM" | "DONE";
export type PlaybackSpeed = "SLOW" | "MEDIUM" | "FAST";

const SWEEP_MS: Record<PlaybackSpeed, number> = {
  SLOW: 7000,
  MEDIUM: 2400,
  FAST: 820,
};

const HOLD_SIFT_MS = 420;
const HOLD_QBER_MS = 800;
const HOLD_RECONCILE_MS = 800;
const HOLD_CONFIRM_MS = 1050;
const FALLBACK_DONE_MS = 450;
const TICK_MS = 32;

export interface PlaybackInput {
  runId: string | null;
  total: number;
  phase: Phase | null;
  siftedReady: boolean;
  qberReady: boolean;
  qberDecision: "ACCEPT" | "ABORT" | null;
  reconcileReady: boolean;
  reconcileSufficient: boolean;
  confirmSettled: boolean;
}

export interface TracePlayback {
  step: PlaybackStep;
  stepIndex: number;
  speed: PlaybackSpeed;
  setSpeed: (speed: PlaybackSpeed) => void;
  paused: boolean;
  togglePause: () => void;
  skipToEnd: () => void;
  replay: () => void;
  revealed: number;
  total: number;
  finished: boolean;
  /** True once the trace reached the end (or was skipped) at least once for this run. */
  finishedOnce: boolean;
  canReplay: boolean;
}

interface InternalState {
  runId: string | null;
  step: PlaybackStep;
  revealed: number;
  paused: boolean;
  finishedOnce: boolean;
}

const STEP_ORDER: PlaybackStep[] = ["PHOTONS", "SIFT", "QBER", "RECONCILE", "CONFIRM", "DONE"];

function initialState(runId: string | null): InternalState {
  return { runId, step: "PHOTONS", revealed: 0, paused: false, finishedOnce: false };
}

/**
 * Paces the presentation of a completed run's actual trace: photons stream in,
 * then sifting, QBER, reconciliation and key confirmation are revealed in
 * order. Protocol messages are not delayed — only their visual reveal is — so
 * the two-tab handshake stays fast and reliable while the workspace still
 * behaves like a live photon-by-photon simulator.
 */
export function useTracePlayback(input: PlaybackInput): TracePlayback {
  const { runId, total, phase } = input;
  const [speed, setSpeed] = useState<PlaybackSpeed>("FAST");
  const [raw, setRaw] = useState<InternalState>(() => initialState(null));

  // Derive effective state for the current run even before the reset effect commits.
  const cur = raw.runId === runId ? raw : initialState(runId);

  useEffect(() => {
    setRaw((prev) => (prev.runId === runId ? prev : initialState(runId)));
  }, [runId]);

  const totalRef = useRef(total);
  totalRef.current = total;

  const advance = useCallback(
    (from: PlaybackStep, to: PlaybackStep, activeRunId: string | null) => {
      setRaw((prev) => {
        if (prev.runId !== activeRunId || prev.step !== from) return prev;
        const revealed = to === "DONE" ? Math.max(prev.revealed, totalRef.current) : prev.revealed;
        return {
          ...prev,
          step: to,
          revealed,
          finishedOnce: prev.finishedOnce || to === "DONE",
        };
      });
    },
    [],
  );

  /* ------------------------- stream photons during PHOTONS ------------------------ */

  useEffect(() => {
    if (!runId || cur.step !== "PHOTONS" || cur.paused || total <= 0) return;
    const rate = total / (SWEEP_MS[speed] / 1000);
    let acc = 0;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      acc += rate * dt;
      const whole = Math.floor(acc);
      if (whole <= 0) return;
      acc -= whole;
      setRaw((prev) => {
        if (prev.runId !== runId || prev.step !== "PHOTONS" || prev.paused) return prev;
        const next = Math.min(total, prev.revealed + whole);
        return next === prev.revealed ? prev : { ...prev, revealed: next };
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [runId, cur.step, cur.paused, total, speed]);

  /* --------------------------- step transition gates --------------------------- */

  const terminal = isTerminalPhase(phase);

  // No trace available (for example, a participant dropped before sifting): settle quickly.
  useEffect(() => {
    if (!runId || cur.step !== "PHOTONS" || total > 0 || !terminal) return;
    const timer = window.setTimeout(() => advance("PHOTONS", "DONE", runId), FALLBACK_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [runId, cur.step, total, terminal, advance]);

  // PHOTONS → SIFT once every photon has streamed and the sifted set is public.
  useEffect(() => {
    if (!runId || cur.step !== "PHOTONS" || cur.paused || total <= 0 || cur.revealed < total || !input.siftedReady) {
      return;
    }
    const timer = window.setTimeout(() => advance("PHOTONS", "SIFT", runId), HOLD_SIFT_MS);
    return () => window.clearTimeout(timer);
  }, [runId, cur.step, cur.paused, total, cur.revealed, input.siftedReady, advance]);

  // SIFT → QBER when the sample comparison is ready (or settle if the run ended early).
  useEffect(() => {
    if (!runId || cur.step !== "SIFT" || cur.paused) return;
    if (input.qberReady) {
      const timer = window.setTimeout(() => advance("SIFT", "QBER", runId), HOLD_SIFT_MS);
      return () => window.clearTimeout(timer);
    }
    if (terminal) {
      const timer = window.setTimeout(() => advance("SIFT", "DONE", runId), HOLD_SIFT_MS);
      return () => window.clearTimeout(timer);
    }
  }, [runId, cur.step, cur.paused, input.qberReady, terminal, advance]);

  // QBER → DONE on abort, otherwise RECONCILE.
  useEffect(() => {
    if (!runId || cur.step !== "QBER" || cur.paused) return;
    const timer = window.setTimeout(() => {
      if (input.qberDecision === "ABORT") advance("QBER", "DONE", runId);
      else if (input.qberDecision === "ACCEPT") advance("QBER", "RECONCILE", runId);
      else if (terminal) advance("QBER", "DONE", runId);
    }, HOLD_QBER_MS);
    return () => window.clearTimeout(timer);
  }, [runId, cur.step, cur.paused, input.qberDecision, terminal, advance]);

  // RECONCILE → CONFIRM when enough key material remains, otherwise DONE (insufficient).
  useEffect(() => {
    if (!runId || cur.step !== "RECONCILE" || cur.paused || !input.reconcileReady) return;
    const timer = window.setTimeout(() => {
      advance("RECONCILE", input.reconcileSufficient ? "CONFIRM" : "DONE", runId);
    }, HOLD_RECONCILE_MS);
    return () => window.clearTimeout(timer);
  }, [runId, cur.step, cur.paused, input.reconcileReady, input.reconcileSufficient, advance]);

  // Fallback if the run ends before reconciliation data arrives.
  useEffect(() => {
    if (!runId || cur.step !== "RECONCILE" || cur.paused || input.reconcileReady || !terminal) return;
    const timer = window.setTimeout(() => advance("RECONCILE", "DONE", runId), FALLBACK_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [runId, cur.step, cur.paused, input.reconcileReady, terminal, advance]);

  // CONFIRM → DONE after key confirmation settles (or the run ended for another reason).
  useEffect(() => {
    if (!runId || cur.step !== "CONFIRM" || cur.paused) return;
    if (input.confirmSettled || terminal) {
      const timer = window.setTimeout(() => advance("CONFIRM", "DONE", runId), HOLD_CONFIRM_MS);
      return () => window.clearTimeout(timer);
    }
  }, [runId, cur.step, cur.paused, input.confirmSettled, terminal, advance]);

  /* --------------------------------- actions -------------------------------- */

  const togglePause = useCallback(() => {
    setRaw((prev) => {
      if (prev.runId !== runId || prev.step === "DONE") return prev;
      return { ...prev, paused: !prev.paused };
    });
  }, [runId]);

  const skipToEnd = useCallback(() => {
    setRaw((prev) => {
      if (prev.runId !== runId) return prev;
      return { ...prev, step: "DONE", revealed: totalRef.current, paused: false, finishedOnce: true };
    });
  }, [runId]);

  const replay = useCallback(() => {
    setRaw((prev) => {
      if (prev.runId !== runId) return prev;
      return { ...prev, step: "PHOTONS", revealed: 0, paused: false };
    });
  }, [runId]);

  const finished = cur.step === "DONE";
  const revealed = cur.step === "PHOTONS" ? Math.min(cur.revealed, total) : total;
  const stepIndex = STEP_ORDER.indexOf(cur.step);

  return useMemo(
    () => ({
      step: cur.step,
      stepIndex,
      speed,
      setSpeed,
      paused: cur.paused,
      togglePause,
      skipToEnd,
      replay,
      revealed,
      total,
      finished,
      finishedOnce: cur.finishedOnce || finished,
      canReplay: finished && total > 0,
    }),
    [cur.step, cur.paused, cur.finishedOnce, stepIndex, speed, togglePause, skipToEnd, replay, revealed, total, finished],
  );
}
