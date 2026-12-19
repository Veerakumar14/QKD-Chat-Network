import { describe, expect, it } from "vitest";
import { photonFinalResult } from "./photon";
import { basisGlyph, buildTraceRows, stateLabel, visibleTraceRows, type BuildTraceInput } from "./trace";

const baseInput: BuildTraceInput = {
  role: "ALICE",
  aliceBits: [1, 0, 1, 0],
  aliceBases: [0, 1, 0, 1],
  alicePolarizations: [90, 135, 90, 135],
  bobBases: [0, 0, 0, 1],
  bobBits: [1, 1, 0, 1],
  receivedPolarizations: [90, 45, 90, 135],
  sifted: {
    matchedIndices: [0, 2, 3],
    sampleIndices: [2],
    aliceBases: [0, 1, 0, 1],
    bobBases: [0, 0, 0, 1],
  },
  eveTrace: [{ index: 1, eveBasis: 0, eveOutcome: 1, resentPolarization: 90 }],
  noiseFlipped: [2],
  disturbedIndices: [2],
  blockSize: 2,
};

describe("buildTraceRows", () => {
  it("builds Alice's local trace from public bases and her own bits only", () => {
    const rows = buildTraceRows(baseInput);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.sameBasis)).toEqual([true, false, true, true]);
    expect(rows.map((r) => r.ownBit)).toEqual([1, 0, 1, 0]);
    expect(rows.map((r) => r.ownBasis)).toEqual([0, 1, 0, 1]);
    expect(rows.map((r) => r.ownPolarization)).toEqual([90, 135, 90, 135]);
    expect(rows.map((r) => r.siftedPos)).toEqual([0, null, 1, 2]);
    // Block 0 holds the non-sampled sifted bits at positions 0 and 1; the sampled
    // position 2 is removed before reconciliation and belongs to no block.
    expect(rows.map((r) => r.block)).toEqual([0, null, 0, null]);
    // sampleIndices are positions within the sifted array, so sifted position 2 is photon index 3.
    expect(rows.map((r) => r.sampled)).toEqual([false, false, false, true]);
    expect(rows.map((r) => r.intercepted)).toEqual([false, true, false, false]);
    expect(rows.map((r) => r.noisy)).toEqual([false, false, true, false]);
    expect(rows.map((r) => r.disturbed)).toEqual([false, false, true, false]);
  });

  it("builds Bob's local trace with Bob's measured bits and received polarizations", () => {
    const rows = buildTraceRows({ ...baseInput, role: "BOB" });
    expect(rows.map((r) => r.ownBit)).toEqual([1, 1, 0, 1]);
    expect(rows.map((r) => r.ownBasis)).toEqual([0, 0, 0, 1]);
    expect(rows.map((r) => r.ownPolarization)).toEqual([90, 45, 90, 135]);
    expect(rows.map((r) => r.aliceBasis)).toEqual([0, 1, 0, 1]);
    expect(rows.map((r) => r.siftedPos)).toEqual([0, null, 1, 2]);
  });

  it("rejects malformed sifted basis arrays", () => {
    expect(() =>
      buildTraceRows({
        ...baseInput,
        sifted: { ...baseInput.sifted, bobBases: [0, 0] },
      }),
    ).toThrow(/Sifted bases/);
  });

  it("shifts reconciliation block numbers past removed QBER samples and matches kept/discarded blocks", () => {
    const rows = buildTraceRows({
      ...baseInput,
      aliceBits: [1, 0, 1, 1, 0, 1],
      aliceBases: [0, 0, 0, 0, 0, 0],
      alicePolarizations: [90, 0, 90, 90, 0, 90],
      bobBases: [0, 0, 0, 0, 0, 0],
      bobBits: [1, 0, 1, 1, 0, 1],
      receivedPolarizations: [90, 0, 90, 90, 0, 90],
      sifted: {
        matchedIndices: [0, 1, 2, 3, 4, 5],
        sampleIndices: [1, 4],
        aliceBases: [0, 0, 0, 0, 0, 0],
        bobBases: [0, 0, 0, 0, 0, 0],
      },
      eveTrace: [],
      noiseFlipped: [],
      disturbedIndices: [],
      blockSize: 2,
    });
    expect(rows.map((r) => r.sampled)).toEqual([false, true, false, false, true, false]);
    expect(rows.map((r) => r.block)).toEqual([0, null, 0, 1, null, 1]);
    const reconcile = {
      keptBlocks: [0],
      discardedBlocks: [1],
      disclosedParityBits: 2,
      keptBitsCount: 2,
      usableSecretBits: 0,
      minUsableSecretBits: 320,
      sufficient: false,
    };
    expect(rows.map((r) => photonFinalResult(r, reconcile).short)).toEqual([
      "Kept block",
      "QBER sample",
      "Kept block",
      "Parity mismatch",
      "QBER sample",
      "Parity mismatch",
    ]);
  });

  it("returns newest rows first and caps the rendered window", () => {
    const rows = buildTraceRows(baseInput);
    expect(visibleTraceRows(rows, 3, 2).map((r) => r.index)).toEqual([2, 1]);
    expect(visibleTraceRows(rows, 0, 2)).toEqual([]);
  });
});

describe("trace labels", () => {
  it("maps bases and bit outcomes to display glyphs and kets", () => {
    expect(basisGlyph(0)).toBe("+");
    expect(basisGlyph(1)).toBe("×");
    expect(stateLabel(0, 0)).toBe("|0⟩");
    expect(stateLabel(1, 0)).toBe("|1⟩");
    expect(stateLabel(0, 1)).toBe("|+⟩");
    expect(stateLabel(1, 1)).toBe("|−⟩");
  });
});
