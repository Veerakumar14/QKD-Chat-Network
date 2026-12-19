import { useEffect, useId, useRef, useState } from "react";
import type { Basis, Bit } from "@qkd/bb84-engine";
import { stateLabel } from "../lib/trace";

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** |0⟩ = +Z, |1⟩ = −Z, |+⟩ = +X, |−⟩ = −X. */
export function stateVector(bit: Bit, basis: Basis): Vec3 {
  if (basis === 0) return { x: 0, y: 0, z: bit === 0 ? 1 : -1 };
  return { x: bit === 0 ? 1 : -1, y: 0, z: 0 };
}

const R = 82;
const CX = 130;
const CY = 126;

/** Isometric projection: +Z up, +X right/down, +Y left/down. */
function project(v: Vec3): { x: number; y: number } {
  return {
    x: CX + R * 0.84 * (v.x - v.y),
    y: CY - R * v.z + R * 0.42 * (v.x + v.y),
  };
}

function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

function equatorPoints(): string {
  const pts: string[] = [];
  for (let i = 0; i <= 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    const p = project({ x: Math.cos(t), y: Math.sin(t), z: 0 });
    pts.push(`${p.x.toFixed(1)},${p.y.toFixed(1)}`);
  }
  return pts.join(" ");
}

const EQUATOR = equatorPoints();

const AXIS_END = {
  x: project({ x: 1.18, y: 0, z: 0 }),
  y: project({ x: 0, y: 1.18, z: 0 }),
  z: project({ x: 0, y: 0, z: 1.18 }),
  nx: project({ x: -1.18, y: 0, z: 0 }),
  ny: project({ x: 0, y: -1.18, z: 0 }),
  nz: project({ x: 0, y: 0, z: -1.18 }),
};

export interface BlochSphereProps {
  bit: Bit;
  basis: Basis;
  /** When false, the vector is dimmed (no photon selected yet). */
  active?: boolean;
  /** Hide the built-in state label underneath (for compact layouts). */
  compact?: boolean;
}

/**
 * Animated SVG Bloch sphere for the current photon. The state vector eases
 * toward the selected state so rapid photon streaming still reads as motion.
 */
export default function BlochSphere({ bit, basis, active = true, compact = false }: BlochSphereProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const target = stateVector(bit, basis);
  const targetRef = useRef<Vec3>(target);
  targetRef.current = target;
  const currentRef = useRef<Vec3>(target);
  const [vec, setVec] = useState<Vec3>(target);

  useEffect(() => {
    const from = currentRef.current;
    const to = targetRef.current;
    const reduce =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      currentRef.current = to;
      setVec(to);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 190;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = lerpVec(from, to, eased);
      currentRef.current = next;
      setVec(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target.x, target.y, target.z]);

  const tip = project(vec);
  const label = stateLabel(bit, basis);

  const axis = (
    name: keyof typeof AXIS_END,
    key: string,
    muted = false,
  ) => {
    const end = AXIS_END[name];
    return (
      <line
        key={key}
        x1={CX}
        y1={CY}
        x2={end.x}
        y2={end.y}
        stroke={muted ? "rgba(148, 178, 230, 0.22)" : "rgba(148, 178, 230, 0.4)"}
        strokeWidth={1}
        strokeDasharray="3 4"
      />
    );
  };

  return (
    <figure className={`bloch ${compact ? "bloch-compact" : ""}`}>
      <svg viewBox="0 0 260 252" role="img" aria-label={`Bloch sphere: state ${label}`}>
        <defs>
          <radialGradient id={`sphere-${uid}`} cx="36%" cy="28%" r="80%">
            <stop offset="0%" stopColor="rgba(86, 190, 255, 0.2)" />
            <stop offset="55%" stopColor="rgba(25, 48, 96, 0.28)" />
            <stop offset="100%" stopColor="rgba(5, 12, 28, 0.55)" />
          </radialGradient>
          <radialGradient id={`glow-${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(56, 217, 245, 0.55)" />
            <stop offset="100%" stopColor="rgba(56, 217, 245, 0)" />
          </radialGradient>
          <linearGradient id={`vec-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#5ee7ff" />
            <stop offset="100%" stopColor="#b28dff" />
          </linearGradient>
        </defs>

        <circle cx={CX} cy={CY} r={R} fill={`url(#sphere-${uid})`} stroke="rgba(126, 170, 240, 0.5)" strokeWidth={1.4} />
        <polyline points={EQUATOR} fill="none" stroke="rgba(126, 170, 240, 0.3)" strokeWidth={1} strokeDasharray="2 4" />

        {axis("x", "ax-x")}
        {axis("y", "ax-y")}
        {axis("z", "ax-z")}

        {/* Axis pole labels */}
        <text x={AXIS_END.z.x} y={AXIS_END.z.y - 9} textAnchor="middle" className="bloch-pole">
          |0⟩
        </text>
        <text x={AXIS_END.nz.x} y={AXIS_END.nz.y + 15} textAnchor="middle" className="bloch-pole">
          |1⟩
        </text>
        <text x={AXIS_END.x.x + 10} y={AXIS_END.x.y + 18} textAnchor="start" className="bloch-pole">
          |+⟩
        </text>
        <text x={AXIS_END.nx.x - 10} y={AXIS_END.nx.y - 6} textAnchor="end" className="bloch-pole">
          |−⟩
        </text>

        {/* State vector */}
        <g opacity={active ? 1 : 0.35} style={{ transition: "opacity 0.25s ease" }}>
          <circle cx={tip.x} cy={tip.y} r={22} fill={`url(#glow-${uid})`} opacity={active ? 0.9 : 0.3} />
          <line
            x1={CX}
            y1={CY}
            x2={tip.x}
            y2={tip.y}
            stroke={`url(#vec-${uid})`}
            strokeWidth={3.2}
            strokeLinecap="round"
          />
          <circle cx={CX} cy={CY} r={4.2} fill="#0a1428" stroke="rgba(160, 200, 255, 0.7)" strokeWidth={1.4} />
          <circle cx={tip.x} cy={tip.y} r={7} fill="#effcff" stroke="#38d9f5" strokeWidth={2.4} />
        </g>
      </svg>
      {!compact && (
        <figcaption className="bloch-caption">
          <span className="bloch-state">{label}</span>
          <span className="bloch-sub">
            {basis === 0 ? "+ basis" : "× basis"} · bit {bit}
          </span>
        </figcaption>
      )}
    </figure>
  );
}
