import { describe, expect, it } from "vitest";
import {
  BLOCK_SIZE,
  DEFAULT_PHOTON_COUNT,
  FINAL_KEY_BITS,
  MIN_USABLE_SECRET_BITS,
  QBER_THRESHOLD,
  SAMPLE_FRACTION,
  TARGET_SIFTED_BITS,
  buildTranscript,
  compareBlockParities,
  computeBlockParities,
  computeQber,
  createSeededRng,
  decodePolarization,
  encodePolarization,
  extractKeptBits,
  generateAlicePhotons,
  generateRandomBases,
  measurePhotons,
  removeSample,
  selectSampleIndices,
  simulateChannel,
  sift,
  type Bit,
  type Basis,
} from "../src/index";

function run(seed: string, config: { eveEnabled: boolean; eveFraction: number; noiseRate: number }, photonCount = DEFAULT_PHOTON_COUNT) {
  const rngA = createSeededRng(`${seed}:alice`);
  const rngCh = createSeededRng(`${seed}:channel`);
  const rngEve = createSeededRng(`${seed}:eve`);
  const rngB = createSeededRng(`${seed}:bob`);
  void rngEve;
  const alice = generateAlicePhotons(photonCount, rngA);
  const received = simulateChannel(
    alice.polarizations.map((polarization, index) => ({ index, polarization })),
    config,
    rngCh,
  );
  const bobBases = generateRandomBases(photonCount, rngB);
  const bobBits = measurePhotons(received.received, bobBases, rngB);
  const siftRes = sift(alice.bases, bobBases, alice.bits, bobBits);
  const sampleIndices = selectSampleIndices(siftRes.aliceSifted.length, SAMPLE_FRACTION, `${seed}:sample`);
  const qber = computeQber(siftRes.aliceSifted, siftRes.bobSifted, sampleIndices);
  return { alice, bobBases, bobBits, received, siftRes, sampleIndices, qber };
}

describe("encoding", () => {
  it("round-trips all four BB84 states", () => {
    const states: Array<[Bit, Basis]> = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ];
    const angles = states.map(([b, basis]) => encodePolarization(b, basis));
    expect(angles).toEqual([0, 90, 45, 135]);
    states.forEach(([bit, basis], i) => {
      expect(decodePolarization(angles[i])).toEqual({ bit, basis });
    });
  });
});

describe("BB84 statistics", () => {
  it("ideal channel without Eve gives QBER 0 and ~50% sifting", () => {
    const r = run("ideal", { eveEnabled: false, eveFraction: 0, noiseRate: 0 });
    expect(r.qber.mismatches).toBe(0);
    expect(r.qber.qber).toBe(0);
    expect(r.siftRes.aliceSifted.length).toBeGreaterThan(TARGET_SIFTED_BITS);
    expect(r.received.eveTrace).toHaveLength(0);
    expect(r.received.interceptedCount).toBe(0);
  });

  it("full intercept-resend Eve trends toward ~25% QBER on sifted bits", () => {
    let mismatches = 0;
    let total = 0;
    for (let k = 0; k < 20; k++) {
      const r = run(`eve-${k}`, { eveEnabled: true, eveFraction: 1, noiseRate: 0 }, 2000);
      expect(r.siftRes.aliceSifted.length).toBeGreaterThan(700);
      expect(r.received.interceptedCount).toBe(2000);
      for (let i = 0; i < r.siftRes.aliceSifted.length; i++) {
        if (r.siftRes.aliceSifted[i] !== r.siftRes.bobSifted[i]) mismatches++;
        total++;
      }
    }
    const rate = mismatches / total;
    expect(rate).toBeGreaterThan(0.22);
    expect(rate).toBeLessThan(0.28);
  });

  it("partial Eve gives QBER between clean and full interception", () => {
    let full = 0;
    let low = 0;
    for (let k = 0; k < 12; k++) {
      const a = run(`partial-${k}`, { eveEnabled: true, eveFraction: 0.35, noiseRate: 0 }, 3000);
      const b = run(`partial-full-${k}`, { eveEnabled: true, eveFraction: 1, noiseRate: 0 }, 3000);
      low += a.qber.qber;
      full += b.qber.qber;
    }
    expect(low / 12).toBeGreaterThan(0.02);
    expect(low / 12).toBeLessThan(full / 12);
  });

  it("noisy channel without Eve can raise QBER, demonstrating disturbance is not proof of Eve", () => {
    const rates: number[] = [];
    for (let k = 0; k < 10; k++) {
      rates.push(run(`noise-${k}`, { eveEnabled: false, eveFraction: 0, noiseRate: 0.06 }, 2000).qber.qber);
    }
    const avg = rates.reduce((a, b) => a + b, 0) / rates.length;
    expect(avg).toBeGreaterThan(0.03); // clearly non-zero with Eve absent
    expect(avg).toBeLessThan(QBER_THRESHOLD); // 6% noise stays under the 11% line
  });

  it("rejecting a clean run is impossible with zero noise; Eve run aborts above threshold", () => {
    const clean = run("clean-decision", { eveEnabled: false, eveFraction: 0, noiseRate: 0 });
    expect(clean.qber.qber).toBeLessThan(QBER_THRESHOLD);
    const attacked = run("attacked-decision", { eveEnabled: true, eveFraction: 1, noiseRate: 0 });
    expect(attacked.qber.qber).toBeGreaterThanOrEqual(QBER_THRESHOLD);
  });
});

describe("sampling and sifting", () => {
  it("selects the same public sample for both parties, sorted and unique", () => {
    const a = selectSampleIndices(500, 0.1, "seed-x");
    const b = selectSampleIndices(500, 0.1, "seed-x");
    expect(a).toEqual(b);
    expect(a).toHaveLength(50);
    expect(new Set(a).size).toBe(50);
    expect([...a].sort((x, y) => x - y)).toEqual(a);
  });

  it("sampled positions are removed before reconciliation", () => {
    const sifted: Bit[] = [1, 0, 1, 1, 0, 0, 1, 0, 1, 0];
    const rest = removeSample(sifted, [1, 4, 7]);
    // removed zeroes at positions 1, 4 and 7 -> indices 0,2,3,5,6,8,9 remain
    expect(rest).toEqual([1, 1, 1, 0, 1, 1, 0]);
  });
});

describe("reconciliation and key material", () => {
  it("discards blocks whose parity differs, keeps matching blocks", () => {
    const rng = createSeededRng("reconcile");
    const bitsA: Bit[] = new Array(80);
    for (let i = 0; i < 80; i++) bitsA[i] = rng.bit();
    const bitsB = bitsA.slice();
    bitsB[9] = bitsB[9] === 0 ? 1 : 0; // single error in block 1 (8..15)
    const blocksA = computeBlockParities(bitsA, BLOCK_SIZE);
    const blocksB = computeBlockParities(bitsB, BLOCK_SIZE);
    const rec = compareBlockParities(blocksA, blocksB);
    expect(rec.discardedBlocks).toEqual([1]);
    expect(rec.keptBlocks).not.toContain(1);
    expect(rec.keptBitsCount).toBe(72);
    expect(rec.disclosedParityBits).toBe(10);
    expect(rec.usableSecretBits).toBe(62);
    const keptA = extractKeptBits(bitsA, blocksA, rec.keptBlocks);
    const keptB = extractKeptBits(bitsB, blocksB, rec.keptBlocks);
    expect(keptA).toEqual(keptB);
    expect(keptA).toHaveLength(72);
  });

  it("clean 512+ sifted run retains enough secret material for an exactly 256-bit key", () => {
    const r = run("sufficient", { eveEnabled: false, eveFraction: 0, noiseRate: 0 });
    expect(r.siftRes.aliceSifted.length).toBeGreaterThanOrEqual(TARGET_SIFTED_BITS);
    const remainingA = removeSample(r.siftRes.aliceSifted, r.sampleIndices);
    const remainingB = removeSample(r.siftRes.bobSifted, r.sampleIndices);
    const blocksA = computeBlockParities(remainingA, BLOCK_SIZE);
    const blocksB = computeBlockParities(remainingB, BLOCK_SIZE);
    const rec = compareBlockParities(blocksA, blocksB);
    expect(rec.discardedBlocks).toHaveLength(0);
    expect(rec.usableSecretBits).toBeGreaterThanOrEqual(MIN_USABLE_SECRET_BITS);
    const keptA = extractKeptBits(remainingA, blocksA, rec.keptBlocks);
    const keptB = extractKeptBits(remainingB, blocksB, rec.keptBlocks);
    expect(keptA).toEqual(keptB);
    expect(FINAL_KEY_BITS).toBe(256);
    const sampleBitsAlice = r.sampleIndices.map((i) => r.siftRes.aliceSifted[i]);
    const sampleBitsBob = r.sampleIndices.map((i) => r.siftRes.bobSifted[i]);
    const transcriptA = buildTranscript({
      roomId: "room",
      runId: "run",
      matchedCount: r.siftRes.matchedIndices.length,
      sampleIndices: r.sampleIndices,
      sampleBitsAlice,
      sampleBitsBob,
      keptBlocks: rec.keptBlocks,
      discardedBlocks: rec.discardedBlocks,
      qber: r.qber.qber,
    });
    expect(transcriptA).toContain("qkd-chat-network/v1");
  });
});
