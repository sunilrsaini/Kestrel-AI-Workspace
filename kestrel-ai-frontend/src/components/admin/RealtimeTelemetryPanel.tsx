import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  Activity,
  Download,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { apiFetch } from '../../services/api';
import type {
  RealtimeTelemetryPoint,
  RealtimeTelemetrySnapshot,
} from '../../shared/types';
import { ErrorState, LoadingSkeleton } from '../common/UIStates';

type SeriesMode = 'combined' | 'tokens' | 'websocket';

const MAX_POINTS = 30;

export function RealtimeTelemetryPanel() {
  const { theme } = useAuth();
  const { connectionState, subscribeTelemetry, sendPingBurst } = useNotifications();

  const [history, setHistory] = useState<RealtimeTelemetryPoint[]>([]);
  const [activeSockets, setActiveSockets] = useState(0);
  const [cumulativeTokens, setCumulativeTokens] = useState(0);
  const [cumulativeWsMessages, setCumulativeWsMessages] = useState(0);
  const [sampleIntervalMs, setSampleIntervalMs] = useState(2000);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<SeriesMode>('combined');
  const [paused, setPaused] = useState(false);
  const [pulseNotice, setPulseNotice] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{
    point: RealtimeTelemetryPoint;
    x: number;
    yTokens: number;
    yWs: number;
  } | null>(null);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const chartWrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(760);
  const height = 276;

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await apiFetch<RealtimeTelemetrySnapshot>('/api/admin/realtime-telemetry');
      setHistory(snap.history);
      setActiveSockets(snap.activeSockets);
      setCumulativeTokens(snap.cumulativeTokens);
      setCumulativeWsMessages(snap.cumulativeWsMessages);
      setSampleIntervalMs(snap.sampleIntervalMs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load real-time telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  // Subscribe to live server ticks over the existing WebSocket connection
  useEffect(() => {
    return subscribeTelemetry((tick) => {
      setActiveSockets(tick.activeSockets);
      setCumulativeTokens(tick.cumulativeTokens);
      setCumulativeWsMessages(tick.cumulativeWsMessages);
      if (pausedRef.current) return;
      setHistory((prev) => {
        const next = [...prev, tick.point];
        return next.length > MAX_POINTS ? next.slice(next.length - MAX_POINTS) : next;
      });
    });
  }, [subscribeTelemetry]);

  // Track responsive container width for sharp D3 rendering
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 120) setWidth(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, error]);

  const metrics = useMemo(() => {
    const totalTokensWindow = history.reduce((sum, p) => sum + p.tokens, 0);
    const totalWsWindow = history.reduce((sum, p) => sum + p.wsTotal, 0);
    const totalInbound = history.reduce((sum, p) => sum + p.wsInbound, 0);
    const totalOutbound = history.reduce((sum, p) => sum + p.wsOutbound, 0);
    const peakWs = history.reduce((max, p) => Math.max(max, p.wsTotal), 0);
    const peakTokens = history.reduce((max, p) => Math.max(max, p.tokens), 0);
    const latest = history[history.length - 1] ?? null;
    return {
      totalTokensWindow,
      totalWsWindow,
      totalInbound,
      totalOutbound,
      peakWs,
      peakTokens,
      latest,
    };
  }, [history]);

  // Render D3 interactive time-series chart
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || history.length < 2) return;

    const isDark = theme === 'dark';
    const margin = {
      top: 18,
      right: mode === 'tokens' ? 22 : 48,
      bottom: 30,
      left: mode === 'websocket' ? 22 : 52,
    };
    const innerW = Math.max(120, width - margin.left - margin.right);
    const innerH = Math.max(100, height - margin.top - margin.bottom);

    const parsedData = history.map((d) => ({
      ...d,
      date: new Date(d.ts),
    }));

    const xExtent = d3.extent(parsedData, (d) => d.date) as [Date, Date];
    const xScale = d3.scaleTime().domain(xExtent).range([0, innerW]);

    const maxTokens = Math.max(100, d3.max(parsedData, (d) => d.tokens) ?? 100);
    const yTokens = d3
      .scaleLinear()
      .domain([0, maxTokens * 1.18])
      .nice(4)
      .range([innerH, 0]);

    const maxWs = Math.max(6, d3.max(parsedData, (d) => d.wsTotal) ?? 6);
    const yWs = d3
      .scaleLinear()
      .domain([0, maxWs * 1.25])
      .nice(4)
      .range([innerH, 0]);

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();
    svg.attr('viewBox', `0 0 ${width} ${height}`);

    const defs = svg.append('defs');

    // Token area gradient (Indigo -> Violet)
    const tokenGrad = defs
      .append('linearGradient')
      .attr('id', 'rt-token-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    tokenGrad
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', isDark ? '#818cf8' : '#4f46e5')
      .attr('stop-opacity', isDark ? 0.36 : 0.24);
    tokenGrad
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', isDark ? '#6366f1' : '#8b5cf6')
      .attr('stop-opacity', 0.02);

    // WebSocket area gradient (Cyan -> Teal)
    const wsGrad = defs
      .append('linearGradient')
      .attr('id', 'rt-ws-grad')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    wsGrad
      .append('stop')
      .attr('offset', '0%')
      .attr('stop-color', isDark ? '#22d3ee' : '#0891b2')
      .attr('stop-opacity', isDark ? 0.32 : 0.22);
    wsGrad
      .append('stop')
      .attr('offset', '100%')
      .attr('stop-color', isDark ? '#06b6d4' : '#14b8a6')
      .attr('stop-opacity', 0.02);

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.14)';
    const axisText = isDark ? '#94a3b8' : '#64748b';

    // Subtle horizontal gridlines
    const gridScale = mode === 'websocket' ? yWs : yTokens;
    g.append('g')
      .call(
        d3
          .axisLeft(gridScale)
          .ticks(4)
          .tickSize(-innerW)
          .tickFormat(() => '')
      )
      .call((sel) => sel.select('.domain').remove())
      .call((sel) =>
        sel
          .selectAll('line')
          .attr('stroke', gridColor)
          .attr('stroke-dasharray', '3 3')
      );

    // X Axis (time ticks)
    const xTicks = Math.min(6, Math.max(3, Math.floor(innerW / 110)));
    g.append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(xScale)
          .ticks(xTicks)
          .tickFormat((v) =>
            (v as Date).toLocaleTimeString(undefined, {
              hour12: false,
              minute: '2-digit',
              second: '2-digit',
            })
          )
      )
      .call((sel) => sel.select('.domain').attr('stroke', gridColor))
      .call((sel) => sel.selectAll('.tick line').remove())
      .call((sel) =>
        sel
          .selectAll('text')
          .attr('fill', axisText)
          .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
          .attr('font-size', '10px')
      );

    // Left Y Axis — Tokens
    if (mode !== 'websocket') {
      g.append('g')
        .call(d3.axisLeft(yTokens).ticks(4).tickFormat((d) => d3.format('~s')(Number(d))))
        .call((sel) => sel.select('.domain').remove())
        .call((sel) => sel.selectAll('.tick line').remove())
        .call((sel) =>
          sel
            .selectAll('text')
            .attr('fill', isDark ? '#a5b4fc' : '#4f46e5')
            .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
            .attr('font-size', '10px')
        );
    }

    // Right Y Axis — WebSocket msgs
    if (mode !== 'tokens') {
      g.append('g')
        .attr('transform', `translate(${innerW},0)`)
        .call(d3.axisRight(yWs).ticks(4).tickFormat((d) => `${Number(d)}`))
        .call((sel) => sel.select('.domain').remove())
        .call((sel) => sel.selectAll('.tick line').remove())
        .call((sel) =>
          sel
            .selectAll('text')
            .attr('fill', isDark ? '#67e8f9' : '#0891b2')
            .attr('font-family', 'JetBrains Mono, ui-monospace, monospace')
            .attr('font-size', '10px')
        );
    }

    // Series 1: Token Usage Area + Line
    if (mode === 'combined' || mode === 'tokens') {
      const tokenArea = d3
        .area<(typeof parsedData)[number]>()
        .x((d) => xScale(d.date))
        .y0(innerH)
        .y1((d) => yTokens(d.tokens))
        .curve(d3.curveMonotoneX);

      const tokenLine = d3
        .line<(typeof parsedData)[number]>()
        .x((d) => xScale(d.date))
        .y((d) => yTokens(d.tokens))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(parsedData)
        .attr('fill', 'url(#rt-token-grad)')
        .attr('d', tokenArea);

      g.append('path')
        .datum(parsedData)
        .attr('fill', 'none')
        .attr('stroke', isDark ? '#818cf8' : '#4f46e5')
        .attr('stroke-width', 2)
        .attr('d', tokenLine);
    }

    // Series 2: WebSocket Throughput Area + Line
    if (mode === 'combined' || mode === 'websocket') {
      const wsArea = d3
        .area<(typeof parsedData)[number]>()
        .x((d) => xScale(d.date))
        .y0(innerH)
        .y1((d) => yWs(d.wsTotal))
        .curve(d3.curveMonotoneX);

      const wsLine = d3
        .line<(typeof parsedData)[number]>()
        .x((d) => xScale(d.date))
        .y((d) => yWs(d.wsTotal))
        .curve(d3.curveMonotoneX);

      g.append('path')
        .datum(parsedData)
        .attr('fill', 'url(#rt-ws-grad)')
        .attr('d', wsArea);

      g.append('path')
        .datum(parsedData)
        .attr('fill', 'none')
        .attr('stroke', isDark ? '#22d3ee' : '#0891b2')
        .attr('stroke-width', 2)
        .attr('d', wsLine);

      if (mode === 'websocket') {
        const wsInLine = d3
          .line<(typeof parsedData)[number]>()
          .x((d) => xScale(d.date))
          .y((d) => yWs(d.wsInbound))
          .curve(d3.curveMonotoneX);

        g.append('path')
          .datum(parsedData)
          .attr('fill', 'none')
          .attr('stroke', isDark ? '#a78bfa' : '#7c3aed')
          .attr('stroke-width', 1.5)
          .attr('stroke-dasharray', '4 3')
          .attr('d', wsInLine);
      }
    }

    // Interactive invisible overlay for pointer bisection tooltip
    const bisectDate = d3.bisector<(typeof parsedData)[number], Date>((d) => d.date).left;
    g.append('rect')
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('fill', 'transparent')
      .style('cursor', 'crosshair')
      .on('pointermove', (event: PointerEvent) => {
        const [mx] = d3.pointer(event);
        const targetDate = xScale.invert(mx);
        const idx = bisectDate(parsedData, targetDate, 1);
        const d0 = parsedData[idx - 1];
        const d1 = parsedData[idx];
        const closest =
          !d1 || targetDate.getTime() - d0.date.getTime() < d1.date.getTime() - targetDate.getTime()
            ? d0
            : d1;
        if (!closest) return;
        setHovered({
          point: closest,
          x: margin.left + xScale(closest.date),
          yTokens: margin.top + yTokens(closest.tokens),
          yWs: margin.top + yWs(closest.wsTotal),
        });
      })
      .on('pointerleave', () => setHovered(null));
  }, [history, width, mode, theme]);

  const handleTestPulse = () => {
    const ok = sendPingBurst(6);
    setPulseNotice(ok ? 'Sent 6 WebSocket pings — watch throughput spike' : 'WebSocket not connected yet');
    window.setTimeout(() => setPulseNotice(null), 2600);
  };

  const handleExportTelemetryCsv = () => {
    if (history.length === 0) return;
    const rows = [
      ['Timestamp', 'Tokens', 'WS Inbound', 'WS Outbound', 'WS Total', 'Active Sockets'],
      ...history.map((p) => [
        p.ts,
        String(p.tokens),
        String(p.wsInbound),
        String(p.wsOutbound),
        String(p.wsTotal),
        String(p.activeSockets),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kestrel-live-telemetry-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tooltipLeft = hovered
    ? hovered.x > width - 210
      ? hovered.x - 196
      : hovered.x + 14
    : 0;

  return (
    <section
      aria-label="Real-time telemetry"
      className="rounded-2xl border border-white/75 bg-white/62 p-5 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.16),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]"
    >
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Real-time token &amp; WebSocket telemetry
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  paused
                    ? 'bg-amber-500'
                    : connectionState === 'connected'
                      ? 'bg-teal-500 animate-pulse'
                      : 'bg-slate-400'
                }`}
              />
              {paused
                ? 'Paused'
                : connectionState === 'connected'
                  ? 'Live stream'
                  : connectionState === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Connecting'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Rolling 60-second window sampled every {Math.round(sampleIntervalMs / 1000)}s over{' '}
            <span className="font-mono">/ws/notifications</span>
            {pulseNotice && (
              <span className="ml-2 font-medium text-indigo-600 dark:text-cyan-400">
                · {pulseNotice}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Interactive Series Filter */}
          <div
            role="group"
            aria-label="Telemetry chart series"
            className="flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-white/75 p-0.5 dark:border-white/[0.1] dark:bg-white/[0.05]"
          >
            {(
              [
                { id: 'combined', label: 'Combined' },
                { id: 'tokens', label: 'Tokens' },
                { id: 'websocket', label: 'WebSocket' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  mode === opt.id
                    ? 'bg-indigo-600 text-white shadow-xs dark:bg-cyan-500 dark:text-slate-950'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleTestPulse}
            title="Send 6 real WebSocket ping frames to inspect live throughput spike"
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200/80 bg-white/75 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-indigo-400/60 hover:text-indigo-700 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:border-cyan-400/50 dark:hover:text-cyan-300"
          >
            <Zap className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
            <span>Test WS pulse</span>
          </button>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label={paused ? 'Resume live stream' : 'Pause live stream'}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200/80 bg-white/75 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-white dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-200 dark:hover:bg-white/[0.1]"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleExportTelemetryCsv}
            aria-label="Export live telemetry as CSV"
            title="Download rolling 60s window as CSV"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/80 bg-white/75 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 disabled:opacity-45 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
          >
            <Download className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void loadSnapshot()}
            aria-label="Refresh telemetry snapshot"
            title="Reload snapshot"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200/80 bg-white/75 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="mt-5">
          <LoadingSkeleton rows={4} />
        </div>
      ) : error ? (
        <div className="mt-5">
          <ErrorState message={error} onRetry={loadSnapshot} />
        </div>
      ) : (
        <>
          {/* Compact Inline Telemetry Strip (Unboxed Tabular Readouts) */}
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-slate-200/60 py-3 sm:grid-cols-4 dark:border-white/[0.08]">
            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Tokens (60s window)
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-lg font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
                {metrics.totalTokensWindow.toLocaleString()}
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  peak {metrics.peakTokens}
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                WS messages (60s)
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-lg font-semibold tabular-nums text-cyan-700 dark:text-cyan-300">
                {metrics.totalWsWindow.toLocaleString()}
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  {metrics.totalInbound} in / {metrics.totalOutbound} out
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Active WebSockets
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                <Radio className="h-3.5 w-3.5 text-teal-600 dark:text-cyan-400" />
                {activeSockets}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Session cumulative
              </div>
              <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white">
                {cumulativeWsMessages.toLocaleString()}
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                  ws · {cumulativeTokens.toLocaleString()} tok
                </span>
              </div>
            </div>
          </div>

          {/* Interactive D3 Dual-Axis Chart */}
          <div ref={chartWrapRef} className="relative mt-4 w-full select-none">
            <svg
              ref={svgRef}
              width={width}
              height={height}
              role="img"
              aria-label="Interactive D3 chart of real-time token usage and WebSocket message throughput"
              className="block w-full overflow-visible"
            />

            {/* Declarative smooth hover crosshair overlay (zero D3 redraw flicker) */}
            {hovered && (
              <svg
                aria-hidden="true"
                width={width}
                height={height}
                viewBox={`0 0 ${width} ${height}`}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                <line
                  x1={hovered.x}
                  x2={hovered.x}
                  y1={18}
                  y2={height - 30}
                  stroke={theme === 'dark' ? 'rgba(226, 232, 240, 0.35)' : 'rgba(71, 85, 105, 0.3)'}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                {mode !== 'websocket' && (
                  <circle
                    cx={hovered.x}
                    cy={hovered.yTokens}
                    r={4.5}
                    fill={theme === 'dark' ? '#818cf8' : '#4f46e5'}
                    stroke={theme === 'dark' ? '#0f152b' : '#ffffff'}
                    strokeWidth={2}
                  />
                )}
                {mode !== 'tokens' && (
                  <circle
                    cx={hovered.x}
                    cy={hovered.yWs}
                    r={4.5}
                    fill={theme === 'dark' ? '#22d3ee' : '#0891b2'}
                    stroke={theme === 'dark' ? '#0f152b' : '#ffffff'}
                    strokeWidth={2}
                  />
                )}
              </svg>
            )}

            {hovered && (
              <div
                style={{ left: `${Math.max(8, tooltipLeft)}px`, top: '12px' }}
                className="pointer-events-none absolute z-20 w-44 rounded-xl border border-slate-200/90 bg-white p-2.5 text-xs shadow-xl ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#0F152B] dark:shadow-black/75"
              >
                <div className="border-b border-slate-200/70 pb-1 font-mono text-[11px] font-semibold tabular-nums text-slate-700 dark:border-white/[0.08] dark:text-slate-200">
                  {hovered.point.label}
                </div>
                <div className="mt-1.5 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-indigo-600 dark:text-indigo-300">Tokens</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {hovered.point.tokens.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-cyan-700 dark:text-cyan-300">WS total</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                      {hovered.point.wsTotal}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>In / Out</span>
                    <span className="font-mono tabular-nums">
                      {hovered.point.wsInbound} / {hovered.point.wsOutbound}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>Sockets</span>
                    <span className="font-mono tabular-nums">
                      {hovered.point.activeSockets}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Unboxed Legend */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              {mode !== 'websocket' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3.5 rounded-sm bg-indigo-600 dark:bg-indigo-400" />
                  Token usage (left axis)
                </span>
              )}
              {mode !== 'tokens' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-3.5 rounded-sm bg-cyan-600 dark:bg-cyan-400" />
                  WebSocket total frames (right axis)
                </span>
              )}
              {mode === 'websocket' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 border-t-2 border-dashed border-violet-600 dark:border-violet-400" />
                  Inbound frames
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1 font-mono text-[10px]">
              <Activity className="h-3 w-3" />
              Hover chart to inspect sample
            </span>
          </div>
        </>
      )}
    </section>
  );
}
