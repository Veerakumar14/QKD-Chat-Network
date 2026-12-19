import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { DisplayMessage, WsStatus } from "../context/RoomSessionContext";
import { formatClock } from "../lib/room";
import {
  FlaskIcon,
  KeyIcon,
  LockIcon,
  SendIcon,
  ShieldCheckIcon,
  UnlockIcon,
  WifiIcon,
  XIcon,
} from "./Icons";

interface Props {
  unlocked: boolean;
  messages: DisplayMessage[];
  chatError: string | null;
  onClearError: () => void;
  onSend: (text: string) => Promise<boolean>;
  peerName: string;
  runNumber?: number;
  fingerprint?: string;
  wsStatus: WsStatus;
  senderLabel: string;
}

export default function EncryptedChat({
  unlocked,
  messages,
  chatError,
  onClearError,
  onSend,
  peerName,
  runNumber,
  fingerprint,
  wsStatus,
  senderLabel,
}: Props) {
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, unlocked]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!unlocked || sending) return;
    const text = input.trim();
    if (!text) return;
    setSending(true);
    try {
      const ok = await onSend(text);
      if (ok) setInput("");
    } finally {
      setSending(false);
    }
  };

  const online = wsStatus === "online";
  const canSend = unlocked && online && input.trim().length > 0 && !sending;

  return (
    <section className="panel encrypted-chat" aria-label="Encrypted chat">
      <div className="chat-head">
        <div className="chat-peer">
          <span className="avatar peer-avatar" aria-hidden="true">
            {peerName.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h2>{peerName || "Your partner"}</h2>
            <span className="chat-peer-sub">
              <ShieldCheckIcon size={13} /> End-to-end payload encryption · AES-256-GCM
            </span>
          </div>
        </div>
        <div className="chat-head-badges">
          <span className={`conn-pill ${wsStatus}`}>
            <WifiIcon size={12} />
            {online ? "Relay online" : wsStatus === "connecting" ? "Connecting…" : "Relay offline"}
          </span>
          <span className={`lock-pill ${unlocked ? "unlocked" : "locked"}`}>
            {unlocked ? <UnlockIcon size={13} /> : <LockIcon size={13} />}
            {unlocked ? "Unlocked" : "Locked"}
          </span>
        </div>
      </div>

      {!unlocked ? (
        <div className="locked-panel">
          <div className="lock-orb" aria-hidden="true">
            <LockIcon size={26} />
          </div>
          <h3>Chat is locked</h3>
          <p className="muted">
            Chat unlocks only after a BB84 run passes the QBER policy, both browsers derive the same 256-bit key, and both
            confirm it. Finish the trace playback to unlock.
          </p>
          <div className="locked-steps" aria-hidden="true">
            <span>
              <i>1</i> Run BB84
            </span>
            <span>
              <i>2</i> Confirm key
            </span>
            <span>
              <i>3</i> Chat unlocks
            </span>
          </div>
          <Link to="/lab" className="btn secondary small">
            <FlaskIcon size={14} /> Open BB84 Laboratory
          </Link>
        </div>
      ) : (
        <>
          <div className="chat-key-bar">
            <span className="chat-key-chip">
              <KeyIcon size={13} /> Run #{runNumber ?? "—"} key active
            </span>
            {fingerprint && (
              <span className="chat-fp">
                fingerprint <code>{fingerprint}</code>
              </span>
            )}
          </div>

          {chatError && (
            <div className="notice error row-between" role="alert">
              <span>{chatError}</span>
              <button type="button" className="icon-btn" onClick={onClearError} aria-label="Dismiss chat error">
                <XIcon size={14} />
              </button>
            </div>
          )}

          <div className="messages" ref={listRef} aria-live="polite" aria-label="Message history">
            {messages.length === 0 ? (
              <div className="empty-chat">
                <span className="empty-chat-icon" aria-hidden="true">
                  <LockIcon size={18} />
                </span>
                <p className="muted">
                  No messages yet. Say hello to {peerName || "your partner"} — your message is encrypted in this browser
                  before it leaves for the relay.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div className={`bubble-row ${m.mine ? "mine" : "theirs"}`} key={m.id}>
                  {!m.mine && (
                    <span className="bubble-avatar" aria-hidden="true">
                      {m.senderName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <div className={`bubble ${m.status === "rejected" ? "rejected" : ""}`}>
                    <div className="bubble-meta">
                      <strong>{m.mine ? senderLabel : m.senderName}</strong>
                      <span>{formatClock(m.createdAt)}</span>
                    </div>
                    <div className="bubble-text">{m.text}</div>
                    {m.mine && (
                      <div className={`bubble-status ${m.status === "rejected" ? "bad" : m.delivered ? "ok" : ""}`}>
                        {m.status === "rejected"
                          ? "Rejected by relay"
                          : m.delivered
                            ? "Delivered · decrypted by peer"
                            : "Sent as ciphertext · awaiting acknowledgement"}
                      </div>
                    )}
                    {!m.mine && m.status === "rejected" && <div className="bubble-status bad">Not acknowledged</div>}
                  </div>
                </div>
              ))
            )}
          </div>

          <form className="composer" onSubmit={submit}>
            <label className="sr-only" htmlFor="chat-input">
              Message
            </label>
            <input
              id="chat-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={online ? `Message ${peerName || "your partner"}…` : "Relay offline — reconnecting…"}
              maxLength={2000}
              autoComplete="off"
              disabled={!online}
            />
            <button className="btn primary send-btn" type="submit" disabled={!canSend}>
              <SendIcon size={15} />
              {sending ? "Encrypting…" : "Send encrypted"}
            </button>
          </form>
          <p className="small muted chat-foot">
            Each message uses a fresh 96-bit nonce and associated data binding room, run, sender, message ID and sequence.
            Keys stay in this tab&apos;s memory only.
          </p>
        </>
      )}
    </section>
  );
}
