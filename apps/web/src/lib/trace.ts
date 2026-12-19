import type { Basis, Bit, Polarization } from "@qkd/bb84-engine";
import type { EveTraceEntry, Preset, RoomConfig, RunDecision } from "@qkd/protocol";

export type Phase =
  | "PREPARING"
  | "CHANNEL"
  | "MEASURING"
  | "SAMPLING"
  | "RECONCILING"
  | "CONFIRMING"
  | "CONFIRMED"
  | "ABORTED"
  | "INSUFFICIENT"
  | "CONFIRM_FAILED";

export interface ChannelInfo {
  interceptedCount: number;
  disturbedCount: number;
  noiseFlipped: number[];
  eveTrace: EveTraceEntry[];
  disturbedIndices: number[];
}

/**
 * One prepared photon as displayed in the browser that owns it.
 * Only the local device's own measured/prepared bit is stored here; the other
 * participant's bits never leave their browser.
 */
export interface TraceRow {
  index: number;
  aliceBasis: Basis;
  bobBasis: Basis;
  sameBasis: boolean;
  /** Alice's prepared bit in Alice's browser; Bob's measured bit in Bob's browser. */
  ownBit: Bit;
  ownBasis: Basis;
  /** Polarization leaving Alice (Alice) or arriving at Bob (Bob), when known. */
  ownPolarization: number | null;
  intercepted: boolean;
  noisy: boolean;
  disturbed: boolean;
  /** Position within the sifted arrays, or null when bases differed. */
  siftedPos: number | null;
  /** Reconciliation block number for sifted positions (after QBER samples are removed); null otherwise. */
  block: number | null;
  sampled: boolean;
}

export interface UiRun {
  runId: string;
  runNumber: number;
  preset: Preset;
  config: RoomConfig;
  phase: Phase;
  channel?: ChannelInfo;
  matchedCount?: number;
  siftedCount?: number;
  sampleSize?: number;
  sampleIndices?: number[];
  trace?: TraceRow[];
  qber?: {
    mismatches: number;
    sampleSize: number;
    qber: number;
    threshold: number;
    decision: "ACCEPT" | "ABORT";
  };
  reconcile?: {
    keptBlocks: number[];
    discardedBlocks: number[];
    disclosedParityBits: number;
    keptBitsCount: number;
    usableSecretBits: number;
    minUsableSecretBits: number;
    sufficient: boolean;
  };
  fingerprint?: string;
  confirmedBy?: string[];
  message?: string;
  finalDecision?: RunDecision;
}

export interface SiftedWire {
  matchedIndices: number[];
  sampleIndices: number[];
  aliceBases: number[];
  bobBases: number[];
}

export interface BuildTraceInput {
  role: "ALICE" | "BOB";
  aliceBits?: Bit[];
  aliceBases?: Basis[];
  alicePolarizations?: Polarization[];
  bobBases?: Basis[];
  bobBits?: Bit[];
  receivedPolarizations?: number[];
  sifted: SiftedWire;
  eveTrace: EveTraceEntry[];
  noiseFlipped: number[];
  disturbedIndices: number[];
  blockSize: number;
}

/**
 * Reconstruct the photon-by-photon trace for one browser from the public
 * reconciliation data (both bases, matched positions, sample positions) and
 * this browser's local device state. Both tabs therefore show the full
 * Alice-basis / Bob-basis table without ever exchanging raw bits.
 */
export function buildTraceRows(input: BuildTraceInput): TraceRow[] {
  const { role, sifted } = input;
  const count = sifted.aliceBases.length;
  if (count === 0 || sifted.bobBases.length !== count) {
    throw new Error("Sifted bases are missing or misaligned");
  }
  // An empty matchedIndices array is valid: every photon was discarded at sifting.

  const siftedPos = new Map<number, number>();
  sifted.matchedIndices.forEach((photonIndex, pos) => siftedPos.set(photonIndex, pos));
  const sampleSet = new Set(sifted.sampleIndices);
  const sortedSamples = [...sampleSet].sort((a, b) => a - b);
  // Number of sampled sifted positions removed before `pos`; reconciliation
  // blocks are formed on the sifted bits that remain after sample removal.
  const removedBefore = (pos: number): number => {
    let low = 0;
    let high = sortedSamples.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (sortedSamples[mid] < pos) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const eveSet = new Set(input.eveTrace.map((entry) => entry.index));
  const noiseSet = new Set(input.noiseFlipped);
  const disturbedSet = new Set(input.disturbedIndices);

  const rows: TraceRow[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const aliceBasis = ((input.aliceBases?.[i] ?? sifted.aliceBases[i]) === 1 ? 1 : 0) as Basis;
    const bobBasis = ((input.bobBases?.[i] ?? sifted.bobBases[i]) === 1 ? 1 : 0) as Basis;
    const sameBasis = aliceBasis === bobBasis;
    const ownBit =
      role === "ALICE"
        ? ((input.aliceBits?.[i] ?? 0) as Bit)
        : ((input.bobBits?.[i] ?? 0) as Bit);
    const ownBasis = role === "ALICE" ? aliceBasis : bobBasis;
    const ownPolarization =
      role === "ALICE"
        ? (input.alicePolarizations?.[i] ?? null)
        : (input.receivedPolarizations?.[i] ?? null);
    const pos = siftedPos.has(i) ? siftedPos.get(i)! : null;
    const sampled = pos !== null && sampleSet.has(pos);
    const block =
      pos !== null && !sampled
        ? Math.floor((pos - removedBefore(pos)) / input.blockSize)
        : null;
    rows[i] = {
      index: i,
      aliceBasis,
      bobBasis,
      sameBasis,
      ownBit,
      ownBasis,
      ownPolarization,
      intercepted: eveSet.has(i),
      noisy: noiseSet.has(i),
      disturbed: disturbedSet.has(i),
      siftedPos: pos,
      block,
      sampled,
    };
  }
  return rows;
}

export const BASIS_GLYPH = ["+", "×"] as const;

export function basisGlyph(basis: number): string {
  return BASIS_GLYPH[basis === 1 ? 1 : 0];
}

/** Qubit state label for a bit measured/prepared in a basis. */
export function stateLabel(bit: Bit, basis: Basis): string {
  if (basis === 0) return bit === 0 ? "|0⟩" : "|1⟩";
  return bit === 0 ? "|+⟩" : "|−⟩";
}

export function polarizationLabel(polarization: number | null): string {
  return polarization === null ? "—" : `${polarization}°`;
}

export function isTerminalPhase(phase: Phase | null | undefined): boolean {
  return (
    phase === "CONFIRMED" ||
    phase === "ABORTED" ||
    phase === "INSUFFICIENT" ||
    phase === "CONFIRM_FAILED"
  );
}

export function isFailurePhase(phase: Phase | null | undefined): boolean {
  return phase === "ABORTED" || phase === "INSUFFICIENT" || phase === "CONFIRM_FAILED";
}

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function presetShort(preset: string): string {
  if (preset === "NO_EVE") return "No Eve";
  if (preset === "EVE_FULL") return "Eve 100%";
  if (preset === "EVE_PARTIAL") return "Eve 35%";
  if (preset === "NOISY") return "Noise 6%";
  return preset;
}

/** Reduce per-frame table work: newest rows first, capped for rendering. */
export function visibleTraceRows(rows: TraceRow[] | undefined, revealed: number, limit = 70): TraceRow[] {
  if (!rows || revealed <= 0) return [];
  const end = Math.min(rows.length, Math.floor(revealed));
  const start = Math.max(0, end - limit);
  const out: TraceRow[] = [];
  for (let i = end - 1; i >= start; i--) out.push(rows[i]);
  return out;
}
