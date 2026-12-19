import { describe, expect, it } from "vitest";
import {
  bitsToBytes,
  decryptMessage,
  deriveConfirmationTag,
  deriveDirectionalKeys,
  deriveFinalKey,
  encryptMessage,
  keyFingerprint,
  randomBytes,
} from "../src/index";
import type { Bit } from "@qkd/bb84-engine";

function pseudoBits(n: number, seed = 1): Bit[] {
  const out: Bit[] = [];
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out.push(((x >> 16) & 1) as Bit);
  }
  return out;
}

describe("final key derivation", () => {
  it("always returns exactly 256 bits (32 bytes) from identical kept bits", async () => {
    const bits = pseudoBits(460, 7);
    const a = await deriveFinalKey(bits, "run-1");
    const b = await deriveFinalKey(bits, "run-1");
    expect(a).toHaveLength(32);
    expect(b).toHaveLength(32);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("different kept bits or different runs give different keys", async () => {
    const a = await deriveFinalKey(pseudoBits(460, 1), "run-1");
    const b = await deriveFinalKey(pseudoBits(460, 2), "run-1");
    const c = await deriveFinalKey(pseudoBits(460, 1), "run-2");
    expect(Array.from(a)).not.toEqual(Array.from(b));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it("refuses fewer than 256 secret bits instead of padding a short key", async () => {
    await expect(deriveFinalKey(pseudoBits(255), "run-1")).rejects.toThrow(/Insufficient/);
  });

  it("bitsToBytes packs MSB first", () => {
    expect(Array.from(bitsToBytes([1, 0, 0, 0, 0, 0, 0, 1]))).toEqual([0x81]);
  });

  it("fingerprint is derived from the key, not a checksum of digits", async () => {
    const k1 = await deriveFinalKey(pseudoBits(400, 3), "r");
    const k2 = await deriveFinalKey(pseudoBits(400, 4), "r");
    const f1 = await keyFingerprint(k1);
    expect(f1).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(f1).not.toBe(await keyFingerprint(k2));
  });
});

describe("AES-256-GCM messaging", () => {
  it("round-trips and uses unique nonces", async () => {
    const key = randomBytes(32);
    const aad = "room|run|sender|msg|1";
    const m1 = await encryptMessage(key, "hello Bob", aad);
    const m2 = await encryptMessage(key, "hello Bob", aad);
    expect(m1.iv).not.toBe(m2.iv);
    expect(m1.ciphertext).not.toBe(m2.ciphertext);
    expect(await decryptMessage(key, m1, aad)).toBe("hello Bob");
  });

  it("rejects tampered ciphertext and modified AAD", async () => {
    const key = randomBytes(32);
    const aad = "room|run|sender|msg|1";
    const m = await encryptMessage(key, "secret", aad);
    const raw = Buffer.from(m.ciphertext, "base64");
    raw[0] ^= 0x01;
    await expect(decryptMessage(key, { ...m, ciphertext: raw.toString("base64") }, aad)).rejects.toThrow();
    await expect(decryptMessage(key, m, aad.replace("msg", "other"))).rejects.toThrow();
  });

  it("directional keys are independent and decrypt cross-party", async () => {
    const finalKey = randomBytes(32);
    const { aliceToBob, bobToAlice } = await deriveDirectionalKeys(finalKey, "run-x");
    expect(Array.from(aliceToBob)).not.toEqual(Array.from(bobToAlice));
    const payload = await encryptMessage(aliceToBob, "hi", "aad");
    expect(await decryptMessage(aliceToBob, payload, "aad")).toBe("hi");
    await expect(decryptMessage(bobToAlice, payload, "aad")).rejects.toThrow();
  });

  it("confirmation tags match for the same key/transcript and differ otherwise", async () => {
    const key = randomBytes(32);
    const t1 = await deriveConfirmationTag(key, "transcript");
    const t2 = await deriveConfirmationTag(key, "transcript");
    const t3 = await deriveConfirmationTag(key, "other-transcript");
    expect(t1).toBe(t2);
    expect(t1).not.toBe(t3);
  });
});
