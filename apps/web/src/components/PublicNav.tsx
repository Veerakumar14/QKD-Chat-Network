import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { loadSession } from "../lib/session";
import Brand from "./Brand";
import { MenuIcon, XIcon } from "./Icons";

export default function PublicNav() {
  const [open, setOpen] = useState(false);
  const session = loadSession();

  const close = () => setOpen(false);

  return (
    <header className="public-nav">
      <Brand />
      <button
        type="button"
        className="nav-toggle"
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <XIcon size={19} /> : <MenuIcon size={19} />}
      </button>
      <div className={`public-menu ${open ? "open" : ""}`}>
        <nav className="public-links" aria-label="Primary">
          <NavLink to="/" end onClick={close}>
            Home
          </NavLink>
          <NavLink to="/how-it-works" onClick={close}>
            How It Works
          </NavLink>
          <NavLink to="/lab" onClick={close}>
            BB84 Laboratory
          </NavLink>
          <NavLink to="/docs" onClick={close}>
            Documentation
          </NavLink>
        </nav>
        <div className="public-actions">
          {session ? (
            <Link to="/lab" className="btn primary small" onClick={close}>
              Open laboratory
            </Link>
          ) : (
            <>
              <Link to="/join" className="btn ghost small" onClick={close}>
                Sign in
              </Link>
              <Link to="/create" className="btn primary small" onClick={close}>
                Create Room
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
