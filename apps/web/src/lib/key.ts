import { bytesToHex } from "@qkd/crypto";

export interface KeyMaterial {
  runId: string;
  runNumber: number;
  role: "ALICE" | "BOB";
  /** 32-byte final key copy. Held only in React state after confirmation; never sent. */
  key: Uint8Array;
  fingerprint: string;
  confirmedBy?: string[];
}

export function keyToBinary(key: Uint8Array): string {
  let out = "";
  for (const b of key) out += b.toString(2).padStart(8, "0");
  return out;
}

export function keyToHex(key: Uint8Array): string {
  return bytesToHex(key).toUpperCase();
}

/** Group a key string into readable clusters for display (raw copy keeps no spaces). */
export function groupKey(value: string, chunk: number): string {
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += chunk) parts.push(value.slice(i, i + chunk));
  return parts.join(" ");
}

/** Split a 256-bit binary string into evenly sized chunks for display. */
export function groupKeyBits(bits: string, groups = 8): string[] {
  const size = Math.ceil(bits.length / groups);
  const out: string[] = [];
  for (let i = 0; i < bits.length; i += size) out.push(bits.slice(i, i + size));
  return out;
}
