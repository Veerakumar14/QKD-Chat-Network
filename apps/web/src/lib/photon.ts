import type { EveTraceEntry } from "@qkd/protocol";
import type { Role } from "./session";
import type { TraceRow, UiRun } from "./trace";

export type PhotonFilter = "all" | "matched" | "discarded" | "intercepted" | "samples" | "reconcileDiscarded";

export type PhotonSortKey =
  | "id"
  | "aliceBit"
  | "aliceBasis"
  | "polarization"
  | "eve"
  | "bobBasis"
  | "bobBit"
  | "match"
  | "sift"
  | "sample"
  | "final";

export type SortDir = "asc" | "desc";
export type ResultTone = "green" | "red" | "amber" | "blue" | "muted";

export type ReconcileInfo = NonNullable<UiRun["reconcile"]>;

export interface PhotonResult {
  short: string;
  label: string;
  tone: ResultTone;
}

export function photonFinalResult(row: TraceRow, reconcile?: ReconcileInfo): PhotonResult {
  if (!row.sameBasis) {
    return { short: "Basis mismatch", label: "Discarded at sifting — bases differed", tone: "muted" };
  }
  if (row.sampled) {
    return { short: "QBER sample", label: "Revealed for QBER sample (discarded from key material)", tone: "amber" };
  }
  if (reconcile && row.block !== null) {
    if (reconcile.keptBlocks.includes(row.block)) {
      return { short: "Kept block", label: "Kept parity block — contributes to final key material", tone: "green" };
    }
    if (reconcile.discardedBlocks.includes(row.block)) {
      return { short: "Parity mismatch", label: "Discarded at reconciliation — block parities differed", tone: "red" };
    }
  }
  return { short: "Sifted", label: "Sifted — awaiting reconciliation", tone: "blue" };
}

export function photonSiftingResult(row: TraceRow): { label: string; tone: ResultTone } {
  return row.sameBasis ? { label: "Sifted", tone: "green" } : { label: "Discarded", tone: "muted" };
}

export function photonSampleStatus(row: TraceRow): { label: string; tone: ResultTone } {
  if (!row.sameBasis) return { label: "—", tone: "muted" };
  return row.sampled ? { label: "Sampled", tone: "amber" } : { label: "Not sampled", tone: "muted" };
}

export function filterTraceRows(
  rows: TraceRow[],
  opts: { search: string; filter: PhotonFilter; reconcile?: ReconcileInfo },
): TraceRow[] {
  const raw = opts.search.trim().replace(/^#/, "");
  const idQuery = raw === "" ? null : /^\d+$/.test(raw) ? Number(raw) : NaN;
  return rows.filter((row) => {
    if (idQuery !== null) {
      if (Number.isNaN(idQuery) || row.index + 1 !== idQuery) return false;
    }
    switch (opts.filter) {
      case "matched":
        return row.sameBasis;
      case "discarded":
        return !row.sameBasis;
      case "intercepted":
        return row.intercepted;
      case "samples":
        return row.sameBasis && row.sampled;
      case "reconcileDiscarded":
        return Boolean(opts.reconcile && row.block !== null && opts.reconcile.discardedBlocks.includes(row.block));
      default:
        return true;
    }
  });
}

function sortValue(row: TraceRow, key: PhotonSortKey, role: Role, reconcile?: ReconcileInfo): string | number {
  switch (key) {
    case "id":
      return row.index;
    case "aliceBit":
      return role === "ALICE" ? row.ownBit : -1;
    case "aliceBasis":
      return row.aliceBasis;
    case "polarization":
      return row.ownPolarization ?? -1;
    case "eve":
      return row.intercepted ? 1 : 0;
    case "bobBasis":
      return row.bobBasis;
    case "bobBit":
      return role === "BOB" ? row.ownBit : -1;
    case "match":
      return row.sameBasis ? 1 : 0;
    case "sift":
      return row.sameBasis ? 1 : 0;
    case "sample":
      return row.sampled ? 1 : 0;
    case "final":
      return photonFinalResult(row, reconcile).short;
    default:
      return row.index;
  }
}

export function sortTraceRows(
  rows: TraceRow[],
  key: PhotonSortKey,
  dir: SortDir,
  role: Role,
  reconcile?: ReconcileInfo,
): TraceRow[] {
  const factor = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "id") return (a.index - b.index) * factor;
    const av = sortValue(a, key, role, reconcile);
    const bv = sortValue(b, key, role, reconcile);
    let cmp = 0;
    if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
    else cmp = String(av).localeCompare(String(bv));
    if (cmp === 0) cmp = a.index - b.index;
    return cmp * factor;
  });
}

function csvCell(value: string | number | boolean | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Complete experiment trace as CSV. Peer raw bits are exported as "sealed" (never available locally). */
export function buildPhotonCsv(opts: {
  rows: TraceRow[];
  role: Role;
  eveTrace: EveTraceEntry[];
  reconcile?: ReconcileInfo;
}): string {
  const { rows, role, eveTrace, reconcile } = opts;
  const eveByIndex = new Map(eveTrace.map((e) => [e.index, e]));
  const header = [
    "photon_id",
    "alice_bit",
    "alice_basis",
    "polarization_local_deg",
    "eve_interception",
    "eve_basis",
    "eve_outcome",
    "eve_resent_polarization_deg",
    "bob_basis",
    "bob_measurement",
    "basis_match",
    "sifting_result",
    "qber_sample",
    "final_result",
    "noise_flip",
    "disturbed",
    "sifted_position",
    "reconciliation_block",
  ];
  const lines = [header.join(",")];
  const ordered = [...rows].sort((a, b) => a.index - b.index);
  for (const row of ordered) {
    const eve = eveByIndex.get(row.index);
    const sift = photonSiftingResult(row);
    const sample = photonSampleStatus(row);
    const final = photonFinalResult(row, reconcile);
    lines.push(
      [
        row.index + 1,
        role === "ALICE" ? row.ownBit : "sealed",
        row.aliceBasis === 0 ? "+" : "x",
        row.ownPolarization ?? "",
        row.intercepted ? "intercepted" : "clear",
        eve ? (eve.eveBasis === 0 ? "+" : "x") : "",
        eve ? eve.eveOutcome : "",
        eve ? eve.resentPolarization : "",
        row.bobBasis === 0 ? "+" : "x",
        role === "BOB" ? row.ownBit : "sealed",
        row.sameBasis ? "yes" : "no",
        sift.label,
        sample.label,
        final.label,
        row.noisy ? "yes" : "no",
        row.disturbed ? "yes" : "no",
        row.siftedPos ?? "",
        row.block ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n");
}
