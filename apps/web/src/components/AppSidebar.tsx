import { useState } from "react";
import { NavLink } from "react-router-dom";
import { useRoomSession } from "../context/RoomSessionContext";
import { ROOM_STATUS_LABEL, formatClock } from "../lib/room";
import Brand from "./Brand";
import RoomParticipants from "./RoomParticipants";
import {
  BarChartIcon,
  BookOpenIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  FileTextIcon,
  FlaskIcon,
  HomeIcon,
  LockIcon,
  LogOutIcon,
  MessageIcon,
  ShieldIcon,
  UnlockIcon,
  WifiIcon,
  XIcon,
} from "./Icons";

const WORKSPACE_LINKS = [
  { to: "/lab", label: "BB84 Laboratory", Icon: FlaskIcon, end: true },
  { to: "/analysis", label: "QBER Analytics", Icon: BarChartIcon, end: true },
  { to: "/chat", label: "Secure Chat", Icon: MessageIcon, end: true },
];

const LEARN_LINKS = [
  { to: "/how-it-works", label: "How It Works", Icon: BookOpenIcon },
  { to: "/docs", label: "Documentation", Icon: FileTextIcon },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function AppSidebar({ open, onClose }: Props) {
  const { session, room, wsStatus, chatUnlocked, leaveRoom } = useRoomSession();
  const [copied, setCopied] = useState(false);

  if (!session || !room) return null;

  const copyRoom = async () => {
    try {
      await navigator.clipboard.writeText(room.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard may be blocked */
    }
  };

  return (
    <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Room navigation">
      <div className="sidebar-head">
        <Brand compact />
        <button type="button" className="icon-btn sidebar-close" onClick={onClose} aria-label="Close navigation">
          <XIcon size={18} />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Workspace">
        <span className="sidebar-label">Workspace</span>
        {WORKSPACE_LINKS.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="sidebar-link" onClick={onClose}>
            <Icon size={17} />
            <span>{label}</span>
            {to === "/chat" && (
              <span className={`nav-state ${chatUnlocked ? "unlocked" : "locked"}`}>
                {chatUnlocked ? <UnlockIcon size={12} /> : <LockIcon size={12} />}
                {chatUnlocked ? "Open" : "Locked"}
              </span>
            )}
          </NavLink>
        ))}

        <span className="sidebar-label">Learn</span>
        <NavLink to="/" end className="sidebar-link" onClick={onClose}>
          <HomeIcon size={17} />
          <span>Home</span>
        </NavLink>
        {LEARN_LINKS.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} className="sidebar-link" onClick={onClose}>
            <Icon size={17} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-room">
        <div className="sidebar-room-head">
          <span className="eyebrow">
            <ShieldIcon size={12} /> Private room
          </span>
          <span className={`room-status-dot ${room.status === "CHAT_ACTIVE" ? "good" : room.status === "SIMULATING" ? "active" : ""}`}>
            {ROOM_STATUS_LABEL[room.status]}
          </span>
        </div>

        <div className="room-id-row">
          <code>{room.id}</code>
          <button type="button" className="icon-btn" onClick={copyRoom} aria-label="Copy Room ID" title="Copy Room ID">
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          </button>
        </div>

        <RoomParticipants room={room} session={session} compact />

        <div className="sidebar-meta">
          <span className={`conn-pill ${wsStatus}`}>
            <WifiIcon size={12} />
            {wsStatus === "online" ? "Relay online" : wsStatus === "connecting" ? "Connecting…" : "Relay offline"}
          </span>
          <span>
            <ClockIcon size={12} /> expires {formatClock(room.expiresAt)}
          </span>
        </div>

        <button type="button" className="btn ghost small sidebar-leave" onClick={() => void leaveRoom()}>
          <LogOutIcon size={14} />
          Leave room
        </button>
      </div>
    </aside>
  );
}
