import { Link, Navigate, Route, Routes, useParams } from "react-router-dom";
import Brand from "./components/Brand";
import { loadSession } from "./lib/session";
import LandingPage from "./pages/LandingPage";
import HowItWorksPage from "./pages/HowItWorksPage";
import DocsPage from "./pages/DocsPage";
import { CreateRoomPage, JoinRoomPage } from "./pages/AuthPages";
import RoomShell from "./pages/RoomShell";
import LabPage from "./pages/LabPage";
import AnalysisPage from "./pages/AnalysisPage";
import ChatPage from "./pages/ChatPage";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/how-it-works" element={<HowItWorksPage />} />
      <Route path="/docs" element={<DocsPage />} />
      <Route path="/create" element={<CreateRoomPage />} />
      <Route path="/join" element={<JoinRoomPage />} />

      <Route element={<RoomShell />}>
        <Route path="/lab" element={<LabPage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/chat" element={<ChatPage />} />
      </Route>

      <Route path="/room/:roomId" element={<LegacyRoomRedirect />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Keep old /room/:roomId links working while the workspace lives at /lab, /analysis and /chat. */
function LegacyRoomRedirect() {
  const { roomId } = useParams();
  const session = loadSession();
  const cleanId = (roomId ?? "").toUpperCase();

  if (session && cleanId === session.roomId) {
    return <Navigate to="/lab" replace />;
  }

  return (
    <main className="center-page">
      <div className="auth-gate panel">
        <Brand />
        <span className="eyebrow">{session ? "Wrong room for this tab" : "No active session"}</span>
        <h1>{session ? "This tab belongs to another room" : "Join or create a room first"}</h1>
        <p className="muted">
          {session
            ? `This browser tab is authenticated for ${session.roomId}. Open your room workspace or create a new room.`
            : `Room ${cleanId || "link"} needs a participant session in this browser tab before the laboratory can open.`}
        </p>
        <div className="cta-row">
          {session ? (
            <Link className="btn primary" to="/lab">
              Open my laboratory
            </Link>
          ) : (
            <>
              <Link className="btn primary" to={`/join?room=${encodeURIComponent(cleanId)}`}>
                Join this room
              </Link>
              <Link className="btn secondary" to="/create">
                Create a Room
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

function NotFound() {
  return (
    <main className="center-page">
      <div className="auth-gate panel">
        <Brand />
        <span className="eyebrow">404</span>
        <h1>Page not found</h1>
        <p className="muted">That route does not exist on the QKD Chat Network.</p>
        <Link className="btn primary" to="/">
          Back to home
        </Link>
      </div>
    </main>
  );
}
