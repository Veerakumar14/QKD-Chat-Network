import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="public-footer">
      <div>
        <strong>QKD Chat Network</strong>
        <span>Educational BB84 simulation · two-party encrypted rooms</span>
      </div>
      <div className="footer-links">
        <Link to="/how-it-works">How It Works</Link>
        <Link to="/docs">Documentation</Link>
        <Link to="/lab">Laboratory</Link>
      </div>
      <p className="footer-note">
        Simulation only — not production quantum key distribution. Keys live in each browser&apos;s memory.
      </p>
    </footer>
  );
}
