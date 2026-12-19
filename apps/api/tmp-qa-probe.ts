import {
  BLOCK_SIZE,
  DEFAULT_PHOTON_COUNT,
  MIN_USABLE_SECRET_BITS,
  QBER_THRESHOLD,
  SAMPLE_FRACTION,
  compareBlockParities,
  computeBlockParities,
  computeQber,
  createSeededRng,
  extractKeptBits,
  generateAlicePhotons,
  generateRandomBases,
  measurePhotons,
  removeSample,
  selectSampleIndices,
  simulateChannel,
} from "@qkd/bb84-engine";
import {
  deriveConfirmationTag,
  deriveFinalKey,
} from "@qkd/crypto";
import { PRESET_INFO } from "@qkd/protocol";

async function simulate(seed: string, preset: "NO_EVE" | "EVE_FULL" | "EVE_PARTIAL" | "NOISY") {
  const info = PRESET_INFO[preset];
  const n = DEFAULT_PHOTON_COUNT;
  const rngA = createSeededRng(`${seed}:a`);
  const rngCh = createSeededRng(`channel:${seed}`);
  const rngB = createSeededRng(`${seed}:b`);
  const alice = generateAlicePhotons(n, rngA);
  const ch = simulateChannel(alice.polarizations.map((polarization, index) => ({ index, polarization })), info, rngCh);
  const bobBases = generateRandomBases(n, rngB);
  const bobBits = measurePhotons(ch.received, bobBases, rngB);
  const matched = [] as number[];
  for (let i = 0; i < n; i++) if (alice.bases[i] === bobBases[i]) matched.push(i);
  const aS = matched.map((i) => alice.bits[i]);
  const bS = matched.map((i) => bobBits[i]);
  // note: selectSampleIndices uses shuffled positions, not shuffled bits
  const sampleIdx = selectSampleIndices(aS.length, SAMPLE_FRACTION, `${seed}:sample`);
  const q = computeQber(aS, bS, sampleIdx);
  if (q.qber >= QBER_THRESHOLD) return { preset, seed, decision: "ABORTED", qber: q.qber, sifted: aS.length, intercepted: ch.interceptedCount };
  const remA = removeSample(aS, sampleIdx);
  const remB = removeSample(bS, sampleIdx);
  const blocksA = computeBlockParities(remA, BLOCK_SIZE);
  const blocksB = computeBlockParities(remB, BLOCK_SIZE);
  const rec = compareBlockParities(blocksA, blocksB);
  const sufficient = rec.keptBitsCount >= 256 && rec.usableSecretBits >= MIN_USABLE_SECRET_BITS;
  if (!sufficient) return { preset, seed, decision: "INSUFFICIENT_DATA", qber: q.qber, sifted: aS.length, intercepted: ch.interceptedCount, kept: rec.keptBitsCount, usable: rec.usableSecretBits };
  const keptA = extractKeptBits(remA, blocksA, rec.keptBlocks);
  const keptB = extractKeptBits(remB, blocksB, rec.keptBlocks);
  const kA = await deriveFinalKey(keptA, seed);
  const kB = await deriveFinalKey(keptB, seed);
  const tA = await deriveConfirmationTag(kA, `transcript:${seed}`);
  const tB = await deriveConfirmationTag(kB, `transcript:${seed}`);
  return { preset, seed, decision: tA === tB ? "ACCEPTED" : "CONFIRMATION_FAILED", qber: q.qber, sifted: aS.length, intercepted: ch.interceptedCount, kept: rec.keptBitsCount, usable: rec.usableSecretBits, residual: keptA.reduce((sum, bit, i) => sum + (bit !== keptB[i] ? 1 : 0), 0) };
}

const counts: Record<string, Record<string, number>> = {};
const sample: Array<Record<string, unknown>> = [];
for (const preset of ["NO_EVE", "EVE_FULL", "EVE_PARTIAL", "NOISY"] as const) {
  counts[preset] = {};
  for (let i = 0; i < 60; i++) {
    const r = await simulate(`${preset}-${i}`, preset);
    counts[preset][r.decision] = (counts[preset][r.decision] ?? 0) + 1;
    if (preset === "EVE_PARTIAL" || preset === "NOISY" || i < 3) sample.push(r);
  }
}
console.log(JSON.stringify({ counts, sample }, null, 2));
