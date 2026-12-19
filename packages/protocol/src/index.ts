import { z } from "zod";

export const RoleSchema = z.enum(["ALICE", "BOB"]);
export type Role = z.infer<typeof RoleSchema>;

export const RoomStatusSchema = z.enum(["WAITING", "READY", "SIMULATING", "CHAT_ACTIVE", "CLOSED", "EXPIRED"]);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const RunDecisionSchema = z.enum([
  "PENDING",
  "ACCEPTED",
  "ABORTED",
  "INSUFFICIENT_DATA",
  "CONFIRMATION_FAILED",
]);
export type RunDecision = z.infer<typeof RunDecisionSchema>;

export const PresetSchema = z.enum(["NO_EVE", "EVE_FULL", "EVE_PARTIAL", "NOISY", "CUSTOM"]);
export type Preset = z.infer<typeof PresetSchema>;

const DisplayNameSchema = z
  .string()
  .trim()
  .min(2, "Display name must be at least 2 characters")
  .max(24, "Display name must be at most 24 characters")
  .regex(/^[\p{L}\p{N} _.-]+$/u, "Display name contains unsupported characters");

const PasswordSchema = z.string().min(6, "Password must be at least 6 characters").max(128, "Password too long");

export const CreateRoomSchema = z.object({
  displayName: DisplayNameSchema,
  password: PasswordSchema,
});
export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;

export const JoinRoomSchema = z.object({
  displayName: DisplayNameSchema,
  password: PasswordSchema,
});
export type JoinRoomInput = z.infer<typeof JoinRoomSchema>;

export const StartRunSchema = z.object({
  preset: z.enum(["NO_EVE", "EVE_FULL", "EVE_PARTIAL", "NOISY"]).optional(),
  photonCount: z.number().int().min(1024).max(4096).optional(),
});
export type StartRunInput = z.infer<typeof StartRunSchema>;

export interface RoomConfig {
  photonCount: number;
  eveEnabled: boolean;
  eveFraction: number;
  noiseRate: number;
  sampleSeed: string;
  sampleFraction: number;
  threshold: number;
  targetSiftedBits: number;
  blockSize: number;
  minUsableSecretBits: number;
}

export interface ParticipantInfo {
  id: string;
  role: Role;
  displayName: string;
  connected: boolean;
  joinedAt: string;
}

export interface RunSummary {
  id: string;
  runNumber: number;
  status: "RUNNING" | "COMPLETED";
  decision: RunDecision;
  preset: Preset;
  photonCount: number;
  eveEnabled: boolean;
  eveFraction: number;
  noiseRate: number;
  matchedCount: number | null;
  siftedCount: number | null;
  sampleSize: number | null;
  mismatches: number | null;
  qber: number | null;
  interceptedCount: number | null;
  keptBlockCount: number | null;
  discardedBlockCount: number | null;
  keptBitsCount: number | null;
  disclosedParityBits: number | null;
  usableSecretBits: number | null;
  finalKeyLength: number | null;
  fingerprint: string | null;
  failureReason: string | null;
  createdAt: string;
  endedAt: string | null;
}

export interface RoomSnapshot {
  id: string;
  status: RoomStatus;
  createdAt: string;
  expiresAt: string;
  participants: ParticipantInfo[];
  activeRunId: string | null;
  runs: RunSummary[];
  lastRoomsNote?: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  runId: string;
  senderId: string;
  clientSeq: number;
  iv: string;
  ciphertext: string;
  createdAt: string;
  delivered: boolean;
}

export interface ChannelPhoton {
  index: number;
  polarization: number;
}

export interface EveTraceEntry {
  index: number;
  eveBasis: 0 | 1;
  eveOutcome: 0 | 1;
  resentPolarization: number;
}

export interface ParityBlockWire {
  block: number;
  start: number;
  length: number;
  parity: 0 | 1;
}

export interface ConfirmInfo {
  fingerprint: string;
  tag: string;
}

/* ------------------------------ Client -> Server ------------------------------ */

const bitArray = z.array(z.union([z.literal(0), z.literal(1)])).max(4096);

export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sim.photons"),
    runId: z.string().min(1).max(80),
    photons: z
      .array(
        z.object({
          index: z.number().int().min(0).max(4095),
          polarization: z.number().int().refine((v) => v === 0 || v === 45 || v === 90 || v === 135, "Invalid polarization"),
        }),
      )
      .min(1)
      .max(4096),
  }),
  z.object({
    type: z.literal("sim.alice-bases"),
    runId: z.string().min(1).max(80),
    bases: bitArray.min(1),
  }),
  z.object({
    type: z.literal("sim.bob-bases"),
    runId: z.string().min(1).max(80),
    bases: bitArray.min(1),
  }),
  z.object({
    type: z.literal("sim.sample"),
    runId: z.string().min(1).max(80),
    bits: bitArray,
  }),
  z.object({
    type: z.literal("sim.parity"),
    runId: z.string().min(1).max(80),
    blocks: z
      .array(
        z.object({
          block: z.number().int().min(0).max(1024),
          start: z.number().int().min(0).max(4096),
          length: z.number().int().min(1).max(64),
          parity: z.union([z.literal(0), z.literal(1)]),
        }),
      )
      .max(1024),
  }),
  z.object({
    type: z.literal("key.confirm"),
    runId: z.string().min(1).max(80),
    fingerprint: z.string().regex(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/),
    tag: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  z.object({
    type: z.literal("chat.message"),
    runId: z.string().min(1).max(80),
    messageId: z.string().min(8).max(80),
    clientSeq: z.number().int().min(1).max(1_000_000),
    iv: z.string().min(8).max(40),
    ciphertext: z.string().min(16).max(32_000),
  }),
  z.object({
    type: z.literal("chat.ack"),
    messageId: z.string().min(8).max(80),
  }),
  z.object({ type: z.literal("ping") }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/* ------------------------------ Server -> Client ------------------------------ */

export type ServerMessage =
  | { type: "welcome"; room: RoomSnapshot; participantId: string; role: Role }
  | { type: "room.state"; room: RoomSnapshot }
  | { type: "run.started"; runId: string; config: RoomConfig; preset: Preset; runNumber: number; startedBy: string }
  | { type: "sim.channel"; runId: string; photons: ChannelPhoton[] }
  | { type: "sim.eveTrace"; runId: string; eveTrace: EveTraceEntry[]; interceptedCount: number; disturbedCount: number; noiseFlipped: number[]; disturbedIndices: number[] }
  | {
      type: "sim.sifted";
      runId: string;
      matchedIndices: number[];
      matchedCount: number;
      siftedCount: number;
      sampleIndices: number[];
      /**
       * Both bases are included after both sides committed so each browser can
       * render the same reconciled photon table. Bases are public reconciliation
       * data; raw bits and keys never appear here.
       */
      aliceBases: (0 | 1)[];
      bobBases: (0 | 1)[];
    }
  | { type: "sim.qber"; runId: string; sampleSize: number; mismatches: number; qber: number; threshold: number; decision: "ACCEPT" | "ABORT" }
  | {
      type: "sim.reconcile";
      runId: string;
      keptBlocks: number[];
      discardedBlocks: number[];
      disclosedParityBits: number;
      keptBitsCount: number;
      usableSecretBits: number;
      minUsableSecretBits: number;
      sufficient: boolean;
      /** Canonical public transcript used for HMAC key confirmation. */
      transcript: string;
    }
  | { type: "key.confirmed"; runId: string; fingerprint: string; confirmedBy: string[] }
  | { type: "run.finished"; runId: string; decision: RunDecision; failureReason: string | null }
  | { type: "chat.message"; message: ChatMessage }
  | { type: "chat.ack"; messageId: string; delivered: boolean }
  | { type: "chat.locked"; reason: string }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

/** Canonical associated data bound into every AES-GCM message. */
export function buildMessageAad(input: {
  roomId: string;
  runId: string;
  senderId: string;
  messageId: string;
  clientSeq: number;
}): string {
  return [
    "qkd-chat-network/v1/message",
    input.roomId,
    input.runId,
    input.senderId,
    input.messageId,
    String(input.clientSeq),
  ].join("|");
}

export const PRESET_INFO: Record<Exclude<Preset, "CUSTOM">, { label: string; description: string; eveEnabled: boolean; eveFraction: number; noiseRate: number }> = {
  NO_EVE: {
    label: "No Eve (ideal channel)",
    description: "Eve disabled, noiseless channel. QBER should stay at ~0%.",
    eveEnabled: false,
    eveFraction: 0,
    noiseRate: 0,
  },
  EVE_FULL: {
    label: "Eve active (full intercept-resend)",
    description: "Eve intercepts and resends every photon. Expected QBER on sifted bits is ~25% → abort.",
    eveEnabled: true,
    eveFraction: 1,
    noiseRate: 0,
  },
  EVE_PARTIAL: {
    label: "Partial Eve (35% interception)",
    description:
      "Eve intercepts about a third of photons. Finite runs vary: QBER may abort the run, or reconciliation may leave too few usable bits or residual errors that key confirmation catches — either way chat stays locked.",
    eveEnabled: true,
    eveFraction: 0.35,
    noiseRate: 0,
  },
  NOISY: {
    label: "Noisy channel (no Eve)",
    description:
      "No eavesdropper, but 6% channel noise lifts QBER to roughly 6% — below the 11% line, so the QBER check accepts. The simplified one-pass parity check misses blocks with an even number of flips, so the two sides can derive different keys; key confirmation then catches the mismatch and chat stays locked. Disturbance alone does not prove Eve is present.",
    eveEnabled: false,
    eveFraction: 0,
    noiseRate: 0.06,
  },
};
