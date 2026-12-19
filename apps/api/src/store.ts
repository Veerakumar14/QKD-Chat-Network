import type { Preset, Role, RoomConfig, RoomStatus, RunDecision, RunSummary } from "@qkd/protocol";

export interface RoomRecord {
  id: string;
  passwordHash: string;
  status: RoomStatus;
  createdAt: string;
  expiresAt: string;
}

export interface ParticipantRecord {
  id: string;
  roomId: string;
  role: Role;
  displayName: string;
  tokenHash: string;
  connected: boolean;
  joinedAt: string;
}

export interface RunRecord {
  id: string;
  roomId: string;
  runNumber: number;
  preset: Preset;
  status: "RUNNING" | "COMPLETED";
  decision: RunDecision;
  config: RoomConfig;
  createdBy: string;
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

export interface MessageRecord {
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

export type RunPatch = Partial<
  Pick<
    RunRecord,
    | "status"
    | "decision"
    | "matchedCount"
    | "siftedCount"
    | "sampleSize"
    | "mismatches"
    | "qber"
    | "interceptedCount"
    | "keptBlockCount"
    | "discardedBlockCount"
    | "keptBitsCount"
    | "disclosedParityBits"
    | "usableSecretBits"
    | "finalKeyLength"
    | "fingerprint"
    | "failureReason"
    | "endedAt"
  >
>;

export type JoinStoreResult = "OK" | "NOT_FOUND" | "NOT_WAITING" | "EXPIRED";

export interface Store {
  init(): Promise<void>;
  close(): Promise<void>;
  createRoom(room: RoomRecord, creator: ParticipantRecord): Promise<void>;
  getRoom(id: string, now?: Date): Promise<RoomRecord | null>;
  updateRoomStatus(id: string, status: RoomStatus): Promise<void>;
  getParticipants(roomId: string): Promise<ParticipantRecord[]>;
  joinRoomAtomically(roomId: string, participant: ParticipantRecord, now: Date): Promise<JoinStoreResult>;
  getParticipantByTokenHash(tokenHash: string): Promise<ParticipantRecord | null>;
  getParticipant(id: string): Promise<ParticipantRecord | null>;
  setConnected(participantId: string, connected: boolean): Promise<void>;
  createRun(run: RunRecord): Promise<void>;
  getRun(id: string): Promise<RunRecord | null>;
  updateRun(id: string, patch: RunPatch): Promise<void>;
  listRuns(roomId: string): Promise<RunRecord[]>;
  addMessage(message: MessageRecord): Promise<void>;
  listMessages(roomId: string): Promise<MessageRecord[]>;
  markDelivered(messageId: string): Promise<void>;
}

export function toRunSummary(run: RunRecord): RunSummary {
  return {
    id: run.id,
    runNumber: run.runNumber,
    status: run.status,
    decision: run.decision,
    preset: run.preset,
    photonCount: run.config.photonCount,
    eveEnabled: run.config.eveEnabled,
    eveFraction: run.config.eveFraction,
    noiseRate: run.config.noiseRate,
    matchedCount: run.matchedCount,
    siftedCount: run.siftedCount,
    sampleSize: run.sampleSize,
    mismatches: run.mismatches,
    qber: run.qber,
    interceptedCount: run.interceptedCount,
    keptBlockCount: run.keptBlockCount,
    discardedBlockCount: run.discardedBlockCount,
    keptBitsCount: run.keptBitsCount,
    disclosedParityBits: run.disclosedParityBits,
    usableSecretBits: run.usableSecretBits,
    finalKeyLength: run.finalKeyLength,
    fingerprint: run.fingerprint,
    failureReason: run.failureReason,
    createdAt: run.createdAt,
    endedAt: run.endedAt,
  };
}
