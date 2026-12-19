/**
 * @qkd/crypto — Web Crypto API (AES-256-GCM, HKDF, HMAC, SHA-256).
 * Works in browsers and Node 20+ via globalThis.crypto.subtle.
 */
import type { Bit } from "@qkd/bb84-engine";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("Web Crypto API is unavailable");
  return s;
}

export function utf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-fA-F]/.test(hex)) throw new Error("Invalid hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** Pack bits MSB-first into bytes (zero padded at the tail). */
export function bitsToBytes(bits: Bit[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7);
  }
  return out;
}

function bytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === "string" ? utf8(data) : data;
  return new Uint8Array(await subtle().digest("SHA-256", bytesToArrayBuffer(bytes)));
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  return bytesToHex(await sha256(data));
}

/**
 * Privacy amplification / final key derivation (educational simplification).
 * Requires at least 256 bits of packed input material; output is ALWAYS 32 bytes (256 bits).
 * HKDF is used as a labelled KDF in this demo, not as a formal leftover-hash proof.
 */
export async function deriveFinalKey(keptBits: Bit[], runId: string): Promise<Uint8Array> {
  if (keptBits.length < 256) throw new Error("Insufficient secret material for a 256-bit key");
  const ikm = bitsToBytes(keptBits);
  const base = await subtle().importKey("raw", bytesToArrayBuffer(ikm), "HKDF", false, ["deriveBits"]);
  const bits = await subtle().deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: bytesToArrayBuffer(utf8(`qkd-chat-network/v1/salt/${runId}`)),
      info: bytesToArrayBuffer(utf8("final-key-256")),
    },
    base,
    256,
  );
  const key = new Uint8Array(bits);
  if (key.length !== 32) throw new Error("Final key must be exactly 32 bytes");
  return key;
}

export async function keyFingerprint(key: Uint8Array): Promise<string> {
  if (key.length !== 32) throw new Error("Key must be 32 bytes");
  const hash = await sha256(key);
  const hex = bytesToHex(hash.subarray(0, 8)).toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

export interface DirectionalKeys {
  aliceToBob: Uint8Array;
  bobToAlice: Uint8Array;
}

/** Derive independent 256-bit directional AES keys from the final 256-bit key. */
export async function deriveDirectionalKeys(finalKey: Uint8Array, runId: string): Promise<DirectionalKeys> {
  if (finalKey.length !== 32) throw new Error("Key must be 32 bytes");
  const base = await subtle().importKey("raw", bytesToArrayBuffer(finalKey), "HKDF", false, ["deriveBits"]);
  const derive = async (info: string) =>
    new Uint8Array(
      await subtle().deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: bytesToArrayBuffer(utf8(`qkd-chat-network/v1/direction/${runId}`)),
          info: bytesToArrayBuffer(utf8(info)),
        },
        base,
        256,
      ),
    );
  return {
    aliceToBob: await derive("alice-to-bob"),
    bobToAlice: await derive("bob-to-alice"),
  };
}

async function hmacKey(keyBytes: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey("raw", bytesToArrayBuffer(keyBytes), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

/** Key-confirmation tag over the public transcript; raw key is never transmitted. */
export async function deriveConfirmationTag(finalKey: Uint8Array, transcript: string): Promise<string> {
  if (finalKey.length !== 32) throw new Error("Key must be 32 bytes");
  const hkdf = await subtle().importKey("raw", bytesToArrayBuffer(finalKey), "HKDF", false, ["deriveBits"]);
  const confirmKey = new Uint8Array(
    await subtle().deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: bytesToArrayBuffer(utf8("qkd-chat-network/v1/confirm")),
        info: bytesToArrayBuffer(utf8("key-confirmation")),
      },
      hkdf,
      256,
    ),
  );
  const key = await hmacKey(confirmKey);
  const sig = new Uint8Array(await subtle().sign("HMAC", key, bytesToArrayBuffer(utf8(transcript))));
  return bytesToHex(sig);
}

export interface EncryptedPayload {
  iv: string; // base64 12 bytes
  ciphertext: string; // base64 ciphertext || 16-byte GCM tag
}

/** AES-256-GCM with a fresh 96-bit nonce and authenticated associated data. */
export async function encryptMessage(key: Uint8Array, plaintext: string, aad: string): Promise<EncryptedPayload> {
  if (key.length !== 32) throw new Error("AES-256-GCM requires a 32-byte key");
  const iv = randomBytes(12);
  const cryptoKey = await subtle().importKey("raw", bytesToArrayBuffer(key), "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await subtle().encrypt(
      { name: "AES-GCM", iv: bytesToArrayBuffer(iv), additionalData: bytesToArrayBuffer(utf8(aad)), tagLength: 128 },
      cryptoKey,
      bytesToArrayBuffer(utf8(plaintext)),
    ),
  );
  return { iv: bytesToBase64(iv), ciphertext: bytesToBase64(cipher) };
}

/** Throws if the key, IV, AAD or ciphertext/tag was modified. */
export async function decryptMessage(key: Uint8Array, payload: EncryptedPayload, aad: string): Promise<string> {
  if (key.length !== 32) throw new Error("AES-256-GCM requires a 32-byte key");
  const iv = base64ToBytes(payload.iv);
  if (iv.length !== 12) throw new Error("Invalid nonce length");
  const cipher = base64ToBytes(payload.ciphertext);
  if (cipher.length < 16) throw new Error("Invalid ciphertext");
  const cryptoKey = await subtle().importKey("raw", bytesToArrayBuffer(key), "AES-GCM", false, ["decrypt"]);
  const plain = await subtle().decrypt(
    { name: "AES-GCM", iv: bytesToArrayBuffer(iv), additionalData: bytesToArrayBuffer(utf8(aad)), tagLength: 128 },
    cryptoKey,
    bytesToArrayBuffer(cipher),
  );
  return decoder.decode(plain);
}
