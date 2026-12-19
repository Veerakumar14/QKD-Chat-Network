import type {
  JoinStoreResult,
  MessageRecord,
  ParticipantRecord,
  RoomRecord,
  RunPatch,
  RunRecord,
  Store,
} from "./store";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** PostgreSQL/Prisma store. Enabled when DATABASE_URL is set. */
export class PrismaStore implements Store {
  private prisma: any;

  async init(): Promise<void> {
    const mod: any = await import("@prisma/client");
    const PrismaClient = mod.PrismaClient ?? mod.default?.PrismaClient;
    this.prisma = new PrismaClient();
    await this.prisma.$connect();
  }

  async close(): Promise<void> {
    await this.prisma?.$disconnect();
  }

  private mapParticipant(p: any): ParticipantRecord {
    return {
      id: p.id,
      roomId: p.roomId,
      role: p.role,
      displayName: p.displayName,
      tokenHash: p.tokenHash,
      connected: p.connected,
      joinedAt: p.joinedAt.toISOString(),
    };
  }

  private mapRoom(r: any): RoomRecord {
    return {
      id: r.id,
      passwordHash: r.passwordHash,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
    };
  }

  private mapRun(r: any): RunRecord {
    return {
      id: r.id,
      roomId: r.roomId,
      runNumber: r.runNumber,
      preset: r.preset,
      status: r.status,
      decision: r.decision,
      config: {
        photonCount: r.photonCount,
        eveEnabled: r.eveEnabled,
        eveFraction: r.eveFraction,
        noiseRate: r.noiseRate,
        sampleFraction: r.sampleFraction,
        threshold: r.threshold,
        targetSiftedBits: r.targetSiftedBits,
        blockSize: r.blockSize,
        minUsableSecretBits: r.minUsableSecretBits,
        sampleSeed: r.sampleSeed,
      },
      createdBy: r.createdBy,
      matchedCount: r.matchedCount,
      siftedCount: r.siftedCount,
      sampleSize: r.sampleSize,
      mismatches: r.mismatches,
      qber: r.qber,
      interceptedCount: r.interceptedCount,
      keptBlockCount: r.keptBlockCount,
      discardedBlockCount: r.discardedBlockCount,
      keptBitsCount: r.keptBitsCount,
      disclosedParityBits: r.disclosedParityBits,
      usableSecretBits: r.usableSecretBits,
      finalKeyLength: r.finalKeyLength,
      fingerprint: r.fingerprint,
      failureReason: r.failureReason,
      createdAt: r.createdAt.toISOString(),
      endedAt: r.endedAt ? r.endedAt.toISOString() : null,
    };
  }

  private mapMessage(m: any): MessageRecord {
    return {
      id: m.id,
      roomId: m.roomId,
      runId: m.runId,
      senderId: m.senderId,
      clientSeq: m.clientSeq,
      iv: m.iv,
      ciphertext: m.ciphertext,
      createdAt: m.createdAt.toISOString(),
      delivered: m.delivered,
    };
  }

  async createRoom(room: RoomRecord, creator: ParticipantRecord): Promise<void> {
    await this.prisma.room.create({
      data: {
        id: room.id,
        passwordHash: room.passwordHash,
        status: room.status,
        createdAt: new Date(room.createdAt),
        expiresAt: new Date(room.expiresAt),
        participants: {
          create: {
            id: creator.id,
            role: creator.role,
            displayName: creator.displayName,
            tokenHash: creator.tokenHash,
            connected: creator.connected,
            joinedAt: new Date(creator.joinedAt),
          },
        },
      },
    });
  }

  async getRoom(id: string, now = new Date()): Promise<RoomRecord | null> {
    const r = await this.prisma.room.findUnique({ where: { id } });
    if (!r) return null;
    if (r.status !== "CLOSED" && r.status !== "EXPIRED" && r.expiresAt.getTime() <= now.getTime()) {
      await this.prisma.room.update({ where: { id }, data: { status: "EXPIRED" } });
      r.status = "EXPIRED";
    }
    return this.mapRoom(r);
  }

  async updateRoomStatus(id: string, status: RoomRecord["status"]): Promise<void> {
    await this.prisma.room.update({ where: { id }, data: { status } });
  }

  async getParticipants(roomId: string): Promise<ParticipantRecord[]> {
    const rows = await this.prisma.participant.findMany({ where: { roomId } });
    return rows.map((p: any) => this.mapParticipant(p)).sort((a: ParticipantRecord, b: ParticipantRecord) => (a.role === b.role ? 0 : a.role === "ALICE" ? -1 : 1));
  }

  async joinRoomAtomically(roomId: string, participant: ParticipantRecord, now: Date): Promise<JoinStoreResult> {
    return this.prisma.$transaction(async (tx: any) => {
      const rows = await tx.$queryRaw`SELECT id, status, "expiresAt" FROM "Room" WHERE id = ${roomId} FOR UPDATE`;
      const room = rows[0];
      if (!room) return "NOT_FOUND";
      if (room.status === "EXPIRED" || (room.status !== "CLOSED" && room.expiresAt.getTime() <= now.getTime())) {
        await tx.room.update({ where: { id: roomId }, data: { status: "EXPIRED" } });
        return "EXPIRED";
      }
      if (room.status !== "WAITING") return "NOT_WAITING";
      const count = await tx.participant.count({ where: { roomId } });
      if (count >= 2) return "NOT_WAITING";
      await tx.participant.create({
        data: {
          id: participant.id,
          roomId,
          role: participant.role,
          displayName: participant.displayName,
          tokenHash: participant.tokenHash,
          connected: participant.connected,
          joinedAt: new Date(participant.joinedAt),
        },
      });
      await tx.room.update({ where: { id: roomId }, data: { status: "READY" } });
      return "OK";
    });
  }

  async getParticipantByTokenHash(tokenHash: string): Promise<ParticipantRecord | null> {
    const p = await this.prisma.participant.findUnique({ where: { tokenHash } });
    return p ? this.mapParticipant(p) : null;
  }

  async getParticipant(id: string): Promise<ParticipantRecord | null> {
    const p = await this.prisma.participant.findUnique({ where: { id } });
    return p ? this.mapParticipant(p) : null;
  }

  async setConnected(participantId: string, connected: boolean): Promise<void> {
    await this.prisma.participant.update({ where: { id: participantId }, data: { connected } });
  }

  async createRun(run: RunRecord): Promise<void> {
    await this.prisma.simulationRun.create({
      data: {
        id: run.id,
        roomId: run.roomId,
        runNumber: run.runNumber,
        preset: run.preset,
        status: run.status,
        decision: run.decision,
        photonCount: run.config.photonCount,
        eveEnabled: run.config.eveEnabled,
        eveFraction: run.config.eveFraction,
        noiseRate: run.config.noiseRate,
        sampleFraction: run.config.sampleFraction,
        threshold: run.config.threshold,
        targetSiftedBits: run.config.targetSiftedBits,
        blockSize: run.config.blockSize,
        minUsableSecretBits: run.config.minUsableSecretBits,
        sampleSeed: run.config.sampleSeed,
        createdBy: run.createdBy,
        createdAt: new Date(run.createdAt),
      },
    });
  }

  async getRun(id: string): Promise<RunRecord | null> {
    const r = await this.prisma.simulationRun.findUnique({ where: { id } });
    return r ? this.mapRun(r) : null;
  }

  async updateRun(id: string, patch: RunPatch): Promise<void> {
    const data: any = { ...patch };
    if (patch.endedAt) data.endedAt = new Date(patch.endedAt);
    await this.prisma.simulationRun.update({ where: { id }, data });
  }

  async listRuns(roomId: string): Promise<RunRecord[]> {
    const rows = await this.prisma.simulationRun.findMany({ where: { roomId }, orderBy: { runNumber: "asc" } });
    return rows.map((r: any) => this.mapRun(r));
  }

  async addMessage(message: MessageRecord): Promise<void> {
    await this.prisma.message.create({
      data: {
        id: message.id,
        roomId: message.roomId,
        runId: message.runId,
        senderId: message.senderId,
        clientSeq: message.clientSeq,
        iv: message.iv,
        ciphertext: message.ciphertext,
        createdAt: new Date(message.createdAt),
        delivered: message.delivered,
      },
    });
  }

  async listMessages(roomId: string): Promise<MessageRecord[]> {
    const rows = await this.prisma.message.findMany({ where: { roomId }, orderBy: { createdAt: "asc" } });
    return rows.map((m: any) => this.mapMessage(m));
  }

  async markDelivered(messageId: string): Promise<void> {
    await this.prisma.message.update({ where: { id: messageId }, data: { delivered: true } }).catch(() => undefined);
  }
}
