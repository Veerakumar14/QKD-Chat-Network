import type { RoomStatus, RunSummary } from "@qkd/protocol";
import { formatPercent, presetShort } from "./trace";

export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  WAITING: "Waiting for Bob",
  READY: "Ready to run BB84",
  SIMULATING: "Simulation in progress",
  CHAT_ACTIVE: "Chat active",
  CLOSED: "Room closed",
  EXPIRED: "Room expired",
};

export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export interface RunDisplayStatus {
  label: string;
  tone: "good" | "bad" | "warn" | "muted" | "active";
}

export function runDisplayStatus(run: RunSummary): RunDisplayStatus {
  if (run.status === "RUNNING" || run.decision === "PENDING") {
    return { label: "Running", tone: "active" };
  }
  switch (run.decision) {
    case "ACCEPTED":
      return { label: "Accepted · key confirmed", tone: "good" };
    case "ABORTED":
      return { label: "Aborted · QBER", tone: "bad" };
    case "INSUFFICIENT_DATA":
      return { label: "Insufficient bits", tone: "warn" };
    case "CONFIRMATION_FAILED":
      return { label: "Confirmation failed", tone: "bad" };
    default:
      return { label: "Completed", tone: "muted" };
  }
}

export interface ScenarioTheory {
  preset: "NO_EVE" | "EVE_FULL" | "EVE_PARTIAL" | "NOISY";
  label: string;
  expectedQber: number;
  eveInterception: number;
  noiseRate: number;
  summary: string;
  detail: string;
}

export const SCENARIO_THEORY: ScenarioTheory[] = [
  {
    preset: "NO_EVE",
    label: "Ideal channel",
    expectedQber: 0,
    eveInterception: 0,
    noiseRate: 0,
    summary: "No Eve and no channel noise.",
    detail:
      "Matching bases should produce identical bits, so QBER stays near 0%. A low QBER is consistent with an ideal run, but it does not prove Eve was absent in a real system.",
  },
  {
    preset: "EVE_FULL",
    label: "Full Eve",
    expectedQber: 0.25,
    eveInterception: 1,
    noiseRate: 0,
    summary: "Eve intercepts and resends every photon.",
    detail:
      "Random-basis intercept-resend introduces errors on about 25% of sifted bits — far above the 11% abort line. In this model the run aborts and the chat key is discarded.",
  },
  {
    preset: "EVE_PARTIAL",
    label: "Partial Eve",
    expectedQber: 0.0875,
    eveInterception: 0.35,
    noiseRate: 0,
    summary: "Eve intercepts 35% of photons.",
    detail:
      "Expected disturbance is about 8.75% (35% × 25%), below the 11% threshold. The key can pass while Eve still learned something — showing why QBER is a disturbance estimate, not an Eve detector.",
  },
  {
    preset: "NOISY",
    label: "Noisy channel",
    expectedQber: 0.06,
    eveInterception: 0,
    noiseRate: 0.06,
    summary: "6% channel noise, no Eve.",
    detail:
      "Noise flips about 6% of sifted bits even with no eavesdropper. Higher noise can push QBER toward the abort threshold, illustrating that disturbance alone does not identify its cause.",
  },
];

export function scenarioTheory(preset: string): ScenarioTheory | null {
  return SCENARIO_THEORY.find((s) => s.preset === preset) ?? null;
}

export function expectedDisturbanceText(preset: string): string {
  const theory = scenarioTheory(preset);
  return theory ? formatPercent(theory.expectedQber, theory.expectedQber === 0.0875 ? 2 : 0) : "—";
}

export function scenarioLabel(preset: string): string {
  return scenarioTheory(preset)?.label ?? presetShort(preset);
}
