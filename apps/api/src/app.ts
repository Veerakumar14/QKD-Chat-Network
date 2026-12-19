import { randomBytes } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { CreateRoomSchema, JoinRoomSchema, StartRunSchema, type RoomStatus } from "@qkd/protocol";
import { createSessionToken, hashPassword, hashToken, newId, verifyPassword } from "./auth";
import { Hub } from "./hub";
import { MemoryStore } from "./memory-store";
import type { ParticipantRecord, RoomRecord, Store } from "./store";

export interface BuildAppOptions {
  store?: Store;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  store: Store;
  hub: Hub;
}

const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const ROOM_ID_PATTERN = /^QKD-[0-9A-F]{8}$/;

function bearerToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length >= 16 ? token : null;
}

async function authenticate(req: FastifyRequest, store: Store): Promise<ParticipantRecord | null> {
  const token = bearerToken(req);
  if (!token) return null;
  return store.getParticipantByTokenHash(hashToken(token));
}

function allowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // server-to-server / curl
  const env = (process.env.WEB_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (env.includes(origin)) return true;
  try {
    const url = new URL(origin);
    if (url.protocol === "http:" || url.protocol === "https:") {
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true;
      if (url.hostname.endsWith(".vercel.app") && url.protocol === "https:") return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<BuiltApp> {
  const store = options.store ?? new MemoryStore();
  await store.init();
  const hub = new Hub(store);
  const app = Fastify({ logger: options.logger ?? false, trustProxy: true, bodyLimit: 64 * 1024 });

  await app.register(cors, {
    origin: (origin, cb) => cb(null, allowedOrigin(origin)),
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });
  await app.register(rateLimit, { global: true, max: 240, timeWindow: "1 minute" });
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  app.get("/api/health", async () => ({ ok: true, service: "qkd-chat-network-api", time: new Date().toISOString() }));

  /* ------------------------------- create room ------------------------------ */
  app.post("/api/rooms", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = CreateRoomSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    const { displayName, password } = parsed.data;
    let roomId = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `QKD-${randomBytes(4).toString("hex").toUpperCase()}`;
      if (!(await store.getRoom(candidate))) {
        roomId = candidate;
        break;
      }
    }
    if (!roomId) return reply.code(503).send({ error: "Could not allocate a room, try again" });

    const now = new Date();
    const expiresAt = new Date(now.getTime() + ROOM_TTL_MS);
    const token = createSessionToken();
    const room: RoomRecord = {
      id: roomId,
      passwordHash: hashPassword(password),
      status: "WAITING",
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    const creator: ParticipantRecord = {
      id: newId("pt"),
      roomId,
      role: "ALICE",
      displayName,
      tokenHash: hashToken(token),
      connected: false,
      joinedAt: now.toISOString(),
    };
    await store.createRoom(room, creator);
    return reply.code(201).send({
      roomId,
      participantId: creator.id,
      role: "ALICE",
      token,
      expiresAt: room.expiresAt,
    });
  });

  /* -------------------------------- join room ------------------------------- */
  app.post("/api/rooms/:roomId/join", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req, reply) => {
    const params = req.params as { roomId?: string };
    const roomId = (params.roomId ?? "").toUpperCase();
    const parsed = JoinRoomSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid input" });
    const generic = () => reply.code(403).send({ error: "Unable to join: check the Room ID and password, or the room may be full or expired." });
    if (!ROOM_ID_PATTERN.test(roomId)) return generic();
    const room = await store.getRoom(roomId);
    if (!room || room.status !== "WAITING") return generic();
    if (!verifyPassword(parsed.data.password, room.passwordHash)) return generic();

    const now = new Date();
    const token = createSessionToken();
    const bob: ParticipantRecord = {
      id: newId("pt"),
      roomId,
      role: "BOB",
      displayName: parsed.data.displayName,
      tokenHash: hashToken(token),
      connected: false,
      joinedAt: now.toISOString(),
    };
    const result = await store.joinRoomAtomically(roomId, bob, now);
    if (result !== "OK") return generic();
    await hub.broadcastRoom(roomId);
    return reply.code(200).send({ roomId, participantId: bob.id, role: "BOB", token, expiresAt: room.expiresAt });
  });

  /* --------------------------------- get room ------------------------------- */
  app.get("/api/rooms/:roomId", async (req, reply) => {
    const participant = await authenticate(req, store);
    if (!participant) return reply.code(401).send({ error: "Authentication required" });
    const { roomId } = req.params as { roomId: string };
    if (participant.roomId !== roomId) return reply.code(403).send({ error: "Not a member of this room" });
    const room = await hub.snapshot(roomId);
    if (!room) return reply.code(404).send({ error: "Room not found" });
    return { room, participantId: participant.id, role: participant.role };
  });

  /* ------------------------------ get ciphertexts --------------------------- */
  app.get("/api/rooms/:roomId/messages", async (req, reply) => {
    const participant = await authenticate(req, store);
    if (!participant) return reply.code(401).send({ error: "Authentication required" });
    const { roomId } = req.params as { roomId: string };
    if (participant.roomId !== roomId) return reply.code(403).send({ error: "Not a member of this room" });
    const messages = await store.listMessages(roomId);
    return { messages };
  });

  /* -------------------------------- start run ------------------------------- */
  app.post("/api/rooms/:roomId/runs", async (req, reply) => {
    const participant = await authenticate(req, store);
    if (!participant) return reply.code(401).send({ error: "Authentication required" });
    const { roomId } = req.params as { roomId: string };
    if (participant.roomId !== roomId) return reply.code(403).send({ error: "Not a member of this room" });
    const parsed = StartRunSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "Invalid run options" });
    const result = await hub.startRun(participant, parsed.data);
    if (!result.ok) return reply.code(result.status).send({ error: result.message });
    return reply.code(201).send({ runId: result.runId });
  });

  /* --------------------------------- leave ---------------------------------- */
  const closeOrLeave = async (req: FastifyRequest, reply: FastifyReply) => {
    const participant = await authenticate(req, store);
    if (!participant) return reply.code(401).send({ error: "Authentication required" });
    const { roomId } = req.params as { roomId: string };
    if (participant.roomId !== roomId) return reply.code(403).send({ error: "Not a member of this room" });
    await hub.leave(participant);
    return { ok: true };
  };
  app.post("/api/rooms/:roomId/leave", closeOrLeave);
  app.post("/api/rooms/:roomId/close", closeOrLeave);

  /* -------------------------------- websocket ------------------------------- */
  app.get("/ws", { websocket: true }, (socket, req) => {
    void (async () => {
      const token = (req.query as { token?: string } | undefined)?.token;
      if (typeof token !== "string" || token.length < 16) {
        socket.close(4401, "Authentication required");
        return;
      }
      const participant = await store.getParticipantByTokenHash(hashToken(token));
      if (!participant) {
        socket.close(4401, "Invalid session");
        return;
      }
      const room = await store.getRoom(participant.roomId);
      if (!room || (room.status as RoomStatus) === "CLOSED" || (room.status as RoomStatus) === "EXPIRED") {
        socket.close(4404, "Room is not active");
        return;
      }
      await hub.attach(participant, socket);
    })().catch((err) => {
      try {
        socket.close(1011, "Internal error");
      } catch {
        /* ignore */
      }
      app.log.error(err);
    });
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _req: FastifyRequest, reply: FastifyReply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) app.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "Internal server error" : error.message });
  });

  app.addHook("onClose", async () => {
    await store.close();
  });

  return { app, store, hub };
}
