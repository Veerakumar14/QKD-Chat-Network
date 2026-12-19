import { useEffect, useMemo, useState } from "react";
import type { EveTraceEntry } from "@qkd/protocol";
import {
  buildPhotonCsv,
  filterTraceRows,
  photonFinalResult,
  photonSampleStatus,
  photonSiftingResult,
  sortTraceRows,
  type PhotonFilter,
  type PhotonSortKey,
  type ReconcileInfo,
  type SortDir,
} from "../lib/photon";
import type { Role } from "../lib/session";
import { basisGlyph, polarizationLabel, type TraceRow } from "../lib/trace";
import {
  ActivityIcon,
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  LockIcon,
  SearchIcon,
  XIcon,
  ZapIcon,
} from "./Icons";
import PhotonDetailPanel from "./PhotonDetailPanel";

const PAGE_SIZES = [25, 50, 100, 250] as const;
type PageSize = (typeof PAGE_SIZES)[number];

const FILTERS: { key: PhotonFilter; label: string }[] = [
  { key: "all", label: "All photons" },
  { key: "matched", label: "Matching basis" },
  { key: "discarded", label: "Discarded bits" },
  { key: "intercepted", label: "Eve intercepted" },
  { key: "samples", label: "QBER samples" },
  { key: "reconcileDiscarded", label: "Reconcile discarded" },
];

interface Props {
  rows: TraceRow[];
  role: Role;
  runId?: string;
  runNumber?: number;
  reconcile?: ReconcileInfo;
  eveTrace: EveTraceEntry[];
}

interface Column {
  key: PhotonSortKey;
  label: string;
}

const COLUMNS: Column[] = [
  { key: "id", label: "Photon ID" },
  { key: "aliceBit", label: "Alice's Bit" },
  { key: "aliceBasis", label: "Alice's Basis" },
  { key: "polarization", label: "Polarization" },
  { key: "eve", label: "Eve Status" },
  { key: "bobBasis", label: "Bob's Basis" },
  { key: "bobBit", label: "Bob's Measurement" },
  { key: "match", label: "Basis Match" },
  { key: "sift", label: "Sifting Result" },
  { key: "sample", label: "QBER Sample" },
  { key: "final", label: "Final Result" },
];

export default function PhotonStreamTable({ rows, role, runId, runNumber, reconcile, eveTrace }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PhotonFilter>("all");
  const [pageSize, setPageSize] = useState<PageSize>(50);
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<PhotonSortKey>("id");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [exported, setExported] = useState(false);

  // A new run starts with a fresh table view.
  useEffect(() => {
    setSearch("");
    setFilter("all");
    setPage(0);
    setSortKey("id");
    setSortDir("asc");
    setSelectedIndex(null);
    setExported(false);
  }, [runId]);

  const filtered = useMemo(() => {
    const matching = filterTraceRows(rows, { search, filter, reconcile });
    return sortTraceRows(matching, sortKey, sortDir, role, reconcile);
  }, [rows, search, filter, sortKey, sortDir, role, reconcile]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const pageRows = filtered.slice(start, start + pageSize);
  const selectedRow = selectedIndex === null ? null : rows.find((r) => r.index === selectedIndex) ?? null;

  const toggleSort = (key: PhotonSortKey) => {
    setPage(0);
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const exportCsv = () => {
    const csv = buildPhotonCsv({ rows, role, eveTrace, reconcile });
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `qkd-run-${runNumber ?? "trace"}-photons.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
    setExported(true);
    window.setTimeout(() => setExported(false), 1800);
  };

  const rangeStart = filtered.length === 0 ? 0 : start + 1;
  const rangeEnd = Math.min(filtered.length, start + pageRows.length);
  const pages = pageWindow(safePage, totalPages);

  return (
    <section className="panel photon-panel" aria-label="Complete photon stream">
      <div className="photon-panel-head">
        <div>
          <span className="eyebrow">Complete experiment record</span>
          <h2>Photon Stream</h2>
          <p className="small muted">
            Every generated photon from this run · local device view ({role === "ALICE" ? "Alice" : "Bob"}) · peer raw bits stay sealed
          </p>
        </div>
        <button
          type="button"
          className={`btn secondary small export-btn ${exported ? "done" : ""}`}
          onClick={exportCsv}
          disabled={rows.length === 0}
        >
          {exported ? <CheckIcon size={14} /> : <DownloadIcon size={14} />}
          {exported ? "CSV exported" : "Export CSV"}
        </button>
      </div>

      <div className="photon-toolbar">
        <label className="search-box">
          <SearchIcon size={15} />
          <span className="sr-only">Search by photon ID</span>
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search photon ID (e.g. 512)"
            inputMode="numeric"
            disabled={rows.length === 0}
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear photon search"
              onClick={() => {
                setSearch("");
                setPage(0);
              }}
            >
              <XIcon size={13} />
            </button>
          )}
        </label>

        <div className="filter-chips" role="group" aria-label="Filter photons">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`filter-chip ${filter === f.key ? "active" : ""}`}
              aria-pressed={filter === f.key}
              onClick={() => {
                setFilter(f.key);
                setPage(0);
              }}
              disabled={rows.length === 0}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="photon-empty">
          <span className="empty-orbit small" aria-hidden="true">
            <ZapIcon size={20} />
          </span>
          <h3>No photon trace yet</h3>
          <p className="small muted">
            Start a BB84 run. Once both sides publish their bases, the complete photon record for the run will appear here
            with pagination, search, filters, sorting and CSV export.
          </p>
        </div>
      ) : (
        <div className="photon-layout">
          <div className="photon-table-col">
            <div className="photon-summary-row">
              <span className="photon-count">
                Showing <strong>{rangeStart}–{rangeEnd}</strong> of <strong>{filtered.length}</strong>{" "}
                {filtered.length === rows.length ? "photons" : `filtered (${rows.length} total)`}
              </span>
              <span className="small muted">Click any row to inspect</span>
            </div>

            <div className="photon-table-wrap" tabIndex={0} aria-label="Complete photon stream table">
              <table className="photon-table">
                <thead>
                  <tr>
                    {COLUMNS.map((col) => {
                      const active = sortKey === col.key;
                      const ariaSort = active ? (sortDir === "asc" ? "ascending" : "descending") : "none";
                      return (
                        <th key={col.key} scope="col" aria-sort={ariaSort}>
                          <button
                            type="button"
                            className={`th-sort ${active ? "active" : ""}`}
                            onClick={() => toggleSort(col.key)}
                            title={`Sort by ${col.label}`}
                          >
                            <span>{col.label}</span>
                            {active ? (
                              sortDir === "asc" ? (
                                <ArrowUpIcon size={12} />
                              ) : (
                                <ArrowDownIcon size={12} />
                              )
                            ) : (
                              <ArrowUpDownIcon size={11} />
                            )}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={COLUMNS.length} className="photon-no-match">
                        No photons match the current search and filter.
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((row) => {
                      const sift = photonSiftingResult(row);
                      const sample = photonSampleStatus(row);
                      const final = photonFinalResult(row, reconcile);
                      const selected = selectedIndex === row.index;
                      return (
                        <tr
                          key={row.index}
                          className={`photon-row ${selected ? "selected" : ""}`}
                          tabIndex={0}
                          aria-selected={selected}
                          onClick={() => setSelectedIndex(row.index)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedIndex(row.index);
                            }
                          }}
                        >
                          <td>
                            <span className="photon-id">#{row.index + 1}</span>
                            {row.intercepted && (
                              <span className="row-icon danger" title="Eve intercepted this photon">
                                <ZapIcon size={10} />
                              </span>
                            )}
                            {row.noisy && (
                              <span className="row-icon amber" title="Channel noise flipped this photon">
                                <ActivityIcon size={10} />
                              </span>
                            )}
                          </td>
                          <td>
                            {role === "ALICE" ? (
                              <span className="bit-value">{row.ownBit}</span>
                            ) : (
                              <span className="sealed-cell" title="Raw bit stays in Alice's browser">
                                <LockIcon size={11} /> sealed
                              </span>
                            )}
                          </td>
                          <td>
                            <span className={`basis-chip basis-${row.aliceBasis}`}>{basisGlyph(row.aliceBasis)}</span>
                          </td>
                          <td className="mono">{polarizationLabel(row.ownPolarization)}</td>
                          <td>
                            {row.intercepted ? (
                              <span className="pill pill-red">Intercepted</span>
                            ) : (
                              <span className="pill pill-neutral">Clear</span>
                            )}
                          </td>
                          <td>
                            <span className={`basis-chip basis-${row.bobBasis}`}>{basisGlyph(row.bobBasis)}</span>
                          </td>
                          <td>
                            {role === "BOB" ? (
                              <span className="bit-value">{row.ownBit}</span>
                            ) : (
                              <span className="sealed-cell" title="Raw bit stays in Bob's browser">
                                <LockIcon size={11} /> sealed
                              </span>
                            )}
                          </td>
                          <td>
                            <span className={row.sameBasis ? "yes" : "no"}>{row.sameBasis ? "Yes" : "No"}</span>
                          </td>
                          <td>
                            <span className={`pill pill-${sift.tone}`}>{sift.label}</span>
                          </td>
                          <td>
                            <span className={`pill pill-${sample.tone}`}>{sample.label}</span>
                          </td>
                          <td>
                            <span className={`final-badge tone-${final.tone}`}>{final.short}</span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="photon-pagination">
              <div className="page-size">
                <label htmlFor="photon-page-size">Rows per page</label>
                <select
                  id="photon-page-size"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value) as PageSize);
                    setPage(0);
                  }}
                >
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pager" aria-label="Photon table pagination">
                <button
                  type="button"
                  className="pager-btn"
                  disabled={safePage === 0}
                  onClick={() => setPage((p) => Math.max(0, Math.min(p, safePage) - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeftIcon size={15} />
                </button>
                {pages.map((p, i) =>
                  p === "…" ? (
                    <span className="pager-ellipsis" key={`gap-${i}`}>
                      …
                    </span>
                  ) : (
                    <button
                      key={p}
                      type="button"
                      className={`pager-btn ${p === safePage ? "active" : ""}`}
                      onClick={() => setPage(p)}
                      aria-current={p === safePage ? "page" : undefined}
                    >
                      {p + 1}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  className="pager-btn"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, Math.min(p, safePage) + 1))}
                  aria-label="Next page"
                >
                  <ChevronRightIcon size={15} />
                </button>
              </div>
            </div>
          </div>

          <PhotonDetailPanel
            row={selectedRow}
            role={role}
            reconcile={reconcile}
            eveTrace={eveTrace}
            onClose={() => setSelectedIndex(null)}
          />
        </div>
      )}
    </section>
  );
}

function pageWindow(current: number, total: number): Array<number | "…"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const set = new Set<number>([0, total - 1, current, current - 1, current + 1]);
  if (current <= 2) [1, 2, 3].forEach((n) => set.add(n));
  if (current >= total - 3) [total - 4, total - 3, total - 2].forEach((n) => set.add(n));
  const sorted = [...set].filter((n) => n >= 0 && n < total).sort((a, b) => a - b);
  const out: Array<number | "…"> = [];
  let prev = -1;
  for (const n of sorted) {
    if (prev !== -1 && n - prev > 1) out.push("…");
    out.push(n);
    prev = n;
  }
  return out;
}
