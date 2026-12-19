import { randomUUID } from "node:crypto";
import {
  BLOCK_SIZE,
  DEFAULT_PHOTON_COUNT,
  MAX_PHOTONS,
  MIN_PHOTONS,
  MIN_USABLE_SECRET_BITS,
  QBER_THRESHOLD,
  SAMPLE_FRACTION,
  TARGET_SIFTED_BITS,
  buildTranscript,
  compareBlockParities,
  computeQber,
  createSeededRng,
  selectSampleIndices,
  simulateChannel,
  type Basis,
  type Bit,
  type ChannelResult,
  type EveInterception,
  type ParityBlock,
  type QberResult,
  type ReconcileResult,
} from "@qkd/bb84-engine";
import {
  PRESET_INFO,
  type ChatMessage,
  type ClientMessage,
  type ConfirmInfo,
  type ParticipantInfo,
  type Preset,
  type RoomConfig,
  type RoomSnapshot,
  type ServerMessage,
  type StartRunInput,
} from "@qkd/protocol";
import type { WebSocket } from "ws";
import type { MessageRecord, ParticipantRecord, RoomRecord, RunRecord, Store } from "./store";
import { toRunSummary } from "./store";
import { newId } from "./auth";

interface SocketEntry {
  socket: WebSocket;
  participantId: string;
  roomId: string;
  role: "ALICE" | "BOB";
}

interface RunState {
  roomId: string;
  run: RunRecord;
  config: RoomConfig;
  preset: Preset;
  startedBy: string;
  aliceBases?: Basis[];
  bobBases?: Basis[];
  matchedIndices?: number[];
  sampleIndices?: number[];
  channelResult?: ChannelResult;
  sampleAlice?: Bit[];
  sampleBob?: Bit[];
  qber?: QberResult;
  decision?: "ACCEPT" | "ABORT";
  parityAlice?: ParityBlock[];
  parityBob?: ParityBlock[];
  reconcile?: ReconcileResult;
  confirmAlice?: ConfirmInfo;
  confirmBob?: ConfirmInfo;
  confirmedBy: string[];
  lastClientSeq: Map<string, number>;
  messages: Map<string, MessageRecord>;
  messageIds: Set<string>;
  finalised: boolean;
}

export class Hub {
  private sockets = new Map<string, SocketEntry>();
  private runStates = new Map<string, RunState>();
  private activeRunByRoom = new Map<string, string>();

  constructor(private store: Store) {}

  /* ----------------------------- sockets/presence ----------------------------- */

  async attach(participant: ParticipantRecord, socket: WebSocket): Promise<void> {
    const existing = this.sockets.get(participant.id);
    if (existing && existing.socket !== socket) {
      try {
        existing.socket.close(4001, "Replaced by a newer connection");
      } catch {
        /* ignore */
      }
    }
    this.sockets.set(participant.id, {
      socket,
      participantId: participant.id,
      roomId: participant.roomId,
      role: participant.role,
    });
    await this.store.setConnected(participant.id, true);

    socket.on("message", (raw) => {
      void this.onMessage(participant, raw.toString()).catch((err) => {
        this.send(participant.id, { type: "error", code: "INTERNAL", message: (err as Error).message });
      });
    });
    socket.on("close", () => {
      void this.onClose(participant.id, socket);
    });
    socket.on("error", () => {
      /* close handler runs next */
    });

    const snapshot = await this.snapshot(participant.roomId);
    if (snapshot) {
      this.send(participant.id, {
        type: "welcome",
        room: snapshot,
        participantId: participant.id,
        role: participant.role,
      });
      await this.broadcastRoom(participant.roomId);
    }
  }

  private async onClose(participantId: string, socket: WebSocket): Promise<void> {
    const entry = this.sockets.get(participantId);
    if (!entry || entry.socket !== socket) return;
    this.sockets.delete(participantId);
    await this.store.setConnected(participantId, false);
    const p = await this.store.getParticipant(participantId);
    if (!p) return;
    const room = await this.store.getRoom(p.roomId);
    // Losing a participant mid-run leaves both sides unable to finish; abort cleanly so the room returns to READY.
    if (room && room.status === "SIMULATING") {
      const runId = this.activeRunByRoom.get(p.roomId);
      const state = runId ? this.runStates.get(runId) : null;
      if (state && !state.finalised) {
        await this.finishRun(state, "ABORTED", "A participant disconnected during the run. Start a new run once both browsers are back online.");
        return;
      }
    }
    await this.broadcastRoom(p.roomId);
  }

  private send(participantId: string, message: ServerMessage): void {
    const entry = this.sockets.get(participantId);
    if (!entry) return;
    try {
      if (entry.socket.readyState === 1) entry.socket.send(JSON.stringify(message));
    } catch {
      /* ignore */
    }
  }

  private broadcast(roomId: string, message: ServerMessage, exceptParticipantId?: string): void {
    for (const entry of this.sockets.values()) {
      if (entry.roomId !== roomId || entry.participantId === exceptParticipantId) continue;
      this.send(entry.participantId, message);
    }
  }

  async snapshot(roomId: string): Promise<RoomSnapshot | null> {
    const room = await this.store.getRoom(roomId);
    if (!room) return null;
    const participants = await this.store.getParticipants(roomId);
    const runs = await this.store.listRuns(roomId);
    const participantInfos: ParticipantInfo[] = participants.map((p) => ({
      id: p.id,
      role: p.role,
      displayName: p.displayName,
      connected: Boolean(this.sockets.get(p.id)),
      joinedAt: p.joinedAt,
    }));
    return {
      id: room.id,
      status: room.status,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      participants: participantInfos,
      activeRunId: this.activeRunByRoom.get(roomId) ?? null,
      runs: runs.map(toRunSummary),
    };
  }

  async broadcastRoom(roomId: string): Promise<void> {
    const snap = await this.snapshot(roomId);
    if (snap) this.broadcast(roomId, { type: "room.state", room: snap });
  }

  /* --------------------------------- runs --------------------------------- */

  async startRun(participant: ParticipantRecord, input: StartRunInput): Promise<{ ok: true; runId: string } | { ok: false; status: number; message: string }> {
    const room = await this.store.getRoom(participant.roomId);
    if (!room) return { ok: false, status: 404, message: "Room not found" };
    if (room.status === "CLOSED" || room.status === "EXPIRED") return { ok: false, status: 409, message: "Room is no longer active" };
    if (room.status === "WAITING") return { ok: false, status: 409, message: "Waiting for the second participant" };
    if (room.status === "SIMULATING") return { ok: false, status: 409, message: "A simulation run is already in progress" };
    const participants = await this.store.getParticipants(room.id);
    if (participants.length !== 2 || participants.some((p) => !this.sockets.has(p.id))) {
      return { ok: false, status: 409, message: "Both participants must be connected" };
    }

    const presetKey = input.preset ?? "NO_EVE";
    const presetInfo = PRESET_INFO[presetKey];
    const photonCount = Math.min(MAX_PHOTONS, Math.max(MIN_PHOTONS, input.photonCount ?? DEFAULT_PHOTON_COUNT));
    const config: RoomConfig = {
      photonCount,
      eveEnabled: presetInfo.eveEnabled,
      eveFraction: presetInfo.eveFraction,
      noiseRate: presetInfo.noiseRate,
      sampleSeed: randomUUID(),
      sampleFraction: SAMPLE_FRACTION,
      threshold: QBER_THRESHOLD,
      targetSiftedBits: TARGET_SIFTED_BITS,
      blockSize: BLOCK_SIZE,
      minUsableSecretBits: MIN_USABLE_SECRET_BITS,
    };
    const existingRuns = await this.store.listRuns(room.id);
    const now = new Date().toISOString();
    const run: RunRecord = {
      id: newId("run"),
      roomId: room.id,
      runNumber: existingRuns.length + 1,
      preset: presetKey,
      status: "RUNNING",
      decision: "PENDING",
      config,
      createdBy: participant.id,
      matchedCount: null,
      siftedCount: null,
      sampleSize: null,
      mismatches: null,
      qber: null,
      interceptedCount: null,
      keptBlockCount: null,
      discardedBlockCount: null,
      keptBitsCount: null,
      disclosedParityBits: null,
      usableSecretBits: null,
      finalKeyLength: null,
      fingerprint: null,
      failureReason: null,
      createdAt: now,
      endedAt: null,
    };
    await this.store.createRun(run);
    const state: RunState = {
      roomId: room.id,
      run,
      config,
      preset: presetKey,
      startedBy: participant.id,
      confirmedBy: [],
      lastClientSeq: new Map(),
      messages: new Map(),
      messageIds: new Set(),
      finalised: false,
    };
    this.runStates.set(run.id, state);
    this.activeRunByRoom.set(room.id, run.id);
    await this.store.updateRoomStatus(room.id, "SIMULATING");

    this.broadcast(room.id, {
      type: "run.started",
      runId: run.id,
      config,
      preset: presetKey,
      runNumber: run.runNumber,
      startedBy: participant.id,
    });
    await this.broadcastRoom(room.id);
    return { ok: true, runId: run.id };
  }

  private getRunForParticipant(participant: ParticipantRecord, runId: string): RunState | null {
    const state = this.runStates.get(runId);
    if (!state || state.roomId !== participant.roomId) return null;
    if (state.finalised) return null;
    return state;
  }

  private async onMessage(participant: ParticipantRecord, raw: string): Promise<void> {
    if (raw.length > 200_000) {
      this.send(participant.id, { type: "error", code: "TOO_LARGE", message: "Message too large" });
      return;
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.send(participant.id, { type: "error", code: "BAD_JSON", message: "Malformed message" });
      return;
    }
    const parsed = parseClientMessage(parsedJson);
    if (!parsed.success) {
      this.send(participant.id, { type: "error", code: "INVALID_MESSAGE", message: parsed.error });
      return;
    }
    const msg = parsed.message;
    if (msg.type === "ping") {
      this.send(participant.id, { type: "pong" });
      return;
    }
    if (msg.type === "chat.message") {
      await this.handleChatMessage(participant, msg);
      return;
    }
    if (msg.type === "chat.ack") {
      await this.handleChatAck(participant, msg.messageId);
      return;
    }
    const state = this.getRunForParticipant(participant, msg.runId);
    if (!state) {
      this.send(participant.id, { type: "error", code: "RUN_NOT_ACTIVE", message: "That simulation run is not active" });
      return;
    }
    switch (msg.type) {
      case "sim.photons":
        await this.handlePhotons(participant, state, msg.photons);
        break;
      case "sim.alice-bases":
        await this.handleBases(participant, state, msg.bases, "ALICE");
        break;
      case "sim.bob-bases":
        await this.handleBases(participant, state, msg.bases, "BOB");
        break;
      case "sim.sample":
        await this.handleSample(participant, state, msg.bits);
        break;
      case "sim.parity":
        await this.handleParity(participant, state, msg.blocks);
        break;
      case "key.confirm":
        await this.handleConfirm(participant, state, { fingerprint: msg.fingerprint, tag: msg.tag });
        break;
    }
  }

  /* ------------------------------ simulation ------------------------------ */

  private async handlePhotons(participant: ParticipantRecord, state: RunState, photons: { index: number; polarization: number }[]): Promise<void> {
    if (participant.role !== "ALICE") return this.failRun(state, "A protocol violation: only Alice prepares photons");
    if (state.channelResult) return; // already received
    if (photons.length !== state.config.photonCount) {
      return this.failRun(state, `Expected ${state.config.photonCount} photons, received ${photons.length}`);
    }
    const seen = new Uint8Array(photons.length);
    for (const p of photons) {
      if (p.index < 0 || p.index >= photons.length || seen[p.index]) return this.failRun(state, "Photon indices must cover 0..N-1 exactly once");
      seen[p.index] = 1;
    }
    const rng = createSeededRng(`channel:${state.run.id}`);
    const channelResult = simulateChannel(
      photons.map((p) => ({ index: p.index, polarization: p.polarization })),
      { eveEnabled: state.config.eveEnabled, eveFraction: state.config.eveFraction, noiseRate: state.config.noiseRate },
      rng,
    );
    state.channelResult = channelResult;
    await this.store.updateRun(state.run.id, { interceptedCount: channelResult.interceptedCount });

    // The simulated channel delivers received photon states to Bob only.
    const bob = this.findSocketByRole(state.roomId, "BOB");
    if (bob) {
      this.send(bob, { type: "sim.channel", runId: state.run.id, photons: channelResult.received });
    }
    // Eve trace is public educational metadata (committed after the run; Eve's outcomes were fixed at interception).
    this.broadcast(state.roomId, {
      type: "sim.eveTrace",
      runId: state.run.id,
      eveTrace: channelResult.eveTrace as EveInterception[],
      interceptedCount: channelResult.interceptedCount,
      disturbedCount: channelResult.disturbedCount,
      noiseFlipped: channelResult.noiseFlipped,
      disturbedIndices: channelResult.disturbedIndices,
    });
  }

  private findSocketByRole(roomId: string, role: "ALICE" | "BOB"): string | null {
    for (const entry of this.sockets.values()) {
      if (entry.roomId === roomId && entry.role === role) return entry.participantId;
    }
    return null;
  }

  private async handleBases(participant: ParticipantRecord, state: RunState, bases: number[], expectedRole: "ALICE" | "BOB"): Promise<void> {
    // Bases are not secret; each party is expected to send only its own bases.
    // We still enforce that the right browser (role) sends the right message.
    if (participant.role !== expectedRole) {
      this.send(participant.id, { type: "error", code: "WRONG_ROLE", message: "Unexpected basis message for your role" });
      return;
    }
    if (bases.length !== state.config.photonCount) {
      return this.failRun(state, "Basis list does not match photon count");
    }
    if (expectedRole === "ALICE") {
      if (state.aliceBases) return;
      state.aliceBases = bases as Basis[];
    } else {
      if (state.bobBases) return;
      if (!state.channelResult) {
        this.send(participant.id, { type: "error", code: "NO_CHANNEL", message: "Photons have not arrived yet" });
        return;
      }
      state.bobBases = bases as Basis[];
    }
    if (state.aliceBases && state.bobBases) await this.advanceToSifting(state);
  }

  private async advanceToSifting(state: RunState): Promise<void> {
    if (state.matchedIndices) return;
    const aliceBases = state.aliceBases!;
    const bobBases = state.bobBases!;
    const matchedIndices: number[] = [];
    for (let i = 0; i < aliceBases.length; i++) if (aliceBases[i] === bobBases[i]) matchedIndices.push(i);
    const siftedCount = matchedIndices.length;
    const sampleIndices = selectSampleIndices(siftedCount, state.config.sampleFraction, state.config.sampleSeed);
    state.matchedIndices = matchedIndices;
    state.sampleIndices = sampleIndices;
    await this.store.updateRun(state.run.id, { matchedCount: siftedCount, siftedCount, sampleSize: sampleIndices.length });
    this.broadcast(state.roomId, {
      type: "sim.sifted",
      runId: state.run.id,
      matchedIndices,
      matchedCount: matchedIndices.length,
      siftedCount,
      sampleIndices,
      aliceBases,
      bobBases,
    });
    if (siftedCount === 0) await this.finishRun(state, "INSUFFICIENT_DATA", "No sifted bits were produced");
  }

  private async handleSample(participant: ParticipantRecord, state: RunState, bits: number[]): Promise<void> {
    if (!state.sampleIndices || state.qber) return;
    if (bits.length !== state.sampleIndices.length) {
      this.send(participant.id, { type: "error", code: "BAD_SAMPLE", message: "Sample length does not match the public sample" });
      return;
    }
    if (participant.role === "ALICE") {
      if (state.sampleAlice) return;
      state.sampleAlice = bits as Bit[];
    } else {
      if (state.sampleBob) return;
      state.sampleBob = bits as Bit[];
    }
    if (!state.sampleAlice || !state.sampleBob) return;
    if (state.qber) return;
    const indices = state.sampleIndices.map((_, i) => i);
    const qber = computeQber(state.sampleAlice, state.sampleBob, indices);
    state.qber = qber;
    const accept = qber.qber < state.config.threshold;
    state.decision = accept ? "ACCEPT" : "ABORT";
    await this.store.updateRun(state.run.id, {
      sampleSize: qber.sampleSize,
      mismatches: qber.mismatches,
      qber: qber.qber,
    });
    this.broadcast(state.roomId, {
      type: "sim.qber",
      runId: state.run.id,
      sampleSize: qber.sampleSize,
      mismatches: qber.mismatches,
      qber: qber.qber,
      threshold: state.config.threshold,
      decision: state.decision,
    });
    if (!accept) {
      await this.finishRun(
        state,
        "ABORTED",
        `Disturbance detected — QBER ${(qber.qber * 100).toFixed(1)}% is at or above the ${(state.config.threshold * 100).toFixed(0)}% threshold. Key discarded; rerun to get a new key.`,
      );
    }
  }

  private async handleParity(participant: ParticipantRecord, state: RunState, blocks: ParityBlock[]): Promise<void> {
    if (state.decision !== "ACCEPT" || state.reconcile) return;
    if (blocks.length === 0) return;
    if (blocks.length > 1024) {
      this.send(participant.id, { type: "error", code: "BAD_PARITY", message: "Too many parity blocks" });
      return;
    }
    if (participant.role === "ALICE") {
      if (state.parityAlice) return;
      state.parityAlice = blocks;
    } else {
      if (state.parityBob) return;
      state.parityBob = blocks;
    }
    if (!state.parityAlice || !state.parityBob) return;
    let rec: ReconcileResult;
    try {
      rec = compareBlockParities(state.parityAlice, state.parityBob);
    } catch {
      await this.finishRun(state, "INSUFFICIENT_DATA", "Reconciliation block layout mismatch");
      return;
    }
    state.reconcile = rec;
    const sufficient = rec.keptBitsCount >= 256 && rec.usableSecretBits >= state.config.minUsableSecretBits;
    const transcript = buildTranscript({
      roomId: state.roomId,
      runId: state.run.id,
      matchedCount: state.matchedIndices?.length ?? 0,
      sampleIndices: state.sampleIndices ?? [],
      sampleBitsAlice: state.sampleAlice ?? [],
      sampleBitsBob: state.sampleBob ?? [],
      keptBlocks: rec.keptBlocks,
      discardedBlocks: rec.discardedBlocks,
      qber: state.qber?.qber ?? 0,
    });
    await this.store.updateRun(state.run.id, {
      keptBlockCount: rec.keptBlocks.length,
      discardedBlockCount: rec.discardedBlocks.length,
      keptBitsCount: rec.keptBitsCount,
      disclosedParityBits: rec.disclosedParityBits,
      usableSecretBits: rec.usableSecretBits,
    });
    this.broadcast(state.roomId, {
      type: "sim.reconcile",
      runId: state.run.id,
      keptBlocks: rec.keptBlocks,
      discardedBlocks: rec.discardedBlocks,
      disclosedParityBits: rec.disclosedParityBits,
      keptBitsCount: rec.keptBitsCount,
      usableSecretBits: rec.usableSecretBits,
      minUsableSecretBits: state.config.minUsableSecretBits,
      sufficient,
      transcript,
    });
    if (!sufficient) {
      await this.finishRun(
        state,
        "INSUFFICIENT_DATA",
        `Insufficient secret material after sifting/reconciliation (${rec.usableSecretBits} usable bits; need ${state.config.minUsableSecretBits}). Rerun with more photons.`,
      );
    }
  }

  private async handleConfirm(participant: ParticipantRecord, state: RunState, info: ConfirmInfo): Promise<void> {
    if (state.decision !== "ACCEPT" || !state.reconcile) return;
    const sufficient = state.reconcile.keptBitsCount >= 256 && state.reconcile.usableSecretBits >= state.config.minUsableSecretBits;
    if (!sufficient) return;
    if (state.confirmedBy.includes(participant.id)) return;
    if (participant.role === "ALICE") {
      if (state.confirmAlice) return;
      state.confirmAlice = info;
    } else {
      if (state.confirmBob) return;
      state.confirmBob = info;
    }
    state.confirmedBy.push(participant.id);
    if (!state.confirmAlice || !state.confirmBob) return;

    const both = state.confirmAlice;
    const match = both.tag === state.confirmBob.tag && both.fingerprint === state.confirmBob.fingerprint;
    if (!match) {
      await this.finishRun(state, "CONFIRMATION_FAILED", "Key confirmation failed — the two clients derived different keys. Key discarded.");
      return;
    }
    state.run.fingerprint = both.fingerprint;
    await this.store.updateRun(state.run.id, {
      status: "COMPLETED",
      decision: "ACCEPTED",
      fingerprint: both.fingerprint,
      finalKeyLength: 256,
      endedAt: new Date().toISOString(),
    });
    state.finalised = true; // chat messages still accepted via activeRunByRoom
    state.run.status = "COMPLETED";
    state.run.decision = "ACCEPTED";
    state.run.endedAt = new Date().toISOString();
    await this.store.updateRoomStatus(state.roomId, "CHAT_ACTIVE");
    this.activeRunByRoom.set(state.roomId, state.run.id);

    this.broadcast(state.roomId, {
      type: "key.confirmed",
      runId: state.run.id,
      fingerprint: both.fingerprint,
      confirmedBy: [...state.confirmedBy],
    });
    this.broadcast(state.roomId, { type: "run.finished", runId: state.run.id, decision: "ACCEPTED", failureReason: null });
    await this.broadcastRoom(state.roomId);
  }

  private async finishRun(state: RunState, decision: RunRecord["decision"], reason: string | null): Promise<void> {
    if (state.finalised) return;
    state.finalised = true;
    const endedAt = new Date().toISOString();
    await this.store.updateRun(state.run.id, {
      status: "COMPLETED",
      decision,
      failureReason: reason,
      endedAt,
    });
    state.run.status = "COMPLETED";
    state.run.decision = decision;
    state.run.failureReason = reason;
    state.run.endedAt = endedAt;
    if (this.activeRunByRoom.get(state.roomId) === state.run.id) this.activeRunByRoom.delete(state.roomId);
    // An aborted/failed run returns the room to READY so participants can rerun.
    const room = await this.store.getRoom(state.roomId);
    if (room && (room.status === "SIMULATING" || room.status === "CHAT_ACTIVE")) {
      await this.store.updateRoomStatus(state.roomId, "READY");
    }
    this.broadcast(state.roomId, { type: "run.finished", runId: state.run.id, decision, failureReason: reason });
    await this.broadcastRoom(state.roomId);
  }

  private async failRun(state: RunState, reason: string): Promise<void> {
    await this.finishRun(state, "INSUFFICIENT_DATA", reason);
  }

  /* --------------------------------- chat --------------------------------- */

  private async handleChatMessage(participant: ParticipantRecord, msg: Extract<ClientMessage, { type: "chat.message" }>): Promise<void> {
    const room = await this.store.getRoom(participant.roomId);
    if (!room || room.status !== "CHAT_ACTIVE") {
      this.send(participant.id, { type: "chat.locked", reason: "Chat is locked until a run passes QBER and both clients confirm the key." });
      return;
    }
    const activeRunId = this.activeRunByRoom.get(participant.roomId);
    if (!activeRunId || activeRunId !== msg.runId) {
      this.send(participant.id, { type: "chat.locked", reason: "Chat is locked to the currently confirmed run." });
      return;
    }
    const run = await this.store.getRun(msg.runId);
    if (!run || run.roomId !== participant.roomId || run.decision !== "ACCEPTED") {
      this.send(participant.id, { type: "chat.locked", reason: "No accepted run is available." });
      return;
    }
    const state = this.runStates.get(msg.runId);
    if (!state) {
      this.send(participant.id, { type: "error", code: "RUN_STATE_MISSING", message: "Run state unavailable" });
      return;
    }
    if (state.messageIds.has(msg.messageId)) {
      this.send(participant.id, { type: "error", code: "DUPLICATE_MESSAGE", message: "Duplicate message rejected" });
      return;
    }
    const lastSeq = state.lastClientSeq.get(participant.id) ?? 0;
    if (msg.clientSeq <= lastSeq) {
      this.send(participant.id, { type: "error", code: "REPLAY_REJECTED", message: "Stale or replayed sequence rejected" });
      return;
    }
    const message: ChatMessage = {
      id: msg.messageId,
      roomId: participant.roomId,
      runId: msg.runId,
      senderId: participant.id,
      clientSeq: msg.clientSeq,
      iv: msg.iv,
      ciphertext: msg.ciphertext,
      createdAt: new Date().toISOString(),
      delivered: false,
    };
    state.lastClientSeq.set(participant.id, msg.clientSeq);
    state.messageIds.add(msg.messageId);
    const record: MessageRecord = {
      id: message.id,
      roomId: message.roomId,
      runId: message.runId,
      senderId: message.senderId,
      clientSeq: message.clientSeq,
      iv: message.iv,
      ciphertext: message.ciphertext,
      createdAt: message.createdAt,
      delivered: false,
    };
    state.messages.set(message.id, record);
    await this.store.addMessage(record);
    this.broadcast(participant.roomId, { type: "chat.message", message });
  }

  private async handleChatAck(participant: ParticipantRecord, messageId: string): Promise<void> {
    const activeRunId = this.activeRunByRoom.get(participant.roomId);
    if (!activeRunId) return;
    const state = this.runStates.get(activeRunId);
    if (!state) return;
    const message = state.messages.get(messageId);
    if (!message) return;
    if (message.senderId === participant.id) return; // only the recipient acknowledges
    message.delivered = true;
    await this.store.markDelivered(messageId);
    this.broadcast(participant.roomId, { type: "chat.ack", messageId, delivered: true });
  }

  /* -------------------------------- lifecycle ------------------------------- */

  /** Expire rooms whose TTL has passed and drop their sockets. Called periodically. */
  async sweepExpiredRooms(): Promise<void> {
    const roomIds = new Set<string>();
    for (const entry of this.sockets.values()) roomIds.add(entry.roomId);
    for (const roomId of roomIds) {
      const room = await this.store.getRoom(roomId);
      if (room && room.status !== "EXPIRED" && room.status !== "CLOSED") continue;
      if (room?.status === "EXPIRED") {
        for (const state of this.runStates.values()) {
          if (state.roomId === roomId && !state.finalised) {
            state.finalised = true;
            await this.store.updateRun(state.run.id, {
              status: "COMPLETED",
              decision: "ABORTED",
              failureReason: "Room expired",
              endedAt: new Date().toISOString(),
            });
          }
        }
        if (this.activeRunByRoom.get(roomId) && room) {
          const active = this.runStates.get(this.activeRunByRoom.get(roomId)!);
          if (active) active.finalised = true;
          this.activeRunByRoom.delete(roomId);
        }
      }
      const snap = await this.snapshot(roomId);
      if (snap) this.broadcast(roomId, { type: "room.state", room: snap });
      for (const entry of Array.from(this.sockets.values())) {
        if (entry.roomId !== roomId) continue;
        try {
          entry.socket.close(4000, "Room expired or closed");
        } catch {
          /* ignore */
        }
      }
    }
  }

  async leave(participant: ParticipantRecord): Promise<void> {
    const room = await this.store.getRoom(participant.roomId);
    if (!room || room.status === "CLOSED" || room.status === "EXPIRED") return;
    await this.store.updateRoomStatus(room.id, "CLOSED");
    this.activeRunByRoom.delete(room.id);
    for (const state of this.runStates.values()) {
      if (state.roomId === room.id && !state.finalised) {
        state.finalised = true;
        await this.store.updateRun(state.run.id, {
          status: "COMPLETED",
          decision: "ABORTED",
          failureReason: "Room closed / participant left",
          endedAt: new Date().toISOString(),
        });
      }
    }
    const snap = await this.snapshot(room.id);
    if (snap) this.broadcast(room.id, { type: "room.state", room: snap });
    for (const entry of Array.from(this.sockets.values())) {
      if (entry.roomId === room.id) {
        try {
          entry.socket.close(4000, "Room closed");
        } catch {
          /* ignore */
        }
      }
    }
  }
}

/* --------------------- small local schema parser wrapper -------------------- */

import { ClientMessageSchema } from "@qkd/protocol";

function parseClientMessage(input: unknown): { success: true; message: ClientMessage } | { success: false; error: string } {
  const result = ClientMessageSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { success: false, error: issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid message" };
  }
  return { success: true, message: result.data as ClientMessage };
}

export type { RoomRecord };
