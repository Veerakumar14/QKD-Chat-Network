import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BLOCK_SIZE,
  DEFAULT_PHOTON_COUNT,
  QBER_THRESHOLD,
  SAMPLE_FRACTION,
  compareBlockParities,
  computeBlockParities,
  computeQber,
  createSeededRng,
  extractKeptBits,
  generateAlicePhotons,
  generateRandomBases,
  measurePhotons,
  removeSample,
  selectSampleIndices,
  type Basis,
  type Bit,
} from "@qkd/bb84-engine";
import {
  decryptMessage,
  deriveConfirmationTag,
  deriveDirectionalKeys,
  deriveFinalKey,
  encryptMessage,
  keyFingerprint,
} from "@qkd/crypto";
import { buildMessageAad, type ClientMessage, type RoomConfig, type ServerMessage } from "@qkd/protocol";
import { buildApp } from "../src/app";
import { MemoryStore } from "../src/memory-store";

type ServerMsg<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;

class WsTestClient {
  private ws: WebSocket;
  private queue: ServerMessage[] = [];
  private waiters: Array<{ type: string; pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }> = [];
  closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String((ev as MessageEvent).data)) as ServerMessage;
      const idx = this.waiters.findIndex((w) => w.type === msg.type && w.pred(msg));
      if (idx >= 0) {
        const [w] = this.waiters.splice(idx, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        this.queue.push(msg);
      }
    });
    ws.addEventListener("close", () => {
      this.closed = true;
    });
  }

  static async connect(url: string): Promise<WsTestClient> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WS connect timeout")), 5000);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("WS connect error"));
      });
    });
    return new WsTestClient(ws);
  }

  send(message: ClientMessage): void {
    this.ws.send(JSON.stringify(message));
  }

  waitFor<T extends ServerMessage["type"]>(
    type: T,
    pred: (m: ServerMsg<T>) => boolean = () => true,
    timeoutMs = 7000,
  ): Promise<ServerMsg<T>> {
    const typedPred = pred as (m: ServerMessage) => boolean;
    const idx = this.queue.findIndex((m) => m.type === type && typedPred(m));
    if (idx >= 0) {
      const [msg] = this.queue.splice(idx, 1);
      return Promise.resolve(msg as ServerMsg<T>);
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        type,
        pred: typedPred,
        resolve: (m: ServerMessage) => resolve(m as ServerMsg<T>),
        reject,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((w) => w !== waiter);
          reject(new Error(`Timed out waiting for WS message ${type}`));
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  close(): void {
    this.ws.close();
  }
}

interface ApiResult {
  status: number;
  json: any;
}

describe("QKD Chat Network API + protocol end-to-end", () => {
  let app: Awaited<ReturnType<typeof buildApp>>["app"];
  let baseUrl = "";
  let wsBase = "";

  beforeAll(async () => {
    const built = await buildApp({ store: new MemoryStore() });
    app = built.app;
    await app.listen({ port: 0, host: "127.0.0.1" });
    const address = app.server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    wsBase = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  async function post(path: string, body: unknown, token?: string): Promise<ApiResult> {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  }

  async function createAndJoin(suffix: string) {
    const created = await post("/api/rooms", { displayName: "Alice", password: "correct-horse" });
    expect(created.status).toBe(201);
    const { roomId, token: aliceToken, participantId: aliceId } = created.json;

    const wrong = await post(`/api/rooms/${roomId}/join`, { displayName: "Mallory", password: "wrong-password" });
    expect(wrong.status).toBe(403);

    const joined = await post(`/api/rooms/${roomId}/join`, { displayName: "Bob", password: "correct-horse" });
    expect(joined.status).toBe(200);
    const { token: bobToken, participantId: bobId } = joined.json;

    const third = await post(`/api/rooms/${roomId}/join`, { displayName: "Third", password: "correct-horse" });
    expect(third.status).toBe(403);

    const wsA = await WsTestClient.connect(`${wsBase}/ws?token=${aliceToken}`);
    const welcomeA = await wsA.waitFor("welcome");
    expect(welcomeA.role).toBe("ALICE");

    const wsB = await WsTestClient.connect(`${wsBase}/ws?token=${bobToken}`);
    const welcomeB = await wsB.waitFor("welcome");
    expect(welcomeB.role).toBe("BOB");

    // wait until presence shows both online
    let bothOnline = false;
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && !bothOnline) {
      const snap = await (await fetch(`${baseUrl}/api/rooms/${roomId}`, { headers: { Authorization: `Bearer ${aliceToken}` } })).json();
      bothOnline = snap.room.participants.every((p: any) => p.connected);
      if (!bothOnline) await new Promise((r) => setTimeout(r, 50));
    }
    expect(bothOnline).toBe(true);
    return { roomId, aliceToken, aliceId, bobToken, bobId, wsA, wsB, suffix };
  }

  it("rejects invalid room payloads and unknown room joins generically", async () => {
    const bad = await post("/api/rooms", { displayName: "A", password: "short" });
    expect(bad.status).toBe(400);
    const unknown = await post("/api/rooms/QKD-DEADBEEF/join", { displayName: "Bob", password: "whatever1" });
    expect(unknown.status).toBe(403);
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    expect(health.ok).toBe(true);
  });

  it("completes a full no-Eve protocol and exchanges authenticated encrypted messages", async () => {
    const { roomId, aliceToken, aliceId, bobToken, bobId, wsA, wsB } = await createAndJoin("no-eve");
    const started = await post(`/api/rooms/${roomId}/runs`, { preset: "NO_EVE", photonCount: 1400 }, aliceToken);
    expect(started.status).toBe(201);
    const runId: string = started.json.runId;

    const [startedA, startedB] = await Promise.all([
      wsA.waitFor("run.started", (m) => m.runId === runId),
      wsB.waitFor("run.started", (m) => m.runId === runId),
    ]);
    const config: RoomConfig = startedA.config;
    expect(config).toEqual(startedB.config);
    expect(config.threshold).toBe(QBER_THRESHOLD);
    expect(config.sampleFraction).toBe(SAMPLE_FRACTION);
    expect(config.blockSize).toBe(BLOCK_SIZE);
    expect(config.photonCount).toBe(DEFAULT_PHOTON_COUNT);
    expect(config.targetSiftedBits).toBe(512);

    // Alice prepares locally and sends only polarizations + bases.
    const alice = generateAlicePhotons(config.photonCount, createSeededRng("e2e-alice"));
    wsA.send({
      type: "sim.photons",
      runId,
      photons: alice.polarizations.map((polarization, index) => ({ index, polarization })),
    });
    wsA.send({ type: "sim.alice-bases", runId, bases: alice.bases });

    // Bob receives photons from the simulated channel, measures with his own bases.
    const channel = await wsB.waitFor("sim.channel", (m) => m.runId === runId);
    expect(channel.photons).toHaveLength(config.photonCount);
    const bobRng = createSeededRng("e2e-bob");
    const bobBases = generateRandomBases(config.photonCount, bobRng);
    const bobBits = measurePhotons(channel.photons, bobBases, bobRng);
    wsB.send({ type: "sim.bob-bases", runId, bases: bobBases });

    const [siftedA, siftedB] = await Promise.all([
      wsA.waitFor("sim.sifted", (m) => m.runId === runId),
      wsB.waitFor("sim.sifted", (m) => m.runId === runId),
    ]);
    expect(siftedA.sampleIndices).toEqual(siftedB.sampleIndices);
    expect(siftedA.sampleIndices.length).toBe(Math.ceil(siftedA.siftedCount * 0.1));

    // Sifting locally (must match the server's public list)
    const aliceSifted = siftedA.matchedIndices.map((i) => alice.bits[i]);
    const bobSifted = siftedA.matchedIndices.map((i) => bobBits[i]);
    const sampleIndices = siftedA.sampleIndices;
    const sampleAlice = sampleIndices.map((i) => aliceSifted[i]);
    const sampleBob = sampleIndices.map((i) => bobSifted[i]);
    const qberLocal = computeQber(aliceSifted, bobSifted, sampleIndices);
    expect(qberLocal.qber).toBeLessThan(config.threshold);

    wsA.send({ type: "sim.sample", runId, bits: sampleAlice });
    wsB.send({ type: "sim.sample", runId, bits: sampleBob });

    const [qberA, qberB] = await Promise.all([
      wsA.waitFor("sim.qber", (m) => m.runId === runId),
      wsB.waitFor("sim.qber", (m) => m.runId === runId),
    ]);
    expect(qberA.decision).toBe("ACCEPT");
    expect(qberA.qber).toBe(qberLocal.qber);
    expect(qberB.mismatches).toBe(0);

    // Reconciliation: publish block parities only.
    const remainingAlice = removeSample(aliceSifted, sampleIndices);
    const remainingBob = removeSample(bobSifted, sampleIndices);
    const blocksAlice = computeBlockParities(remainingAlice, config.blockSize);
    const blocksBob = computeBlockParities(remainingBob, config.blockSize);
    wsA.send({ type: "sim.parity", runId, blocks: blocksAlice });
    wsB.send({ type: "sim.parity", runId, blocks: blocksBob });

    const [recA, recB] = await Promise.all([
      wsA.waitFor("sim.reconcile", (m) => m.runId === runId),
      wsB.waitFor("sim.reconcile", (m) => m.runId === runId),
    ]);
    expect(recA.sufficient).toBe(true);
    expect(recA).toEqual(recB);
    const rec = compareBlockParities(blocksAlice, blocksBob);
    expect(rec.usableSecretBits).toBeGreaterThanOrEqual(config.minUsableSecretBits);

    // Derive final keys locally (must be exactly 256 bits each and identical).
    const keptAlice = extractKeptBits(remainingAlice, blocksAlice, rec.keptBlocks);
    const keptBob = extractKeptBits(remainingBob, blocksBob, rec.keptBlocks);
    expect(keptAlice).toEqual(keptBob);
    const keyAlice = await deriveFinalKey(keptAlice, runId);
    const keyBob = await deriveFinalKey(keptBob, runId);
    expect(keyAlice).toHaveLength(32);
    expect(keyBob).toHaveLength(32);
    expect(Buffer.from(keyAlice).equals(Buffer.from(keyBob))).toBe(true);

    const fpAlice = await keyFingerprint(keyAlice);
    const fpBob = await keyFingerprint(keyBob);
    expect(fpAlice).toBe(fpBob);
    const tagAlice = await deriveConfirmationTag(keyAlice, recA.transcript);
    const tagBob = await deriveConfirmationTag(keyBob, recB.transcript);

    wsA.send({ type: "key.confirm", runId, fingerprint: fpAlice, tag: tagAlice });
    wsB.send({ type: "key.confirm", runId, fingerprint: fpBob, tag: tagBob });

    const [confirmedA, confirmedB] = await Promise.all([
      wsA.waitFor("key.confirmed", (m) => m.runId === runId),
      wsB.waitFor("key.confirmed", (m) => m.runId === runId),
    ]);
    expect(confirmedA.fingerprint).toBe(fpAlice);
    expect(confirmedB.confirmedBy).toHaveLength(2);
    await wsA.waitFor("room.state", (m) => m.room.status === "CHAT_ACTIVE");

    // Encrypted chat Alice -> Bob
    const keysA = await deriveDirectionalKeys(keyAlice, runId);
    const keysB = await deriveDirectionalKeys(keyBob, runId);
    expect(Buffer.from(keysA.aliceToBob).equals(Buffer.from(keysB.aliceToBob))).toBe(true);
    expect(Buffer.from(keysA.aliceToBob).equals(Buffer.from(keysA.bobToAlice))).toBe(false);

    const messageId = "11111111-1111-4111-8111-111111111111";
    const aadA = buildMessageAad({ roomId, runId, senderId: aliceId, messageId, clientSeq: 1 });
    const cipherA = await encryptMessage(keysA.aliceToBob, "hello Bob — photons first", aadA);
    wsA.send({ type: "chat.message", runId, messageId, clientSeq: 1, iv: cipherA.iv, ciphertext: cipherA.ciphertext });

    const relayed = await wsB.waitFor("chat.message", (m) => m.message.id === messageId);
    expect(relayed.message.ciphertext).toBe(cipherA.ciphertext);
    expect(relayed.message.ciphertext).not.toContain("hello Bob");
    const bobAad = buildMessageAad({ roomId, runId, senderId: aliceId, messageId, clientSeq: 1 });
    const plain = await decryptMessage(keysB.aliceToBob, { iv: relayed.message.iv, ciphertext: relayed.message.ciphertext }, bobAad);
    expect(plain).toBe("hello Bob — photons first");
    await expect(
      decryptMessage(keysB.bobToAlice, { iv: relayed.message.iv, ciphertext: relayed.message.ciphertext }, bobAad),
    ).rejects.toThrow();

    wsB.send({ type: "chat.ack", messageId });
    const ack = await wsA.waitFor("chat.ack", (m) => m.messageId === messageId);
    expect(ack.delivered).toBe(true);

    // Encrypted chat Bob -> Alice
    const messageId2 = "22222222-2222-4222-8222-222222222222";
    const aadB = buildMessageAad({ roomId, runId, senderId: bobId, messageId: messageId2, clientSeq: 1 });
    const cipherB = await encryptMessage(keysB.bobToAlice, "ack from Bob", aadB);
    wsB.send({ type: "chat.message", runId, messageId: messageId2, clientSeq: 1, iv: cipherB.iv, ciphertext: cipherB.ciphertext });
    const relayed2 = await wsA.waitFor("chat.message", (m) => m.message.id === messageId2);
    const plain2 = await decryptMessage(keysA.bobToAlice, { iv: relayed2.message.iv, ciphertext: relayed2.message.ciphertext }, aadB);
    expect(plain2).toBe("ack from Bob");

    // Replay and duplicate rejection
    wsA.send({ type: "chat.message", runId, messageId, clientSeq: 2, iv: cipherA.iv, ciphertext: cipherA.ciphertext });
    const duplicateError = await wsA.waitFor("error");
    expect(duplicateError.code).toBe("DUPLICATE_MESSAGE");

    wsA.send({
      type: "chat.message",
      runId,
      messageId: "33333333-3333-4333-8333-333333333333",
      clientSeq: 1,
      iv: cipherA.iv,
      ciphertext: cipherA.ciphertext,
    });
    const replayError = await wsA.waitFor("error");
    expect(replayError.code).toBe("REPLAY_REJECTED");

    // Relay stores ciphertext only
    const history = await (await fetch(`${baseUrl}/api/rooms/${roomId}/messages`, { headers: { Authorization: `Bearer ${aliceToken}` } })).json();
    expect(history.messages.length).toBe(2);
    expect(history.messages[0].ciphertext).toBe(cipherA.ciphertext);
    expect(JSON.stringify(history)).not.toContain("hello Bob");
    expect(JSON.stringify(history)).not.toContain("ack from Bob");

    // ---- Eve full intercept-resend run must abort and keep chat locked ----
    const startedEve = await post(`/api/rooms/${roomId}/runs`, { preset: "EVE_FULL", photonCount: 4096 }, aliceToken);
    expect(startedEve.status).toBe(201);
    const run2: string = startedEve.json.runId;
    const eveStart = await Promise.all([
      wsA.waitFor("run.started", (m) => m.runId === run2),
      wsB.waitFor("run.started", (m) => m.runId === run2),
    ]);
    expect(eveStart[0].config.eveEnabled).toBe(true);
    expect(eveStart[0].config.eveFraction).toBe(1);

    const alice2 = generateAlicePhotons(eveStart[0].config.photonCount, createSeededRng("eve-alice"));
    wsA.send({ type: "sim.photons", runId: run2, photons: alice2.polarizations.map((polarization, index) => ({ index, polarization })) });
    wsA.send({ type: "sim.alice-bases", runId: run2, bases: alice2.bases });

    const channel2 = await wsB.waitFor("sim.channel", (m) => m.runId === run2);
    const bobRng2 = createSeededRng("eve-bob");
    const bobBases2 = generateRandomBases(eveStart[0].config.photonCount, bobRng2);
    const bobBits2 = measurePhotons(channel2.photons, bobBases2, bobRng2);
    wsB.send({ type: "sim.bob-bases", runId: run2, bases: bobBases2 });

    const sifted2 = await wsA.waitFor("sim.sifted", (m) => m.runId === run2);
    const eveTraceMsg = await wsA.waitFor("sim.eveTrace", (m) => m.runId === run2);
    expect(eveTraceMsg.interceptedCount).toBe(eveStart[0].config.photonCount);
    const a2s = sifted2.matchedIndices.map((i) => alice2.bits[i]);
    const b2s = sifted2.matchedIndices.map((i) => bobBits2[i]);
    wsA.send({ type: "sim.sample", runId: run2, bits: sifted2.sampleIndices.map((i) => a2s[i]) });
    wsB.send({ type: "sim.sample", runId: run2, bits: sifted2.sampleIndices.map((i) => b2s[i]) });

    const qber2 = await wsA.waitFor("sim.qber", (m) => m.runId === run2);
    expect(qber2.qber).toBeGreaterThanOrEqual(eveStart[0].config.threshold);
    expect(qber2.decision).toBe("ABORT");
    const finished2 = await wsA.waitFor("run.finished", (m) => m.runId === run2);
    expect(finished2.decision).toBe("ABORTED");
    expect(finished2.failureReason).toMatch(/QBER/);
    await wsA.waitFor("room.state", (m) => m.room.status === "READY");

    // Chat stays locked for the aborted run; old key is no longer active.
    wsA.send({
      type: "chat.message",
      runId,
      messageId: "44444444-4444-4444-8444-444444444444",
      clientSeq: 3,
      iv: cipherA.iv,
      ciphertext: cipherA.ciphertext,
    });
    const locked = await wsA.waitFor("chat.locked");
    expect(locked.reason).toMatch(/locked/i);

    // A noisy channel without Eve raises QBER to roughly 6% (still under the 11% line): disturbance != proof of Eve.
    const startedNoisy = await post(`/api/rooms/${roomId}/runs`, { preset: "NOISY", photonCount: 1400 }, bobToken);
    expect(startedNoisy.status).toBe(201);

    wsA.close();
    wsB.close();
  });

  it("rejects unauthenticated WS and unauthorized room access", async () => {
    const created = await post("/api/rooms", { displayName: "Alice", password: "correct-horse" });
    const { roomId, token } = created.json;
    const noAuth = await fetch(`${baseUrl}/api/rooms/${roomId}`);
    expect(noAuth.status).toBe(401);
    const badWs = new WebSocket(`${wsBase}/ws?token=invalid-token-value-1234567890`);
    await new Promise<void>((resolve) => {
      badWs.addEventListener("close", (ev) => {
        expect((ev as CloseEvent).code).toBe(4401);
        resolve();
      });
    });
    // token for another room cannot read this room
    const created2 = await post("/api/rooms", { displayName: "Other", password: "correct-horse" });
    const forbidden = await fetch(`${baseUrl}/api/rooms/${created2.json.roomId}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(forbidden.status).toBe(403);
  });
});
