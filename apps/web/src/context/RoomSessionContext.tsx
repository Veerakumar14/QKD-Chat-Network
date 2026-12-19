import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import {
  computeBlockParities,
  createSystemRng,
  extractKeptBits,
  generateAlicePhotons,
  generateRandomBases,
  measurePhotons,
  removeSample,
  type AlicePhotons,
  type Basis,
  type Bit,
  type ParityBlock,
} from "@qkd/bb84-engine";
import {
  decryptMessage,
  deriveConfirmationTag,
  deriveDirectionalKeys,
  deriveFinalKey,
  encryptMessage,
  keyFingerprint,
} from "@qkd/crypto";
import {
  buildMessageAad,
  type ChatMessage,
  type ClientMessage,
  type ParticipantInfo,
  type Preset,
  type RoomConfig,
  type RoomSnapshot,
  type ServerMessage,
} from "@qkd/protocol";
import { apiRequest, clearSession, loadSession, wsUrl, type Session } from "../lib/session";
import {
  buildTraceRows,
  formatPercent,
  isTerminalPhase,
  type ChannelInfo,
  type Phase,
  type TraceRow,
  type UiRun,
} from "../lib/trace";
import { useTracePlayback, type TracePlayback } from "../hooks/useTracePlayback";
import type { KeyMaterial } from "../lib/key";

interface LocalSecrets {
  runId: string;
  runNumber: number;
  config: RoomConfig;
  alice?: AlicePhotons;
  bobBases?: Basis[];
  bobBits?: Bit[];
  receivedPolarizations?: number[];
  sifted?: Bit[];
  remaining?: Bit[];
  blocks?: ParityBlock[];
  finalKey?: Uint8Array;
  directional?: { aliceToBob: Uint8Array; bobToAlice: Uint8Array };
  fingerprint?: string;
}

export interface DisplayMessage {
  id: string;
  senderId: string;
  senderName: string;
  mine: boolean;
  text: string;
  createdAt: string;
  delivered: boolean;
  status: "sent" | "delivered" | "rejected";
}

export type WsStatus = "connecting" | "online" | "offline";

export interface RoomSessionValue {
  session: Session | null;
  room: RoomSnapshot | null;
  wsStatus: WsStatus;
  /** Fatal relay refusal (invalid session / closed or expired room) that stops reconnection. */
  connectionError: string | null;
  uiRun: UiRun | null;
  playback: TracePlayback;
  keyMaterial: KeyMaterial | null;
  messages: DisplayMessage[];
  chatError: string | null;
  clearChatError: () => void;
  actionError: string | null;
  clearActionError: () => void;
  busy: boolean;
  peer: ParticipantInfo | undefined;
  bothOnline: boolean;
  expired: boolean;
  chatUnlocked: boolean;
  startRun: (preset: Preset, photonCount: number) => Promise<boolean>;
  sendChatMessage: (text: string) => Promise<boolean>;
  leaveRoom: () => Promise<void>;
}

const RoomSessionContext = createContext<RoomSessionValue | null>(null);

export function useRoomSession(): RoomSessionValue {
  const value = useContext(RoomSessionContext);
  if (!value) throw new Error("useRoomSession must be used inside RoomSessionProvider");
  return value;
}

export function RoomSessionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [session] = useState<Session | null>(() => loadSession());

  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [uiRun, setUiRun] = useState<UiRun | null>(null);
  const [keyMaterial, setKeyMaterial] = useState<KeyMaterial | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const secretsRef = useRef<LocalSecrets | null>(null);
  const channelRef = useRef<ChannelInfo | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef(0);
  const handlerRef = useRef<(msg: ServerMessage) => void>(() => undefined);
  const stoppedRef = useRef(false);

  const resetLocalSecrets = useCallback(() => {
    secretsRef.current = null;
    setKeyMaterial(null);
  }, []);

  /**
   * Reveal key material in React memory only when this browser holds a derived
   * key whose fingerprint matches the server's confirmed fingerprint.
   */
  function applyKeyConfirmed(runId: string, fingerprint: string, confirmedBy: string[]): boolean {
    const s = secretsRef.current;
    if (
      !session ||
      !s ||
      s.runId !== runId ||
      s.fingerprint !== fingerprint ||
      !s.directional ||
      !s.finalKey
    ) {
      return false;
    }
    setKeyMaterial({
      runId: s.runId,
      runNumber: s.runNumber,
      role: session.role,
      key: new Uint8Array(s.finalKey),
      fingerprint,
      confirmedBy,
    });
    setUiRun((prev) =>
      prev && prev.runId === runId ? { ...prev, phase: "CONFIRMED", fingerprint, confirmedBy } : prev,
    );
    return true;
  }

  /**
   * Reconcile local run state with the relay snapshot after a reconnect.
   * Catches two cases the browser may have missed while its socket was down:
   *  - the run was aborted/failed by the relay (e.g. on disconnect), so the
   *    stale in-progress phase must settle to its failure state; or
   *  - key confirmation completed on the relay, so a local key with the
   *    confirmed fingerprint can be revealed and chat can unlock.
   */
  function reconcileSnapshot(snapshot: RoomSnapshot): void {
    const prev = uiRun;
    if (!prev) return;
    const s = secretsRef.current;
    const run = snapshot.runs.find((r) => r.id === prev.runId);
    if (snapshot.activeRunId === prev.runId) {
      if (
        snapshot.status === "CHAT_ACTIVE" &&
        run?.decision === "ACCEPTED" &&
        run.fingerprint &&
        prev.phase !== "CONFIRMED" &&
        s &&
        s.runId === prev.runId &&
        s.fingerprint === run.fingerprint &&
        s.directional &&
        s.finalKey
      ) {
        applyKeyConfirmed(prev.runId, run.fingerprint, snapshot.participants.map((p) => p.id));
      }
      return;
    }
    if (isTerminalPhase(prev.phase)) return;
    // This run is no longer active on the relay. Discard any local key material.
    resetLocalSecrets();
    if (!run || run.decision === "ACCEPTED") {
      setUiRun((current) => (current && current.runId === prev.runId ? null : current));
      return;
    }
    const phase: Phase =
      run.decision === "CONFIRMATION_FAILED"
        ? "CONFIRM_FAILED"
        : run.decision === "INSUFFICIENT_DATA"
          ? "INSUFFICIENT"
          : "ABORTED";
    const message =
      run.failureReason ?? "This run ended while the browser was offline. Start a new run to continue.";
    setUiRun((current) =>
      current && current.runId === prev.runId
        ? { ...current, phase, finalDecision: run.decision, message }
        : current,
    );
  }

  const playbackInput = useMemo(
    () => ({
      runId: uiRun?.runId ?? null,
      total: uiRun?.trace?.length ?? 0,
      phase: uiRun?.phase ?? null,
      siftedReady: uiRun?.siftedCount !== undefined,
      qberReady: Boolean(uiRun?.qber),
      qberDecision: uiRun?.qber?.decision ?? null,
      reconcileReady: Boolean(uiRun?.reconcile),
      reconcileSufficient: Boolean(uiRun?.reconcile?.sufficient),
      confirmSettled: uiRun?.phase === "CONFIRMED" || uiRun?.phase === "CONFIRM_FAILED",
    }),
    [uiRun],
  );
  const playback = useTracePlayback(playbackInput);

  const sendClient = (message: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setActionError("Connection to the relay is not open. Wait for reconnection and try again.");
      return false;
    }
    ws.send(JSON.stringify(message));
    return true;
  };

  const otherParticipant = (snapshot: RoomSnapshot | null, me: Session | null) =>
    snapshot?.participants.find((p) => p.id !== me?.participantId);

  async function handleIncomingChat(message: ChatMessage): Promise<void> {
    if (!session) return;
    const s = secretsRef.current;
    const mine = message.senderId === session.participantId;
    const senderName =
      roomRef.current?.participants.find((p) => p.id === message.senderId)?.displayName ??
      (mine ? session.displayName : "Peer");

    if (mine) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [
          ...prev,
          {
            id: message.id,
            senderId: message.senderId,
            senderName,
            mine: true,
            text: "[sent from this browser]",
            createdAt: message.createdAt,
            delivered: false,
            status: "sent",
          },
        ];
      });
      return;
    }

    if (!s || s.runId !== message.runId || !s.directional) {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [
          ...prev,
          {
            id: message.id,
            senderId: message.senderId,
            senderName,
            mine: false,
            text: "[Encrypted message — key not available in this browser]",
            createdAt: message.createdAt,
            delivered: false,
            status: "rejected",
          },
        ];
      });
      return;
    }

    const key = session.role === "BOB" ? s.directional.aliceToBob : s.directional.bobToAlice;
    const aad = buildMessageAad({
      roomId: session.roomId,
      runId: message.runId,
      senderId: message.senderId,
      messageId: message.id,
      clientSeq: message.clientSeq,
    });
    try {
      const text = await decryptMessage(key, { iv: message.iv, ciphertext: message.ciphertext }, aad);
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [
          ...prev,
          {
            id: message.id,
            senderId: message.senderId,
            senderName,
            mine: false,
            text,
            createdAt: message.createdAt,
            delivered: true,
            status: "delivered",
          },
        ];
      });
      sendClient({ type: "chat.ack", messageId: message.id });
    } catch {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [
          ...prev,
          {
            id: message.id,
            senderId: message.senderId,
            senderName,
            mine: false,
            text: "[Message rejected: authentication failed — ciphertext or metadata was modified]",
            createdAt: message.createdAt,
            delivered: false,
            status: "rejected",
          },
        ];
      });
    }
  }

  /**
   * Replay ciphertext stored by the relay for the confirmed run after a
   * reconnect, so messages sent while this socket was down are decrypted
   * (when this browser holds the run key) and acknowledged. Already-seen
   * message IDs are skipped by handleIncomingChat.
   */
  async function syncRunMessages(runId: string): Promise<void> {
    if (!session) return;
    try {
      const data = await apiRequest<{ messages: ChatMessage[] }>(
        `/api/rooms/${encodeURIComponent(session.roomId)}/messages`,
        { token: session.token },
      );
      for (const message of data.messages) {
        if (message.runId !== runId) continue;
        await handleIncomingChat(message);
      }
    } catch {
      /* Best-effort catch-up; live frames still flow over the socket. */
    }
  }

  async function handleServerMessage(msg: ServerMessage): Promise<void> {
    if (!session) return;
    switch (msg.type) {
      case "welcome":
      case "room.state": {
        roomRef.current = msg.room;
        setRoom(msg.room);
        if (msg.room.status === "CLOSED" || msg.room.status === "EXPIRED") {
          resetLocalSecrets();
          setUiRun(null);
        } else {
          reconcileSnapshot(msg.room);
        }
        if (msg.type === "welcome") {
          const s = secretsRef.current;
          const activeRunId = msg.room.activeRunId;
          // Only replay history for a run whose key this browser still holds.
          if (activeRunId && s && s.runId === activeRunId && s.directional) {
            void syncRunMessages(activeRunId);
          }
        }
        break;
      }
      case "run.started": {
        resetLocalSecrets();
        channelRef.current = null;
        setMessages([]);
        setChatError(null);
        seqRef.current = 0;
        setActionError(null);
        setUiRun({
          runId: msg.runId,
          runNumber: msg.runNumber,
          preset: msg.preset,
          config: msg.config,
          phase: "PREPARING",
        });
        if (session.role === "ALICE") {
          try {
            const rng = createSystemRng();
            const alice = generateAlicePhotons(msg.config.photonCount, rng);
            secretsRef.current = { runId: msg.runId, runNumber: msg.runNumber, config: msg.config, alice };
            const photons = alice.polarizations.map((polarization, index) => ({ index, polarization }));
            sendClient({ type: "sim.photons", runId: msg.runId, photons });
            sendClient({ type: "sim.alice-bases", runId: msg.runId, bases: alice.bases });
            setUiRun((prev) => (prev && prev.runId === msg.runId ? { ...prev, phase: "CHANNEL" } : prev));
          } catch (err) {
            setActionError(`Could not prepare photons: ${(err as Error).message}`);
          }
        } else {
          // Bob seeds local secret state before sim.channel arrives so measurements attach to this run.
          secretsRef.current = { runId: msg.runId, runNumber: msg.runNumber, config: msg.config };
        }
        break;
      }
      case "sim.channel": {
        if (session.role !== "BOB") break;
        const current = secretsRef.current;
        if (!current || current.runId !== msg.runId) break;
        try {
          const rng = createSystemRng();
          const bases = generateRandomBases(msg.photons.length, rng);
          const bits = measurePhotons(msg.photons, bases, rng);
          current.bobBases = bases;
          current.bobBits = bits;
          current.receivedPolarizations = msg.photons.map((p) => p.polarization);
          sendClient({ type: "sim.bob-bases", runId: msg.runId, bases });
          setUiRun((prev) => (prev && prev.runId === msg.runId ? { ...prev, phase: "MEASURING" } : prev));
        } catch (err) {
          setActionError(`Could not measure photons: ${(err as Error).message}`);
        }
        break;
      }
      case "sim.eveTrace": {
        const info: ChannelInfo = {
          interceptedCount: msg.interceptedCount,
          disturbedCount: msg.disturbedCount,
          noiseFlipped: msg.noiseFlipped,
          eveTrace: msg.eveTrace,
          disturbedIndices: msg.disturbedIndices,
        };
        channelRef.current = info;
        setUiRun((prev) =>
          prev && prev.runId === msg.runId
            ? {
                ...prev,
                phase: prev.phase === "PREPARING" ? "CHANNEL" : prev.phase,
                channel: info,
              }
            : prev,
        );
        break;
      }
      case "sim.sifted": {
        const s = secretsRef.current;
        if (!s || s.runId !== msg.runId) break;
        let bits: Bit[] | null = null;
        if (session.role === "ALICE" && s.alice) bits = msg.matchedIndices.map((i) => s.alice!.bits[i]);
        if (session.role === "BOB" && s.bobBits) bits = msg.matchedIndices.map((i) => s.bobBits![i]);
        if (!bits) break;
        s.sifted = bits;
        s.remaining = removeSample(bits, msg.sampleIndices);
        const sampleBits = msg.sampleIndices.map((i) => bits![i]);

        let trace: TraceRow[] | undefined;
        try {
          const ch = channelRef.current;
          trace = buildTraceRows({
            role: session.role,
            aliceBits: s.alice?.bits,
            aliceBases: s.alice?.bases,
            alicePolarizations: s.alice?.polarizations,
            bobBases: s.bobBases,
            bobBits: s.bobBits,
            receivedPolarizations: s.receivedPolarizations,
            sifted: {
              matchedIndices: msg.matchedIndices,
              sampleIndices: msg.sampleIndices,
              aliceBases: msg.aliceBases,
              bobBases: msg.bobBases,
            },
            eveTrace: ch?.eveTrace ?? [],
            noiseFlipped: ch?.noiseFlipped ?? [],
            disturbedIndices: ch?.disturbedIndices ?? [],
            blockSize: s.config.blockSize,
          });
        } catch (err) {
          setActionError(`Could not build photon trace: ${(err as Error).message}`);
        }

        setUiRun((prev) =>
          prev && prev.runId === msg.runId
            ? {
                ...prev,
                phase: "SAMPLING",
                matchedCount: msg.matchedCount,
                siftedCount: msg.siftedCount,
                sampleSize: msg.sampleIndices.length,
                sampleIndices: msg.sampleIndices,
                trace,
              }
            : prev,
        );
        sendClient({ type: "sim.sample", runId: msg.runId, bits: sampleBits });
        break;
      }
      case "sim.qber": {
        setUiRun((prev) =>
          prev && prev.runId === msg.runId
            ? {
                ...prev,
                phase: msg.decision === "ACCEPT" ? "RECONCILING" : "ABORTED",
                qber: {
                  mismatches: msg.mismatches,
                  sampleSize: msg.sampleSize,
                  qber: msg.qber,
                  threshold: msg.threshold,
                  decision: msg.decision,
                },
                message:
                  msg.decision === "ABORT"
                    ? `Disturbance detected — QBER ${formatPercent(msg.qber)} is at or above the ${formatPercent(msg.threshold)} threshold. Key discarded; chat stays locked.`
                    : undefined,
              }
            : prev,
        );
        const s = secretsRef.current;
        if (msg.decision === "ABORT") {
          resetLocalSecrets();
        } else if (s && s.runId === msg.runId && s.remaining) {
          const blocks = computeBlockParities(s.remaining, s.config.blockSize);
          s.blocks = blocks;
          sendClient({ type: "sim.parity", runId: msg.runId, blocks });
        }
        break;
      }
      case "sim.reconcile": {
        setUiRun((prev) =>
          prev && prev.runId === msg.runId
            ? {
                ...prev,
                phase: msg.sufficient ? "CONFIRMING" : "INSUFFICIENT",
                reconcile: {
                  keptBlocks: msg.keptBlocks,
                  discardedBlocks: msg.discardedBlocks,
                  disclosedParityBits: msg.disclosedParityBits,
                  keptBitsCount: msg.keptBitsCount,
                  usableSecretBits: msg.usableSecretBits,
                  minUsableSecretBits: msg.minUsableSecretBits,
                  sufficient: msg.sufficient,
                },
                message: msg.sufficient
                  ? undefined
                  : `Insufficient secret material after reconciliation (${msg.usableSecretBits} usable bits; need ${msg.minUsableSecretBits}). Rerun with more photons.`,
              }
            : prev,
        );
        const current = secretsRef.current;
        if (!msg.sufficient) {
          if (current && current.runId === msg.runId) resetLocalSecrets();
          break;
        }
        if (!current || current.runId !== msg.runId || !current.remaining || !current.blocks) break;
        try {
          const keptBits = extractKeptBits(current.remaining, current.blocks, msg.keptBlocks);
          if (keptBits.length < 256 || msg.usableSecretBits < msg.minUsableSecretBits) {
            setActionError("Insufficient secret material — key not derived.");
            break;
          }
          const finalKey = await deriveFinalKey(keptBits, msg.runId);
          const fingerprint = await keyFingerprint(finalKey);
          const tag = await deriveConfirmationTag(finalKey, msg.transcript);
          const directional = await deriveDirectionalKeys(finalKey, msg.runId);
          const latest = secretsRef.current;
          if (!latest || latest.runId !== msg.runId) break;
          // The raw key stays in refs and is not added to render state until key.confirmed matches.
          latest.finalKey = finalKey;
          latest.directional = directional;
          latest.fingerprint = fingerprint;
          setUiRun((prev) => (prev && prev.runId === msg.runId ? { ...prev, fingerprint } : prev));
          sendClient({ type: "key.confirm", runId: msg.runId, fingerprint, tag });
        } catch (err) {
          setActionError(`Key derivation failed: ${(err as Error).message}`);
        }
        break;
      }
      case "key.confirmed": {
        if (applyKeyConfirmed(msg.runId, msg.fingerprint, msg.confirmedBy)) break;
        resetLocalSecrets();
        setUiRun((prev) =>
          prev && prev.runId === msg.runId
            ? {
                ...prev,
                phase: "CONFIRM_FAILED",
                message: "The confirmed fingerprint does not match this browser's key. Chat stays locked.",
              }
            : prev,
        );
        break;
      }
      case "run.finished": {
        if (msg.decision !== "ACCEPTED") {
          resetLocalSecrets();
          const phase =
            msg.decision === "CONFIRMATION_FAILED"
              ? "CONFIRM_FAILED"
              : msg.decision === "INSUFFICIENT_DATA"
                ? "INSUFFICIENT"
                : "ABORTED";
          setUiRun((prev) =>
            prev && prev.runId === msg.runId
              ? {
                  ...prev,
                  phase,
                  finalDecision: msg.decision,
                  message: msg.failureReason ?? prev.message ?? "Run failed; chat stays locked.",
                }
              : prev,
          );
        }
        break;
      }
      case "chat.message": {
        await handleIncomingChat(msg.message);
        break;
      }
      case "chat.ack": {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.messageId ? { ...m, delivered: msg.delivered, status: msg.delivered ? "delivered" : m.status } : m,
          ),
        );
        break;
      }
      case "chat.locked": {
        setChatError(msg.reason);
        break;
      }
      case "error": {
        setActionError(`${msg.code}: ${msg.message}`);
        break;
      }
      case "pong":
        break;
    }
  }

  handlerRef.current = (msg: ServerMessage) => {
    void handleServerMessage(msg);
  };

  useEffect(() => {
    if (!session) return;
    stoppedRef.current = false;
    // disposed is scoped to this effect run. React StrictMode mounts effects twice in
    // development; it prevents a stale socket's close from scheduling a reconnect.
    let disposed = false;
    let retryTimer: number | undefined;
    let currentSocket: WebSocket | null = null;

    const open = () => {
      if (disposed || stoppedRef.current) return;
      setWsStatus("connecting");
      const ws = new WebSocket(wsUrl(session.token));
      currentSocket = ws;
      wsRef.current = ws;
      ws.onopen = () => {
        if (!disposed && wsRef.current === ws) {
          setConnectionError(null);
          setWsStatus("online");
        }
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          handlerRef.current(msg);
        } catch {
          /* ignore malformed frames */
        }
      };
      ws.onclose = (event) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
          setWsStatus("offline");
        }
        if (disposed || stoppedRef.current || currentSocket !== ws) return;
        if (event.code === 4401 || event.code === 4404 || event.code === 4000) {
          // The relay refused this session permanently; surface it instead of
          // leaving the workspace stuck on its opening state.
          setConnectionError(
            event.code === 4401
              ? "This browser's room session is no longer valid. The relay may have restarted or the room may have expired. Create or join a room to continue."
              : "This room is closed or expired. Create or join a new room to continue.",
          );
          return;
        }
        retryTimer = window.setTimeout(open, 1500);
      };
      ws.onerror = () => {
        /* onclose handles reconnection */
      };
    };
    open();

    return () => {
      disposed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      currentSocket?.close();
      if (wsRef.current === currentSocket) wsRef.current = null;
    };
  }, [session?.token]);

  const startRun = useCallback(
    async (preset: Preset, photonCount: number): Promise<boolean> => {
      if (!session) return false;
      setActionError(null);
      setBusy(true);
      try {
        await apiRequest<{ runId: string }>(`/api/rooms/${encodeURIComponent(session.roomId)}/runs`, {
          method: "POST",
          token: session.token,
          body: { preset, photonCount },
        });
        return true;
      } catch (err) {
        setActionError((err as Error).message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [session],
  );

  const leaveRoom = useCallback(async () => {
    if (!session) return;
    if (!window.confirm("Leave and close this room for both participants?")) return;
    try {
      await apiRequest(`/api/rooms/${encodeURIComponent(session.roomId)}/leave`, {
        method: "POST",
        token: session.token,
      });
    } catch {
      /* even if the request fails, leave locally */
    }
    resetLocalSecrets();
    channelRef.current = null;
    clearSession();
    stoppedRef.current = true;
    wsRef.current?.close();
    navigate("/");
  }, [session, navigate, resetLocalSecrets]);

  const sendChatMessage = useCallback(
    async (rawText: string): Promise<boolean> => {
      if (!session) return false;
      setChatError(null);
      const text = rawText.trim();
      if (!text) return false;
      const s = secretsRef.current;
      const unlocked =
        uiRun?.phase === "CONFIRMED" &&
        room?.status === "CHAT_ACTIVE" &&
        playback.finishedOnce &&
        s?.directional &&
        s.runId === uiRun.runId;
      if (!unlocked || !s?.directional) {
        setChatError("Chat is locked: finish a run and confirm the key first.");
        return false;
      }
      if (text.length > 2000) {
        setChatError("Message is too long (max 2000 characters).");
        return false;
      }
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setChatError("Relay is offline. Wait for reconnection and try again.");
        return false;
      }
      try {
        const messageId = crypto.randomUUID();
        const clientSeq = seqRef.current + 1;
        const aad = buildMessageAad({
          roomId: session.roomId,
          runId: s.runId,
          senderId: session.participantId,
          messageId,
          clientSeq,
        });
        const key = session.role === "ALICE" ? s.directional.aliceToBob : s.directional.bobToAlice;
        const payload = await encryptMessage(key, text, aad);
        seqRef.current = clientSeq;
        setMessages((prev) => [
          ...prev,
          {
            id: messageId,
            senderId: session.participantId,
            senderName: session.displayName,
            mine: true,
            text,
            createdAt: new Date().toISOString(),
            delivered: false,
            status: "sent",
          },
        ]);
        const sent = sendClient({
          type: "chat.message",
          runId: s.runId,
          messageId,
          clientSeq,
          iv: payload.iv,
          ciphertext: payload.ciphertext,
        });
        if (!sent) {
          setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, status: "rejected" } : m)));
          return false;
        }
        return true;
      } catch {
        setChatError("Encryption failed in this browser.");
        return false;
      }
    },
    [session, uiRun, room, playback.finishedOnce],
  );

  const peer = otherParticipant(room, session);
  const alice = room?.participants.find((p) => p.role === "ALICE");
  const bob = room?.participants.find((p) => p.role === "BOB");
  const bothOnline = Boolean(alice?.connected && bob?.connected);
  const expired = room?.status === "CLOSED" || room?.status === "EXPIRED";
  const chatUnlocked = Boolean(
    room?.status === "CHAT_ACTIVE" &&
      uiRun?.phase === "CONFIRMED" &&
      playback.finishedOnce &&
      secretsRef.current?.directional &&
      secretsRef.current.runId === uiRun.runId,
  );

  const value: RoomSessionValue = {
    session,
    room,
    wsStatus,
    connectionError,
    uiRun,
    playback,
    keyMaterial,
    messages,
    chatError,
    clearChatError: () => setChatError(null),
    actionError,
    clearActionError: () => setActionError(null),
    busy,
    peer,
    bothOnline,
    expired,
    chatUnlocked,
    startRun,
    sendChatMessage,
    leaveRoom,
  };

  return <RoomSessionContext.Provider value={value}>{children}</RoomSessionContext.Provider>;
}
