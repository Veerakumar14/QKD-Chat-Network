import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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
  PRESET_INFO,
  buildMessageAad,
  type ChatMessage,
  type ClientMessage,
  type Preset,
  type RoomConfig,
  type RoomSnapshot,
  type ServerMessage,
} from "@qkd/protocol";
import { apiRequest, clearSession, loadSession, wsUrl, type Session } from "../lib/session";
import {
  buildTraceRows,
  formatPercent,
  type ChannelInfo,
  type TraceRow,
  type UiRun,
} from "../lib/trace";
import { useTracePlayback } from "../hooks/useTracePlayback";
import SimulationWorkspace from "../components/SimulationWorkspace";
import ChatPanel, { type DisplayMessage } from "../components/ChatPanel";
import { KeyStatusCard, QberComparisonCard, TrustCard } from "../components/RoomInsights";
import {
  ActivityIcon,
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  PlayIcon,
  ShieldIcon,
  SparklesIcon,
  UsersIcon,
  XIcon,
  ZapIcon,
} from "../components/Icons";

interface LocalSecrets {
  runId: string;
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

const PHOTON_COUNTS: { value: number; hint: string }[] = [
  { value: 1400, hint: "Default" },
  { value: 2048, hint: "More headroom" },
  { value: 4096, hint: "Max" },
];

const STATUS_LABEL: Record<string, string> = {
  WAITING: "Waiting for Bob",
  READY: "Ready to run BB84",
  SIMULATING: "Simulating",
  CHAT_ACTIVE: "Chat active",
  CLOSED: "Room closed",
  EXPIRED: "Room expired",
};

type PresetKey = keyof typeof PRESET_INFO;

const PRESET_META: Record<PresetKey, { short: string; tag: string; tone: string; Icon: typeof EyeIcon }> = {
  NO_EVE: { short: "No Eve", tag: "Ideal channel", tone: "cyan", Icon: EyeOffIcon },
  EVE_FULL: { short: "Full Eve", tag: "100% intercept", tone: "red", Icon: EyeIcon },
  EVE_PARTIAL: { short: "Partial Eve", tag: "35% intercept", tone: "amber", Icon: ZapIcon },
  NOISY: { short: "Noisy channel", tag: "6% noise · no Eve", tone: "violet", Icon: ActivityIcon },
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function RoomPage() {
  const params = useParams();
  const navigate = useNavigate();
  const [session] = useState<Session | null>(() => loadSession());

  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const [wsStatus, setWsStatus] = useState<"connecting" | "online" | "offline">("connecting");
  const [uiRun, setUiRun] = useState<UiRun | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<Preset>("NO_EVE");
  const [photonCount, setPhotonCount] = useState<number>(1400);
  const [copied, setCopied] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const secretsRef = useRef<LocalSecrets | null>(null);
  const channelRef = useRef<ChannelInfo | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const scrolledRunRef = useRef<string | null>(null);
  const seqRef = useRef(0);
  const handlerRef = useRef<(msg: ServerMessage) => void>(() => undefined);
  const stoppedRef = useRef(false);

  // Bring the photon-by-photon workspace into view when a new run begins in either tab.
  useEffect(() => {
    const runId = uiRun?.runId;
    if (!runId || scrolledRunRef.current === runId) return;
    scrolledRunRef.current = runId;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    workspaceRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [uiRun?.runId]);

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
      setMessages((prev) => [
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
      ]);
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

  async function handleServerMessage(msg: ServerMessage): Promise<void> {
    if (!session) return;
    switch (msg.type) {
      case "welcome":
      case "room.state": {
        setRoom(msg.room);
        if (msg.room.status === "CLOSED" || msg.room.status === "EXPIRED") {
          secretsRef.current = null;
          setUiRun(null);
        }
        break;
      }
      case "run.started": {
        secretsRef.current = null;
        channelRef.current = null;
        setMessages([]);
        setChatError(null);
        setChatInput("");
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
            secretsRef.current = { runId: msg.runId, config: msg.config, alice };
            const photons = alice.polarizations.map((polarization, index) => ({ index, polarization }));
            sendClient({ type: "sim.photons", runId: msg.runId, photons });
            sendClient({ type: "sim.alice-bases", runId: msg.runId, bases: alice.bases });
            setUiRun((prev) => (prev && prev.runId === msg.runId ? { ...prev, phase: "CHANNEL" } : prev));
          } catch (err) {
            setActionError(`Could not prepare photons: ${(err as Error).message}`);
          }
        } else {
          // Bob must seed local secret state for this run before `sim.channel` arrives,
          // otherwise his measurement handler has no run to attach measured bits to.
          secretsRef.current = { runId: msg.runId, config: msg.config };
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
          secretsRef.current = null;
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
          if (current && current.runId === msg.runId) secretsRef.current = null;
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
        const s = secretsRef.current;
        if (s && s.runId === msg.runId && s.fingerprint === msg.fingerprint && s.directional) {
          setUiRun((prev) =>
            prev && prev.runId === msg.runId
              ? { ...prev, phase: "CONFIRMED", fingerprint: msg.fingerprint, confirmedBy: msg.confirmedBy }
              : prev,
          );
        } else {
          setUiRun((prev) =>
            prev && prev.runId === msg.runId
              ? { ...prev, phase: "CONFIRM_FAILED", message: "The confirmed fingerprint does not match this browser's key. Chat stays locked." }
              : prev,
          );
        }
        break;
      }
      case "run.finished": {
        if (msg.decision !== "ACCEPTED") {
          secretsRef.current = null;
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
          prev.map((m) => (m.id === msg.messageId ? { ...m, delivered: msg.delivered, status: msg.delivered ? "delivered" : m.status } : m)),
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
    // `disposed` is scoped to this effect run. React StrictMode mounts effects twice in
    // development; without this, the first socket's close would schedule a reconnect after
    // the second effect has already reset the shared ref, producing a reconnect storm.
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
        if (!disposed && wsRef.current === ws) setWsStatus("online");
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
        // Ignore closes from sockets replaced by a newer connection or a torn-down effect.
        if (disposed || stoppedRef.current || currentSocket !== ws) return;
        if (event.code === 4401 || event.code === 4404 || event.code === 4000) return;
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

  /* ------------------------------- user actions ------------------------------- */

  const startRun = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setActionError(null);
    setBusy(true);
    try {
      await apiRequest<{ runId: string }>(`/api/rooms/${encodeURIComponent(session.roomId)}/runs`, {
        method: "POST",
        token: session.token,
        body: { preset, photonCount },
      });
    } catch (err) {
      setActionError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    if (!session) return;
    if (!window.confirm("Leave and close this room for both participants?")) return;
    try {
      await apiRequest(`/api/rooms/${encodeURIComponent(session.roomId)}/leave`, { method: "POST", token: session.token });
    } catch {
      /* even if the request fails, leave locally */
    }
    secretsRef.current = null;
    channelRef.current = null;
    clearSession();
    stoppedRef.current = true;
    wsRef.current?.close();
    navigate("/");
  };

  const copyRoomId = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard may be blocked */
    }
  };

  const copyInvite = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join?room=${encodeURIComponent(room.id)}`);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1600);
    } catch {
      /* clipboard may be blocked */
    }
  };

  const sendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setChatError(null);
    const text = chatInput.trim();
    if (!text) return;
    const s = secretsRef.current;
    const unlocked =
      uiRun?.phase === "CONFIRMED" &&
      room?.status === "CHAT_ACTIVE" &&
      playback.finishedOnce &&
      s?.directional &&
      s.runId === uiRun.runId;
    if (!unlocked || !s?.directional) {
      setChatError("Chat is locked: finish a run and confirm the key first.");
      return;
    }
    if (text.length > 2000) {
      setChatError("Message is too long (max 2000 characters).");
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setChatError("Relay is offline. Wait for reconnection and try again.");
      return;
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
        return;
      }
      setChatInput("");
    } catch {
      setChatError("Encryption failed in this browser.");
    }
  };

  /* ---------------------------------- render --------------------------------- */

  if (!session) {
    return (
      <main className="center-page">
        <div className="card narrow auth-card">
          <span className="eyebrow">No active session</span>
          <h1>No session in this tab</h1>
          <p className="muted">
            Create a room or join one with a Room ID. Each browser tab holds its own participant session in
            sessionStorage.
          </p>
          <div className="cta-row">
            <Link className="btn primary" to="/create">
              Create room
            </Link>
            <Link className="btn ghost" to="/join">
              Join room
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (params.roomId !== session.roomId) {
    return (
      <main className="center-page">
        <div className="card narrow auth-card">
          <span className="eyebrow">Wrong room</span>
          <h1>This tab belongs to another room</h1>
          <p className="muted">
            This browser tab is authenticated for <code>{session.roomId}</code>.
          </p>
          <Link className="btn primary" to={`/room/${session.roomId}`}>
            Go to my room
          </Link>
        </div>
      </main>
    );
  }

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
  const playbackActive = Boolean(uiRun && !playback.finished);
  const completedRuns = (room?.runs ?? []).filter((r) => r.status === "COMPLETED" && r.qber !== null);
  const latestCompleted =
    [...(room?.runs ?? [])].reverse().find((r) => r.status === "COMPLETED") ?? null;
  const selectedPreset = PRESET_INFO[preset as PresetKey];
  const roomStatusLabel =
    room?.status === "CHAT_ACTIVE" && uiRun?.phase === "CONFIRMED" && !playback.finishedOnce
      ? "Key confirmed · streaming trace"
      : room
        ? (STATUS_LABEL[room.status] ?? room.status)
        : "";

  return (
    <div className="page room-page">
      <header className="topbar room-topbar">
        <Link to="/" className="brand" aria-label="QKD Chat Network home">
          <span className="brand-mark" aria-hidden="true">
            ⌬
          </span>
          <span>
            QKD <strong>Chat Network</strong>
          </span>
        </Link>
        <div className="topbar-right">
          <span className={`conn-pill ${wsStatus}`}>
            <span className="dot" aria-hidden="true" />
            {wsStatus === "online" ? "Relay connected" : wsStatus === "connecting" ? "Connecting…" : "Relay offline"}
          </span>
          <button className="btn ghost small" onClick={leaveRoom} type="button">
            Leave room
          </button>
        </div>
      </header>

      <main className="room-main">
        {actionError && (
          <div className="notice error row-between" role="alert">
            <span>
              <AlertIcon size={14} /> {actionError}
            </span>
            <button className="link-btn icon-close" onClick={() => setActionError(null)} type="button" aria-label="Dismiss error">
              <XIcon size={14} />
            </button>
          </div>
        )}

        {!room ? (
          <div className="card">
            <div className="section-head">
              <div>
                <span className="eyebrow">Connecting</span>
                <h2>Connecting to the relay…</h2>
                <p className="muted">Loading the room state and opening the encrypted WebSocket channel.</p>
              </div>
            </div>
            <div className="loading-lane" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : expired ? (
          <div className="card narrow ended-card">
            <h1>{room.status === "EXPIRED" ? "Room expired" : "Room closed"}</h1>
            <p className="muted">
              This room is no longer active and any session keys held by connected browsers were cleared. There is no
              plaintext or key material stored on the relay.
            </p>
            <Link
              className="btn primary"
              to="/"
              onClick={() => {
                clearSession();
              }}
            >
              Return home
            </Link>
          </div>
        ) : (
          <>
            {/* Room header */}
            <section className="card room-head" aria-label="Room overview">
              <div className="room-head-left">
                <span className="eyebrow">
                  <LockIcon size={12} /> Private room · exactly 2 seats
                </span>
                <div className="room-code-row">
                  <code className="room-code">{room.id}</code>
                  <button className={`btn ghost small copy-btn ${copied ? "copied" : ""}`} onClick={copyRoomId} type="button">
                    {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                    {copied ? "Copied" : "Copy Room ID"}
                  </button>
                </div>
                <div className="room-meta">
                  <span className={`status-badge status-${room.status.toLowerCase()}`}>
                    <i className="meta-dot" aria-hidden="true" />
                    {roomStatusLabel}
                  </span>
                  <span className="meta-item">
                    <ClockIcon size={13} /> Expires {formatTime(room.expiresAt)}
                  </span>
                  <span className="meta-item">
                    <UsersIcon size={13} /> {room.participants.length}/2 joined
                  </span>
                </div>
              </div>
              <div className="participants">
                {(["ALICE", "BOB"] as const).map((role) => {
                  const p = role === "ALICE" ? alice : bob;
                  return (
                    <div className={`participant ${p?.connected ? "online" : ""}`} key={role}>
                      <div className={`avatar ${role.toLowerCase()}`} aria-hidden="true">
                        {p ? p.displayName.slice(0, 1).toUpperCase() : role === "ALICE" ? "A" : "B"}
                      </div>
                      <div className="participant-copy">
                        <div className="participant-name">
                          {p ? p.displayName : role === "BOB" ? "Waiting for Bob…" : "Empty slot"}
                          {p?.id === session.participantId && <span className="you-tag">you</span>}
                        </div>
                        <div className="participant-role">
                          {role === "ALICE" ? "Alice · room creator" : "Bob · invitee"}
                          <span className={`presence ${p?.connected ? "on" : "off"}`}>
                            <i aria-hidden="true" />
                            {p?.connected ? "Online" : p ? "Offline" : "Not joined"}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {room.status === "WAITING" && (
              <section className="waiting-banner" aria-label="Invite Bob">
                <span className="waiting-icon" aria-hidden="true">
                  <UsersIcon size={20} />
                </span>
                <div className="waiting-copy">
                  <strong>Waiting for Bob to join</strong>
                  <p>
                    Share Room ID <code>{room.id}</code> and the room password with Bob. On his device he opens{" "}
                    <code>/join?room={room.id}</code> and enters the same password.
                  </p>
                </div>
                <button className="btn ghost small" onClick={copyInvite} type="button">
                  {copiedInvite ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  {copiedInvite ? "Invite copied" : "Copy invite link"}
                </button>
              </section>
            )}

            <div className="room-grid">
              <div className="col-main">
                {/* Run controls */}
                <section className="card run-card" aria-label="Run controls">
                  <div className="section-head">
                    <div>
                      <span className="eyebrow">Experiment controls</span>
                      <h2>BB84 simulation run</h2>
                      <p className="muted small">
                        Both browsers must be online. Pick an Eve scenario and photon budget, then watch the key form
                        photon by photon.
                      </p>
                    </div>
                    <span className="policy-chip">
                      <ShieldIcon size={13} /> 11% QBER line · 256-bit key
                    </span>
                  </div>

                  {room.status === "WAITING" ? (
                    <div className="run-unavailable">
                      <p className="muted">
                        A run can start once Bob has joined and both browser tabs show <strong>Online</strong>.
                      </p>
                    </div>
                  ) : room.status === "SIMULATING" ? (
                    <div className="run-unavailable">
                      <span className="pulse-dot" aria-hidden="true" />
                      <p className="muted">A run is in progress. The synchronized trace is streaming in the workspace below.</p>
                    </div>
                  ) : !bothOnline ? (
                    <p className="notice warn">
                      <AlertIcon size={14} /> Both participants must be online to run the protocol or chat. Waiting for
                      the peer connection to return.
                    </p>
                  ) : playbackActive ? (
                    <div className="notice info row-between playback-notice">
                      <span>
                        <SparklesIcon size={14} /> The trace is still streaming in the workspace below.
                      </span>
                      <button className="btn ghost small" onClick={playback.skipToEnd} type="button">
                        Skip to result
                      </button>
                    </div>
                  ) : (
                    <form className="run-form" onSubmit={startRun}>
                      <fieldset className="preset-fieldset" disabled={busy}>
                        <legend>Experiment preset</legend>
                        <div className="preset-grid">
                          {(Object.keys(PRESET_INFO) as PresetKey[]).map((key) => {
                            const meta = PRESET_META[key];
                            const Icon = meta.Icon;
                            return (
                              <label
                                key={key}
                                className={`preset-option preset-${meta.tone} ${preset === key ? "selected" : ""}`}
                              >
                                <input
                                  type="radio"
                                  name="preset"
                                  value={key}
                                  checked={preset === key}
                                  onChange={() => setPreset(key)}
                                />
                                <span className="preset-icon" aria-hidden="true">
                                  <Icon size={17} />
                                </span>
                                <span className="preset-copy">
                                  <strong>{meta.short}</strong>
                                  <small>{meta.tag}</small>
                                </span>
                                <span className="preset-check" aria-hidden="true">
                                  {preset === key && <CheckIcon size={12} />}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>

                      <div className="run-options-row">
                        <fieldset className="count-fieldset" disabled={busy}>
                          <legend>Photons prepared</legend>
                          <div className="count-chips">
                            {PHOTON_COUNTS.map((c) => (
                              <label key={c.value} className={`count-chip ${photonCount === c.value ? "selected" : ""}`}>
                                <input
                                  type="radio"
                                  name="photonCount"
                                  value={c.value}
                                  checked={photonCount === c.value}
                                  onChange={() => setPhotonCount(c.value)}
                                />
                                <strong>{c.value}</strong>
                                <small>{c.hint}</small>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <button className="btn primary run-btn" disabled={busy} type="submit">
                          <PlayIcon size={15} />
                          {busy
                            ? "Starting…"
                            : room.status === "CHAT_ACTIVE"
                              ? "New run · rotate key"
                              : "Start BB84 run"}
                        </button>
                      </div>

                      <p className="small preset-note">
                        <strong>{selectedPreset.label}.</strong> {selectedPreset.description}
                      </p>
                      <p className="small muted policy-line">
                        Policy: 10% sift sample · 11% QBER threshold · ≥ 512 sifted target · exact 256-bit key after ≥ 320
                        usable bits. First run takes a moment while the trace streams.
                      </p>
                    </form>
                  )}
                </section>

                {/* Simulation workspace */}
                <div className="workspace-anchor" ref={workspaceRef}>
                  <SimulationWorkspace
                    run={uiRun}
                    playback={playback}
                    role={session.role}
                    roomStatus={room.status}
                    latestRun={latestCompleted}
                  />
                </div>

                {/* Chat */}
                <ChatPanel
                  unlocked={chatUnlocked}
                  messages={messages}
                  chatError={chatError}
                  chatInput={chatInput}
                  setChatInput={setChatInput}
                  onSend={sendChat}
                  peerName={peer?.displayName ?? "your partner"}
                  runNumber={uiRun?.runNumber}
                  fingerprint={uiRun?.fingerprint}
                />
              </div>

              <aside className="col-side">
                <KeyStatusCard run={uiRun} step={uiRun ? playback.step : null} chatUnlocked={chatUnlocked} />
                <QberComparisonCard runs={completedRuns} />
                <TrustCard />
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
