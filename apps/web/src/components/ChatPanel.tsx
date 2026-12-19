import { useEffect, useRef, type FormEvent } from "react";
import { LockIcon, SendIcon, UnlockIcon, KeyIcon } from "./Icons";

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

interface ChatPanelProps {
  unlocked: boolean;
  messages: DisplayMessage[];
  chatError: string | null;
  chatInput: string;
  setChatInput: (value: string) => void;
  onSend: (e: FormEvent) => void;
  peerName: string;
  runNumber?: number;
  fingerprint?: string;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function ChatPanel({
  unlocked,
  messages,
  chatError,
  chatInput,
  setChatInput,
  onSend,
  peerName,
  runNumber,
  fingerprint,
}: ChatPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, unlocked]);

  return (
    <section className="card chat-card" aria-label="Encrypted chat">
      <div className="section-head">
        <div>
          <span className="eyebrow">End-to-end payload encryption</span>
          <h2>Encrypted chat</h2>
          <p className="muted small">
            AES-256-GCM in the browser · directional keys from the confirmed run · the relay stores ciphertext only
          </p>
        </div>
        <span className={`lock-pill ${unlocked ? "unlocked" : "locked"}`}>
          {unlocked ? <UnlockIcon size={13} /> : <LockIcon size={13} />}
          {unlocked ? "Unlocked" : "Locked"}
        </span>
      </div>

      {!unlocked ? (
        <div className="locked-panel">
          <div className="lock-orb" aria-hidden="true">
            <LockIcon size={26} />
          </div>
          <h3>Chat is locked</h3>
          <p className="muted">
            Chat unlocks only after a BB84 run passes the QBER policy, both browsers derive the same 256-bit key, and
            both confirm its fingerprint. Keys live in memory only and are cleared on reload.
          </p>
          <div className="locked-steps" aria-hidden="true">
            <span><i>1</i> Run BB84</span>
            <span><i>2</i> Confirm key</span>
            <span><i>3</i> Chat unlocks</span>
          </div>
        </div>
      ) : (
        <>
          <div className="chat-key-bar">
            <span className="chat-key-chip">
              <KeyIcon size={13} /> Run #{runNumber} key active
            </span>
            {fingerprint && (
              <span className="chat-fp">
                fingerprint <code>{fingerprint}</code>
              </span>
            )}
          </div>

          {chatError && (
            <div className="notice error" role="alert">
              {chatError}
            </div>
          )}

          <div className="messages" ref={listRef} aria-live="polite">
            {messages.length === 0 ? (
              <div className="empty-chat">
                <span className="empty-chat-icon" aria-hidden="true">
                  <LockIcon size={18} />
                </span>
                <p className="muted">
                  No messages yet. Say hello to {peerName || "your partner"} — your message is encrypted in this browser
                  before it reaches the relay.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div className={`bubble-row ${m.mine ? "mine" : "theirs"}`} key={m.id}>
                  {!m.mine && <span className="bubble-avatar" aria-hidden="true">{m.senderName.slice(0, 1).toUpperCase()}</span>}
                  <div className={`bubble ${m.status === "rejected" ? "rejected" : ""}`}>
                    <div className="bubble-meta">
                      <strong>{m.mine ? "You" : m.senderName}</strong>
                      <span>{formatTime(m.createdAt)}</span>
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

          <form className="composer" onSubmit={onSend}>
            <label className="sr-only" htmlFor="chat-input">
              Message
            </label>
            <input
              id="chat-input"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Message ${peerName || "your partner"}…`}
              maxLength={2000}
              autoComplete="off"
            />
            <button className="btn primary send-btn" type="submit" disabled={!chatInput.trim()}>
              <SendIcon size={15} />
              Send encrypted
            </button>
          </form>
          <p className="small muted chat-foot">
            Each message uses a fresh 96-bit nonce and associated data binding room, run, sender, message ID and
            sequence. Keys are held in memory in this tab only.
          </p>
        </>
      )}
    </section>
  );
}
