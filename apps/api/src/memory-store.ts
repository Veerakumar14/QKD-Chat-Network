import type {
  JoinStoreResult,
  MessageRecord,
  ParticipantRecord,
  RoomRecord,
  RunPatch,
  RunRecord,
  Store,
} from "./store";

/** In-memory store used for local development, tests and single-instance demos. */
export class MemoryStore implements Store {
  private rooms = new Map<string, RoomRecord>();
  private participants = new Map<string, ParticipantRecord>();
  private tokenIndex = new Map<string, string>();
  private runs = new Map<string, RunRecord>();
  private messages = new Map<string, MessageRecord[]>();

  async init(): Promise<void> {}

  async close(): Promise<void> {}

  async createRoom(room: RoomRecord, creator: ParticipantRecord): Promise<void> {
    this.rooms.set(room.id, { ...room });
    this.participants.set(creator.id, { ...creator });
    this.tokenIndex.set(creator.tokenHash, creator.id);
  }

  async getRoom(id: string, now = new Date()): Promise<RoomRecord | null> {
    const room = this.rooms.get(id);
    if (!room) return null;
    if (room.status !== "CLOSED" && room.status !== "EXPIRED" && new Date(room.expiresAt).getTime() <= now.getTime()) {
      room.status = "EXPIRED";
    }
    return { ...room };
  }

  async updateRoomStatus(id: string, status: RoomRecord["status"]): Promise<void> {
    const room = this.rooms.get(id);
    if (room) room.status = status;
  }

  async getParticipants(roomId: string): Promise<ParticipantRecord[]> {
    return Array.from(this.participants.values())
      .filter((p) => p.roomId === roomId)
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "ALICE" ? -1 : 1))
      .map((p) => ({ ...p }));
  }

  async joinRoomAtomically(roomId: string, participant: ParticipantRecord, now: Date): Promise<JoinStoreResult> {
    const room = await this.getRoom(roomId, now);
    if (!room) return "NOT_FOUND";
    if (room.status === "EXPIRED") return "EXPIRED";
    if (room.status !== "WAITING") return "NOT_WAITING";
    const existing = await this.getParticipants(roomId);
    if (existing.length >= 2) return "NOT_WAITING";
    this.participants.set(participant.id, { ...participant });
    this.tokenIndex.set(participant.tokenHash, participant.id);
    // getRoom returns a copy, so update the stored room record itself.
    const stored = this.rooms.get(roomId);
    if (stored) stored.status = "READY";
    return "OK";
  }

  async getParticipantByTokenHash(tokenHash: string): Promise<ParticipantRecord | null> {
    const id = this.tokenIndex.get(tokenHash);
    if (!id) return null;
    const p = this.participants.get(id);
    return p ? { ...p } : null;
  }

  async getParticipant(id: string): Promise<ParticipantRecord | null> {
    const p = this.participants.get(id);
    return p ? { ...p } : null;
  }

  async setConnected(participantId: string, connected: boolean): Promise<void> {
    const p = this.participants.get(participantId);
    if (p) p.connected = connected;
  }

  async createRun(run: RunRecord): Promise<void> {
    this.runs.set(run.id, { ...run });
  }

  async getRun(id: string): Promise<RunRecord | null> {
    const r = this.runs.get(id);
    return r ? { ...r } : null;
  }

  async updateRun(id: string, patch: RunPatch): Promise<void> {
    const r = this.runs.get(id);
    if (r) Object.assign(r, patch);
  }

  async listRuns(roomId: string): Promise<RunRecord[]> {
    return Array.from(this.runs.values())
      .filter((r) => r.roomId === roomId)
      .sort((a, b) => a.runNumber - b.runNumber)
      .map((r) => ({ ...r }));
  }

  async addMessage(message: MessageRecord): Promise<void> {
    const list = this.messages.get(message.roomId) ?? [];
    list.push({ ...message });
    this.messages.set(message.roomId, list);
  }

  async listMessages(roomId: string): Promise<MessageRecord[]> {
    return (this.messages.get(roomId) ?? []).map((m) => ({ ...m }));
  }

  async markDelivered(messageId: string): Promise<void> {
    for (const list of this.messages.values()) {
      const m = list.find((x) => x.id === messageId);
      if (m) m.delivered = true;
    }
  }
}
