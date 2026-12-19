/**
 * @qkd/bb84-engine
 * Pure, environment-agnostic educational BB84 + Eve + reconciliation engine.
 * No DOM, Node or storage APIs are used here so the same module runs in the
 * browser and on the server. The channel is a classical simulation.
 */

export type Bit = 0 | 1;
export type Basis = 0 | 1; // 0 = rectilinear (+), 1 = diagonal (×)
export type Polarization = 0 | 45 | 90 | 135;

export interface Rng {
  next(): number;
  int(maxExclusive: number): number;
  bit(): Bit;
}

export interface AlicePhotons {
  bits: Bit[];
  bases: Basis[];
  /** Encoded polarization angle per photon; only this leaves Alice's device. */
  polarizations: Polarization[];
}

export interface WirePhoton {
  index: number;
  polarization: number;
}

export interface ChannelConfig {
  eveEnabled: boolean;
  /** Fraction of photons Eve intercepts/resends, 0..1. */
  eveFraction: number;
  /** Classical channel bit-flip probability per photon, 0..1. */
  noiseRate: number;
}

export interface EveInterception {
  index: number;
  eveBasis: Basis;
  eveOutcome: Bit;
  resentPolarization: Polarization;
}

export interface ChannelResult {
  received: WirePhoton[];
  eveTrace: EveInterception[];
  interceptedIndices: number[];
  noiseFlipped: number[];
  disturbedIndices: number[];
  interceptedCount: number;
  disturbedCount: number;
}

export interface SiftResult {
  matchedIndices: number[];
  aliceSifted: Bit[];
  bobSifted: Bit[];
}

export interface QberResult {
  sampleSize: number;
  mismatches: number;
  qber: number;
}

export interface ParityBlock {
  block: number;
  start: number;
  length: number;
  parity: Bit;
}

export interface ReconcileResult {
  keptBlocks: number[];
  discardedBlocks: number[];
  disclosedParityBits: number;
  keptBitsCount: number;
  usableSecretBits: number;
}

export interface TranscriptInput {
  roomId: string;
  runId: string;
  matchedCount: number;
  sampleIndices: number[];
  sampleBitsAlice: Bit[];
  sampleBitsBob: Bit[];
  keptBlocks: number[];
  discardedBlocks: number[];
  qber: number;
}

export const SAMPLE_FRACTION = 0.1;
export const QBER_THRESHOLD = 0.11;
export const TARGET_SIFTED_BITS = 512;
export const DEFAULT_PHOTON_COUNT = 1400;
export const MIN_PHOTONS = 512;
export const MAX_PHOTONS = 4096;
export const BLOCK_SIZE = 8;
export const FINAL_KEY_BITS = 256;
export const MIN_USABLE_SECRET_BITS = 320;

export function encodePolarization(bit: Bit, basis: Basis): Polarization {
  if (basis === 0) return bit === 0 ? 0 : 90;
  return bit === 0 ? 45 : 135;
}

export function decodePolarization(polarization: number): { bit: Bit; basis: Basis } {
  const p = ((polarization % 180) + 180) % 180;
  if (p === 0) return { bit: 0, basis: 0 };
  if (p === 90) return { bit: 1, basis: 0 };
  if (p === 45) return { bit: 0, basis: 1 };
  if (p === 135) return { bit: 1, basis: 1 };
  throw new Error(`Invalid polarization: ${polarization}`);
}

/** Deterministic RNG for tests and public sampling. */
export function createSeededRng(seed: string | number): Rng {
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (maxExclusive: number) => Math.floor(next() * maxExclusive),
    bit: () => (next() < 0.5 ? 0 : 1),
  };
}

/** Cryptographic RNG using Web Crypto (available in browsers and Node 20+). */
export function createSystemRng(): Rng {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) throw new Error("Secure random source unavailable");
  const next = () => {
    const a = new Uint32Array(1);
    c.getRandomValues(a);
    return a[0] / 4294967296;
  };
  return {
    next,
    int: (maxExclusive: number) => {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) throw new Error("Invalid range");
      // Rejection sampling keeps distribution uniform.
      const limit = Math.floor(4294967296 / maxExclusive) * maxExclusive;
      const a = new Uint32Array(1);
      let v = 0;
      do {
        c.getRandomValues(a);
        v = a[0];
      } while (v >= limit);
      return v % maxExclusive;
    },
    bit: () => {
      const a = new Uint8Array(1);
      c.getRandomValues(a);
      return (a[0] & 1) as Bit;
    },
  };
}

/** Alice's local preparation: random bits and random bases, encoded as polarizations. */
export function generateAlicePhotons(photonCount: number, rng: Rng): AlicePhotons {
  if (!Number.isInteger(photonCount) || photonCount < 1 || photonCount > 100_000) {
    throw new Error("photonCount out of range");
  }
  const bits: Bit[] = new Array(photonCount);
  const bases: Basis[] = new Array(photonCount);
  const polarizations: Polarization[] = new Array(photonCount);
  for (let i = 0; i < photonCount; i++) {
    const bit = rng.bit();
    const basis = rng.bit();
    bits[i] = bit;
    bases[i] = basis;
    polarizations[i] = encodePolarization(bit, basis);
  }
  return { bits, bases, polarizations };
}

export function generateRandomBases(count: number, rng: Rng): Basis[] {
  if (!Number.isInteger(count) || count < 1) throw new Error("count out of range");
  const bases: Basis[] = new Array(count);
  for (let i = 0; i < count; i++) bases[i] = rng.bit();
  return bases;
}

/**
 * Simulated quantum channel. Optionally Eve intercepts a fraction of photons:
 * she measures in a randomly chosen basis and resends the state she measured.
 * Optional classical noise flips a bit while keeping the photon's basis.
 */
export function simulateChannel(photons: WirePhoton[], config: ChannelConfig, rng: Rng): ChannelResult {
  const eveFraction = config.eveEnabled ? Math.min(1, Math.max(0, config.eveFraction)) : 0;
  const noiseRate = Math.min(1, Math.max(0, config.noiseRate));
  const received: WirePhoton[] = [];
  const eveTrace: EveInterception[] = [];
  const interceptedIndices: number[] = [];
  const noiseFlipped: number[] = [];
  const disturbedIndices: number[] = [];

  for (const photon of photons) {
    const original = decodePolarization(photon.polarization);
    let polarization: number = photon.polarization;
    let intercepted = false;

    if (config.eveEnabled && eveFraction > 0 && rng.next() < eveFraction) {
      intercepted = true;
      const eveBasis = rng.bit();
      // Eve measures: correct result only when her basis matches the photon basis.
      const eveOutcome: Bit = eveBasis === original.basis ? original.bit : rng.bit();
      const resent = encodePolarization(eveOutcome, eveBasis);
      polarization = resent;
      eveTrace.push({ index: photon.index, eveBasis, eveOutcome, resentPolarization: resent });
      interceptedIndices.push(photon.index);
    }

    if (noiseRate > 0 && rng.next() < noiseRate) {
      const cur = decodePolarization(polarization);
      const flipped: Bit = cur.bit === 0 ? 1 : 0;
      polarization = encodePolarization(flipped, cur.basis);
      noiseFlipped.push(photon.index);
    }

    if (polarization !== photon.polarization) disturbedIndices.push(photon.index);
    received.push({ index: photon.index, polarization });
    void intercepted;
  }

  return {
    received,
    eveTrace,
    interceptedIndices,
    noiseFlipped,
    disturbedIndices,
    interceptedCount: interceptedIndices.length,
    disturbedCount: disturbedIndices.length,
  };
}

/** Bob's local measurement using his independently chosen bases. */
export function measurePhotons(received: WirePhoton[], bobBases: Basis[], rng: Rng): Bit[] {
  if (received.length !== bobBases.length) throw new Error("Photon and basis counts differ");
  const bits: Bit[] = new Array(received.length);
  for (let i = 0; i < received.length; i++) {
    const state = decodePolarization(received[i].polarization);
    bits[i] = state.basis === bobBases[i] ? state.bit : rng.bit();
  }
  return bits;
}

/** Public basis reconciliation: only positions where both used the same basis survive. */
export function sift(aliceBases: Basis[], bobBases: Basis[], aliceBits: Bit[], bobBits: Bit[]): SiftResult {
  const n = aliceBases.length;
  if (bobBases.length !== n || aliceBits.length !== n || bobBits.length !== n) {
    throw new Error("Input lengths differ");
  }
  const matchedIndices: number[] = [];
  const aliceSifted: Bit[] = [];
  const bobSifted: Bit[] = [];
  for (let i = 0; i < n; i++) {
    if (aliceBases[i] === bobBases[i]) {
      matchedIndices.push(i);
      aliceSifted.push(aliceBits[i]);
      bobSifted.push(bobBits[i]);
    }
  }
  return { matchedIndices, aliceSifted, bobSifted };
}

/** Publicly seeded random sample of sifted positions for QBER estimation. */
export function selectSampleIndices(siftedCount: number, sampleFraction: number, seed: string): number[] {
  if (siftedCount <= 0) return [];
  const fraction = Math.min(1, Math.max(0, sampleFraction));
  const count = Math.min(siftedCount, Math.max(fraction > 0 ? 1 : 0, Math.ceil(siftedCount * fraction)));
  const indices = Array.from({ length: siftedCount }, (_, i) => i);
  const rng = createSeededRng(`sample:${seed}`);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, count).sort((a, b) => a - b);
}

export function computeQber(aliceSifted: Bit[], bobSifted: Bit[], sampleIndices: number[]): QberResult {
  if (aliceSifted.length !== bobSifted.length) throw new Error("Sifted lengths differ");
  let mismatches = 0;
  for (const idx of sampleIndices) {
    if (idx < 0 || idx >= aliceSifted.length) throw new Error("Sample index out of range");
    if (aliceSifted[idx] !== bobSifted[idx]) mismatches++;
  }
  const sampleSize = sampleIndices.length;
  return { sampleSize, mismatches, qber: sampleSize === 0 ? 1 : mismatches / sampleSize };
}

export function xorBit(a: Bit, b: Bit): Bit {
  return ((a ^ b) & 1) as Bit;
}

/** Simplified educational reconciliation: publish one parity per block. */
export function computeBlockParities(bits: Bit[], blockSize: number): ParityBlock[] {
  if (!Number.isInteger(blockSize) || blockSize < 2) throw new Error("blockSize must be >= 2");
  const blocks: ParityBlock[] = [];
  for (let start = 0, block = 0; start < bits.length; start += blockSize, block++) {
    const length = Math.min(blockSize, bits.length - start);
    let parity: Bit = 0;
    for (let i = start; i < start + length; i++) parity = xorBit(parity, bits[i]);
    blocks.push({ block, start, length, parity });
  }
  return blocks;
}

/**
 * Blocks whose parities agree are kept; blocks whose parities differ are
 * sacrificed entirely (educational simplification instead of full Cascade).
 */
export function compareBlockParities(aliceBlocks: ParityBlock[], bobBlocks: ParityBlock[]): ReconcileResult {
  if (aliceBlocks.length !== bobBlocks.length) throw new Error("Block counts differ");
  const keptBlocks: number[] = [];
  const discardedBlocks: number[] = [];
  let keptBitsCount = 0;
  for (let i = 0; i < aliceBlocks.length; i++) {
    const a = aliceBlocks[i];
    const b = bobBlocks[i];
    if (a.block !== b.block || a.start !== b.start || a.length !== b.length) {
      throw new Error("Block layout mismatch");
    }
    if (a.parity === b.parity) {
      keptBlocks.push(a.block);
      keptBitsCount += a.length;
    } else {
      discardedBlocks.push(a.block);
    }
  }
  const disclosedParityBits = aliceBlocks.length;
  return {
    keptBlocks,
    discardedBlocks,
    disclosedParityBits,
    keptBitsCount,
    usableSecretBits: keptBitsCount - disclosedParityBits,
  };
}

/** Remove sampled positions from a sifted array, preserving order. */
export function removeSample(sifted: Bit[], sampleIndices: number[]): Bit[] {
  const sampled = new Set(sampleIndices);
  const out: Bit[] = [];
  for (let i = 0; i < sifted.length; i++) if (!sampled.has(i)) out.push(sifted[i]);
  return out;
}

/** Concatenate the bits belonging to kept blocks. */
export function extractKeptBits(remainingBits: Bit[], blocks: ParityBlock[], keptBlocks: number[]): Bit[] {
  const keep = new Set(keptBlocks);
  const out: Bit[] = [];
  for (const block of blocks) {
    if (!keep.has(block.block)) continue;
    for (let i = block.start; i < block.start + block.length; i++) out.push(remainingBits[i]);
  }
  return out;
}

export function bitsToHex(bits: Bit[]): string {
  return bits.join("");
}

export function buildTranscript(input: TranscriptInput): string {
  return [
    "qkd-chat-network/v1",
    input.roomId,
    input.runId,
    `matched:${input.matchedCount}`,
    `sample:${input.sampleIndices.join(",")}`,
    `aliceSample:${input.sampleBitsAlice.join("")}`,
    `bobSample:${input.sampleBitsBob.join("")}`,
    `kept:${input.keptBlocks.join(",")}`,
    `discarded:${input.discardedBlocks.join(",")}`,
    `qber:${input.qber.toFixed(6)}`,
  ].join("|");
}

/** Convenience summary for bars/comparison UI. */
export function qberBand(qber: number): "clean" | "elevated" | "abort" {
  if (qber >= QBER_THRESHOLD) return "abort";
  if (qber >= 0.02) return "elevated";
  return "clean";
}
