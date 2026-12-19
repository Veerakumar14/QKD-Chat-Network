import { useEffect, useRef, useState } from "react";
import type { RunSummary } from "@qkd/protocol";
import { QBER_THRESHOLD } from "@qkd/bb84-engine";
import { formatPercent, presetShort } from "../lib/trace";
import { BarChartIcon } from "./Icons";

interface Props {
  runs: RunSummary[];
}

function tickStep(max: number): number {
  if (max <= 0.3) return 0.05;
  if (max <= 0.6) return 0.1;
  return 0.2;
}

function tickLabel(value: number): string {
  const pct = value * 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

export default function QBERChart({ runs }: Props) {
  const data = runs.filter((r) => r.status === "COMPLETED" && r.qber !== null);
  const hasChart = data.length > 0;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setContainerWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasChart]);

  const maxObserved = data.reduce((max, r) => Math.max(max, r.qber ?? 0), 0);
  const yMax = Math.max(0.3, Math.ceil((maxObserved + 0.04) * 20) / 20);
  const step = tickStep(yMax);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + 1e-9; v += step) ticks.push(Math.min(yMax, Number(v.toFixed(4))));

  const left = 64;
  const right = 30;
  const top = 36;
  const bottom = 92;
  const minBarSlot = 120;
  const maxBarSlot = 300;
  const maxBarWidth = 82;
  const measuredPlot = containerWidth > 0 ? containerWidth - left - right : 0;
  const basePlotWidth = Math.max(700, measuredPlot);
  const slot = hasChart
    ? Math.max(minBarSlot, Math.min(maxBarSlot, basePlotWidth / data.length))
    : minBarSlot;
  const totalBarsWidth = slot * data.length;
  const plotWidth = Math.max(basePlotWidth, totalBarsWidth);
  const groupOffset = left + (plotWidth - totalBarsWidth) / 2;
  const barWidth = Math.min(maxBarWidth, slot * 0.6);
  const width = left + right + plotWidth;
  const height = 430;
  const innerHeight = height - top - bottom;

  const yOf = (value: number) => top + innerHeight - (Math.min(value, yMax) / yMax) * innerHeight;
  const thresholdY = yOf(QBER_THRESHOLD);

  return (
    <section className="panel qber-chart-panel" aria-label="QBER across experiments">
      <div className="panel-heading-row">
        <div>
          <span className="eyebrow">Observed disturbance</span>
          <h2>QBER across experiments</h2>
          <p className="small muted">
            Each bar is a completed run from this room. The dashed line is the 11% abort threshold.
          </p>
        </div>
        <span className="stats-icon" aria-hidden="true">
          <BarChartIcon size={20} />
        </span>
      </div>

      {data.length === 0 ? (
        <div className="chart-empty">
          <span className="empty-orbit small" aria-hidden="true">
            <BarChartIcon size={24} />
          </span>
          <h3>No completed runs yet</h3>
          <p className="small muted">
            Run BB84 in the laboratory. Completed experiments appear here with their measured QBER and outcome.
          </p>
        </div>
      ) : (
        <>
          <div
            className="chart-scroll"
            ref={scrollRef}
            tabIndex={0}
            aria-label="QBER bar chart, scroll horizontally if needed"
          >
            <svg
              className="qber-chart"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              style={{ height: "auto", ...(data.length <= 6 ? { maxWidth: "100%" } : {}) }}
              role="img"
              aria-label={`Bar chart of QBER for ${data.length} completed run${data.length === 1 ? "" : "s"}. Threshold is 11%.`}
              preserveAspectRatio="xMinYMid meet"
            >
              {ticks.map((tick) => {
                const y = yOf(tick);
                return (
                  <g key={tick}>
                    <line className="chart-grid" x1={left} x2={width - right} y1={y} y2={y} />
                    <text className="chart-tick" x={left - 12} y={y + 4.5} textAnchor="end">
                      {tickLabel(tick)}
                    </text>
                  </g>
                );
              })}

              <line
                className="chart-bar-baseline"
                x1={left}
                x2={width - right}
                y1={top + innerHeight}
                y2={top + innerHeight}
              />

              <line
                className="chart-threshold-line"
                x1={left}
                x2={width - right}
                y1={thresholdY}
                y2={thresholdY}
              />
              <g className="chart-threshold-label">
                <rect x={left + 8} y={thresholdY - 32} width={172} height={27} rx={7} />
                <text x={left + 18} y={thresholdY - 13}>
                  {formatPercent(QBER_THRESHOLD, 0)} abort threshold
                </text>
              </g>

              {data.map((run, i) => {
                const qber = run.qber ?? 0;
                const center = groupOffset + i * slot + slot / 2;
                const x = center - barWidth / 2;
                const y = yOf(qber);
                const barHeight = Math.max(2, top + innerHeight - y);
                const tone = run.decision === "ACCEPTED" ? "accepted" : run.decision === "ABORTED" ? "aborted" : "muted";
                const label = `Run #${run.runNumber}: QBER ${formatPercent(qber)}, ${presetShort(run.preset)}, ${run.decision}`;
                return (
                  <g key={run.id} className={`chart-bar-group tone-${tone}`}>
                    <title>{label}</title>
                    <rect
                      className={`chart-bar tone-${tone}`}
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx={6}
                    />
                    <text className="chart-value" x={center} y={Math.max(top - 6, y - 10)} textAnchor="middle">
                      {formatPercent(qber)}
                    </text>
                    <text className="chart-run-label" x={center} y={top + innerHeight + 28} textAnchor="middle">
                      Run #{run.runNumber}
                    </text>
                    <text className="chart-scenario-label" x={center} y={top + innerHeight + 52} textAnchor="middle">
                      {presetShort(run.preset)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="chart-legend">
            <span>
              <i className="legend-swatch accepted" /> Accepted run
            </span>
            <span>
              <i className="legend-swatch aborted" /> Aborted at QBER check
            </span>
            <span>
              <i className="legend-swatch muted" /> Other outcome
            </span>
            <span>
              <i className="legend-line" /> 11% abort threshold
            </span>
          </div>
        </>
      )}
    </section>
  );
}
