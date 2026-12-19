import type { EveTraceEntry } from "@qkd/protocol";
import type { ReconcileInfo } from "../lib/photon";
import { photonFinalResult, photonSampleStatus } from "../lib/photon";
import type { Role } from "../lib/session";
import { basisGlyph, polarizationLabel, stateLabel, type TraceRow } from "../lib/trace";
import { ActivityIcon, LockIcon, XIcon, ZapIcon } from "./Icons";

interface Props {
  row: TraceRow | null;
  role: Role;
  reconcile?: ReconcileInfo;
  eveTrace: EveTraceEntry[];
  onClose: () => void;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="detail-field">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

export default function PhotonDetailPanel({ row, role, reconcile, eveTrace, onClose }: Props) {
  if (!row) {
    return (
      <aside className="panel photon-detail photon-detail-empty" aria-label="Photon detail">
        <span className="detail-empty-icon" aria-hidden="true">
          <ZapIcon size={18} />
        </span>
        <strong>Inspect a photon</strong>
        <p className="small muted">Click any row in the photon stream table to see its bases, polarization, sifting result and channel events.</p>
      </aside>
    );
  }

  const eve = eveTrace.find((e) => e.index === row.index);
  const final = photonFinalResult(row, reconcile);
  const sample = photonSampleStatus(row);
  const localRole = role === "ALICE" ? "Alice" : "Bob";
  const peerRole = role === "ALICE" ? "Bob" : "Alice";

  return (
    <aside className={`panel photon-detail tone-${final.tone}`} aria-label={`Photon ${row.index + 1} detail`}>
      <div className="detail-head">
        <div>
          <span className="eyebrow">Photon detail</span>
          <h3>Photon #{row.index + 1}</h3>
        </div>
        <button type="button" className="icon-btn-plain" onClick={onClose} aria-label="Close photon detail">
          <XIcon size={15} />
        </button>
      </div>

      <div className={`detail-result tone-${final.tone}`}>
        <strong>{final.short}</strong>
        <span>{final.label}</span>
      </div>

      <div className="detail-section">
        <span className="eyebrow">Bases &amp; polarization</span>
        <div className="detail-grid">
          <Field label="Alice basis">
            <span className={`basis-chip basis-${row.aliceBasis}`}>{basisGlyph(row.aliceBasis)}</span>
          </Field>
          <Field label="Bob basis">
            <span className={`basis-chip basis-${row.bobBasis}`}>{basisGlyph(row.bobBasis)}</span>
          </Field>
          <Field label="Basis match">
            <span className={row.sameBasis ? "yes" : "no"}>{row.sameBasis ? "Yes" : "No"}</span>
          </Field>
          <Field label={`Polarization (${localRole} view)`}>{polarizationLabel(row.ownPolarization)}</Field>
        </div>
      </div>

      <div className="detail-section">
        <span className="eyebrow">Bits — device-local privacy</span>
        <div className="detail-bits">
          <div className={`detail-bit ${role === "ALICE" ? "local" : "sealed"}`}>
            <span>Alice&apos;s prepared bit</span>
            {role === "ALICE" ? (
              <strong>{row.ownBit}</strong>
            ) : (
              <strong>
                <LockIcon size={12} /> sealed
              </strong>
            )}
          </div>
          <div className={`detail-bit ${role === "BOB" ? "local" : "sealed"}`}>
            <span>Bob&apos;s measurement</span>
            {role === "BOB" ? (
              <strong>{row.ownBit}</strong>
            ) : (
              <strong>
                <LockIcon size={12} /> sealed
              </strong>
            )}
          </div>
        </div>
        <p className="small muted detail-privacy">
          {localRole}&apos;s device view: {localRole}&apos;s own bit is {row.ownBit} in {row.ownBasis === 0 ? "rectilinear (+)" : "diagonal (×)"} basis, state{" "}
          <code>{stateLabel(row.ownBit, row.ownBasis)}</code>. {peerRole}&apos;s raw bit stays in {peerRole}&apos;s browser and never
          crosses the relay.
        </p>
      </div>

      <div className="detail-section">
        <span className="eyebrow">Sifting, sampling &amp; reconciliation</span>
        <div className="detail-grid">
          <Field label="Sifted position">{row.siftedPos === null ? "—" : row.siftedPos + 1}</Field>
          <Field label="QBER sample">
            <span className={`tone-text tone-${sample.tone}`}>{sample.label}</span>
          </Field>
          <Field label="Reconciliation block">{row.block === null ? "—" : `#${row.block + 1}`}</Field>
          <Field label="Block size">{reconcile ? "8 bits" : "pending"}</Field>
        </div>
      </div>

      <div className="detail-section">
        <span className="eyebrow">Channel events</span>
        <div className="detail-events">
          <div className={`detail-event ${row.intercepted ? "danger" : ""}`}>
            {row.intercepted ? <ZapIcon size={14} /> : <LockIcon size={14} />}
            <div>
              <strong>{row.intercepted ? "Eve intercepted & resent" : "No Eve interception"}</strong>
              {eve ? (
                <small>
                  Eve basis <span className={`basis-chip basis-${eve.eveBasis}`}>{basisGlyph(eve.eveBasis)}</span> · outcome{" "}
                  {eve.eveOutcome} · resent {eve.resentPolarization}°
                </small>
              ) : (
                <small>Photon passed the simulated channel unobserved.</small>
              )}
            </div>
          </div>
          <div className={`detail-event ${row.noisy ? "warn" : ""}`}>
            <ActivityIcon size={14} />
            <div>
              <strong>{row.noisy ? "Channel noise flip" : "No noise flip"}</strong>
              <small>{row.disturbed ? "Channel output polarization differs from Alice's prepared state." : "Channel output polarization matches Alice's prepared state."}</small>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
