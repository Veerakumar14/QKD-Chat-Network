import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { RoomSessionProvider, useRoomSession } from "../context/RoomSessionContext";
import AppSidebar from "../components/AppSidebar";
import Brand from "../components/Brand";
import {
  BarChartIcon,
  FlaskIcon,
  LockIcon,
  MenuIcon,
  MessageIcon,
  ShieldCheckIcon,
  WifiIcon,
  XIcon,
} from "../components/Icons";
import { ROOM_STATUS_LABEL } from "../lib/room";

const PAGE_META: Record<string, { title: string; eyebrow: string }> = {
  "/lab": { title: "BB84 Laboratory", eyebrow: "Quantum experiment workspace" },
  "/analysis": { title: "QBER Analytics", eyebrow: "Disturbance & run history" },
  "/chat": { title: "Secure Chat", eyebrow: "AES-256-GCM room channel" },
};

export default function RoomShell() {
  return (
    <RoomSessionProvider>
      <RoomChrome />
    </RoomSessionProvider>
  );
}

function RoomChrome() {
  const { session, room, wsStatus, chatUnlocked, actionError, clearActionError, expired } = useRoomSession();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  if (!session) {
    return (
      <main className="center-page">
        <div className="auth-gate panel">
          <Brand />
          <span className="eyebrow">No active session</span>
          <h1>Open a room to enter the laboratory</h1>
          <p className="muted">
            Create a private room as Alice, or join an existing room with the Room ID and password. Each browser tab
            keeps its own participant session in sessionStorage.
          </p>
          <div className="cta-row">
            <Link className="btn primary" to="/create">
              Create a Room
            </Link>
            <Link className="btn secondary" to="/join">
              Join a Room
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!room) {
    return (
      <main className="center-page">
        <div className="auth-gate panel">
          <Brand />
          <span className="eyebrow">Connecting</span>
          <h1>Opening the private relay channel…</h1>
          <p className="muted">Loading room state and establishing the authenticated WebSocket.</p>
          <div className="loading-lane" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      </main>
    );
  }

  if (expired) {
    return (
      <main className="center-page">
        <div className="auth-gate panel">
          <Brand />
          <span className="eyebrow">{ROOM_STATUS_LABEL[room.status]}</span>
          <h1>{room.status === "EXPIRED" ? "This room has expired" : "This room was closed"}</h1>
          <p className="muted">
            The room is no longer active and any session keys held by connected browsers were cleared. No plaintext or
            key material is stored on the relay.
          </p>
          <div className="cta-row">
            <Link className="btn primary" to="/" onClick={() => sessionStorage.clear()}>
              Return home
            </Link>
            <Link className="btn secondary" to="/create" onClick={() => sessionStorage.clear()}>
              Create a new room
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const meta = PAGE_META[location.pathname] ?? { title: "QKD Workspace", eyebrow: "Private room" };
  const bothOnline = room.participants.length === 2 && room.participants.every((p) => p.connected);

  return (
    <div className="app-shell">
      <AppSidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      {menuOpen && <button type="button" className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn menu-btn"
              onClick={() => setMenuOpen(true)}
              aria-label="Open navigation"
              aria-expanded={menuOpen}
            >
              <MenuIcon size={19} />
            </button>
            <div className="topbar-title">
              <span className="eyebrow">{meta.eyebrow}</span>
              <h1>{meta.title}</h1>
            </div>
          </div>
          <div className="topbar-right">
            <span className={`session-chip ${bothOnline ? "ready" : "waiting"}`}>
              <ShieldCheckIcon size={13} />
              {bothOnline ? "Both participants online" : "Waiting for both participants"}
            </span>
            <span className={`conn-pill ${wsStatus}`}>
              <WifiIcon size={13} />
              {wsStatus === "online" ? "Relay online" : wsStatus === "connecting" ? "Connecting…" : "Relay offline"}
            </span>
          </div>
        </header>

        <main className="page-container">
          {actionError && (
            <div className="notice error row-between page-notice" role="alert">
              <span>{actionError}</span>
              <button type="button" className="icon-btn" onClick={clearActionError} aria-label="Dismiss message">
                <XIcon size={14} />
              </button>
            </div>
          )}
          <Outlet />
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Primary workspace">
        <NavLink to="/lab" end className="mobile-nav-link">
          <FlaskIcon size={19} />
          <span>Lab</span>
        </NavLink>
        <NavLink to="/analysis" end className="mobile-nav-link">
          <BarChartIcon size={19} />
          <span>Analytics</span>
        </NavLink>
        <NavLink to="/chat" end className="mobile-nav-link">
          <span className="mobile-nav-icon">
            <MessageIcon size={19} />
            {!chatUnlocked && <LockIcon size={9} className="mobile-lock" />}
          </span>
          <span>Chat</span>
        </NavLink>
      </nav>
    </div>
  );
}
