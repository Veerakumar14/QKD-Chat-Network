import { Link } from "react-router-dom";

export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className={`brand ${compact ? "brand-compact" : ""}`} aria-label="QKD Chat Network home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
          <circle cx="16" cy="16" r="4" fill="currentColor" />
          <ellipse cx="16" cy="16" rx="13" ry="5.5" stroke="currentColor" strokeWidth="1.6" transform="rotate(35 16 16)" />
          <ellipse cx="16" cy="16" rx="13" ry="5.5" stroke="currentColor" strokeWidth="1.6" transform="rotate(-35 16 16)" />
          <circle cx="25.5" cy="8.5" r="2" fill="#050a16" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </span>
      <span className="brand-text">
        QKD <strong>Chat Network</strong>
      </span>
    </Link>
  );
}
