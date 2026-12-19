import { useState } from "react";
import { Link } from "react-router-dom";
import { useRoomSession } from "../context/RoomSessionContext";
import EncryptedChat from "../components/EncryptedChat";
import RoomParticipants from "../components/RoomParticipants";
import {
  CheckIcon,
  ClockIcon,
  CopyIcon,
  FlaskIcon,
  KeyIcon,
  LockIcon,
  LogOutIcon,
  ShieldCheckIcon,
  ShieldIcon,
  UnlockIcon,
  UsersIcon,
  WifiIcon,
} from "../components/Icons";
import { ROOM_STATUS_LABEL, formatClock } from "../lib/room";

export default function ChatPage() {
  const {
    session,
    room,
    wsStatus,
    uiRun,
    playback,
    keyMaterial,
    messages,
    chatError,
    clearChatError,
    chatUnlocked,
    peer,
    bothOnline,
    sendChatMessage,
    leaveRoom,
  } = useRoomSession();
  const [copiedRoom, setCopiedRoom] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  if (!session || !room) return null;

  const copyRoom = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.id);
      setCopiedRoom(true);
      window.setTimeout(() => setCopiedRoom(false), 1600);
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

  const confirmed =
    chatUnlocked ||
    (uiRun?.phase === "CONFIRMED" && Boolean(keyMaterial) && Boolean(playback.finishedOnce));
  const fingerprint = confirmed ? keyMaterial?.fingerprint : undefined;
  const encryptionStatus = chatUnlocked
    ? "Keys active in browser memory"
    : confirmed
      ? "Key confirmed · unlocking after trace"
      : uiRun && ["ABORTED", "INSUFFICIENT", "CONFIRM_FAILED"].includes(uiRun.phase)
        ? "Locked · run failed, key discarded"
        : "Locked · awaiting confirmed key";
  const messageStatus = chatUnlocked
    ? messages.length > 0
      ? `${messages.length} message${messages.length === 1 ? "" : "s"} · ciphertext only on relay`
      : "Ready · fresh nonce per message"
    : "Unavailable until chat unlocks";

  return (
    <div className="chat-page">
      <div className="chat-grid">
        <aside className="chat-side">
          <section className="panel chat-room-card" aria-label="Room details">
            <div className="panel-heading-row">
              <div>
                <span className="eyebrow">
                  <ShieldIcon size={12} /> Private room
                </span>
                <h2>Room</h2>
              </div>
              <span className={`pill pill-${room.status === "CHAT_ACTIVE" ? "good" : room.status === "SIMULATING" ? "active" : "muted"}`}>
                {ROOM_STATUS_LABEL[room.status]}
              </span>
            </div>

            <div className="room-id-row">
              <code>{room.id}</code>
              <button type="button" className="icon-btn" onClick={copyRoom} aria-label="Copy Room ID" title="Copy Room ID">
                {copiedRoom ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              </button>
            </div>

            <div className="room-meta-list">
              <span>
                <WifiIcon size={13} />
                {wsStatus === "online" ? "Relay connected" : wsStatus === "connecting" ? "Connecting…" : "Relay offline"}
              </span>
              <span>
                <UsersIcon size={13} /> {room.participants.length}/2 participants
                {bothOnline ? " · both online" : " · waiting for peer"}
              </span>
              <span>
                <ClockIcon size={13} /> Expires {formatClock(room.expiresAt)}
              </span>
            </div>

            <RoomParticipants room={room} session={session} />

            {room.status === "WAITING" && (
              <div className="invite-box">
                <p className="small">Waiting for Bob. Share the Room ID and password, or copy an invite link.</p>
                <button type="button" className="btn secondary small" onClick={copyInvite}>
                  {copiedInvite ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  {copiedInvite ? "Invite copied" : "Copy invite link"}
                </button>
              </div>
            )}
          </section>

          <section className="panel chat-key-status" aria-label="Key confirmation status">
            <div className="panel-heading-row">
              <div>
                <span className="eyebrow">Key confirmation</span>
                <h2>Chat access</h2>
              </div>
              <span className={`lock-pill ${chatUnlocked ? "unlocked" : "locked"}`}>
                {chatUnlocked ? <UnlockIcon size={13} /> : <LockIcon size={13} />}
                {chatUnlocked ? "Unlocked" : "Locked"}
              </span>
            </div>

            <div className={`key-status-line ${chatUnlocked ? "good" : confirmed ? "warn" : ""}`}>
              {chatUnlocked ? <ShieldCheckIcon size={16} /> : confirmed ? <KeyIcon size={16} /> : <LockIcon size={16} />}
              <div>
                <strong>
                  {chatUnlocked
                    ? "Both browsers confirmed the same key"
                    : confirmed
                      ? "Key confirmed — finishing trace playback"
                      : "No confirmed key in this tab"}
                </strong>
                <small>
                  {chatUnlocked
                    ? `Run #${uiRun?.runNumber} · 256-bit AES key active`
                    : confirmed
                      ? "Chat unlocks when trace playback reaches the end."
                      : "Complete a BB84 run and key confirmation in the laboratory."}
                </small>
              </div>
            </div>

            {!chatUnlocked && (
              <Link to="/lab" className="btn secondary small full-width">
                <FlaskIcon size={14} /> Open BB84 Laboratory
              </Link>
            )}
          </section>

          <button type="button" className="btn ghost danger-ghost chat-leave" onClick={() => void leaveRoom()}>
            <LogOutIcon size={15} />
            Leave room
          </button>
        </aside>

        <div className="chat-main">
          <EncryptedChat
            unlocked={chatUnlocked}
            messages={messages}
            chatError={chatError}
            onClearError={clearChatError}
            onSend={sendChatMessage}
            peerName={peer?.displayName ?? "your partner"}
            runNumber={uiRun?.runNumber}
            fingerprint={fingerprint ?? uiRun?.fingerprint}
            wsStatus={wsStatus}
            senderLabel="You"
          />

          <section className="panel security-info" aria-label="Chat security information">
            <div className="panel-heading-row">
              <div>
                <span className="eyebrow">Protocol details</span>
                <h2>Security information</h2>
              </div>
              <span className="policy-chip">
                <ShieldCheckIcon size={13} /> Relay stores ciphertext only
              </span>
            </div>

            <div className="security-grid">
              <div className="security-cell">
                <span>Cipher suite</span>
                <strong className={chatUnlocked ? "stat-good" : ""}>
                  {chatUnlocked ? "AES-256-GCM active" : "AES-256-GCM standby"}
                </strong>
                <small>Directional keys from confirmed run</small>
              </div>
              <div className="security-cell">
                <span>Current run ID</span>
                <code className="break-code">{uiRun?.runId ?? "—"}</code>
                <small>{uiRun ? `Run #${uiRun.runNumber} · ${uiRun.preset}` : "No run in this session"}</small>
              </div>
              <div className="security-cell">
                <span>Encryption status</span>
                <strong>{encryptionStatus}</strong>
                <small>Raw keys never leave this browser</small>
              </div>
              <div className="security-cell">
                <span>Key fingerprint</span>
                <code className="break-code">{fingerprint ?? "—"}</code>
                <small>{fingerprint ? "SHA-256 · first 8 bytes" : "Shown after confirmation"}</small>
              </div>
              <div className="security-cell">
                <span>Message encryption</span>
                <strong>{messageStatus}</strong>
                <small>Fresh 96-bit nonce + AAD binding per message</small>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
