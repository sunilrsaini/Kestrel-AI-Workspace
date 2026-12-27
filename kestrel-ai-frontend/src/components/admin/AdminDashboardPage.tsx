import { useCallback, useEffect, useState } from 'react';
import { Activity, BarChart2, Cpu, Download, Table2, TrendingUp, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PIXABAY_MEDIA } from '../../shared/media';
import { apiFetch } from '../../services/api';
import type { AnalyticsSummary, DateRangePreset } from '../../shared/types';
import {
  ErrorState,
  LoadingSkeleton,
  StatusIndicator,
  formatRelativeTime,
} from '../common/UIStates';
import { AdminLayout } from './AdminLayout';
import { RealtimeTelemetryPanel } from './RealtimeTelemetryPanel';

export function AdminDashboardPage() {
  const [range, setRange] = useState<DateRangePreset>('30d');
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sourceViewMode, setSourceViewMode] = useState<'chart' | 'table'>('chart');
  const [timelineViewMode, setTimelineViewMode] = useState<'chart' | 'table'>('chart');
  const [heroArtFailed, setHeroArtFailed] = useState(false);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AnalyticsSummary>(`/api/admin/analytics?range=${range}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handleExportCsv = () => {
    if (!data) return;
    const rows = [
      ['Date', 'Tokens', 'Queries', 'Active Users'],
      ...data.usageTimeline.map((d) => [d.date, String(d.tokens), String(d.queries), String(d.activeUsers)]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kestrel-analytics-${data.range}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const maxSourceTokens =
    data && data.tokensBySource.length > 0
      ? Math.max(...data.tokensBySource.map((s) => s.tokens))
      : 1;

  const maxTimelineTokens =
    data && data.usageTimeline.length > 0
      ? Math.max(...data.usageTimeline.map((d) => d.tokens))
      : 1;

  return (
    <AdminLayout>
      {/* Art-Directed Admin Hero Header */}
      <div className="relative overflow-hidden rounded-3xl border border-white/80 bg-white/75 p-6 shadow-[0_18px_46px_-18px_rgba(67,56,202,0.22),inset_0_1px_0_rgba(255,255,255,0.92)] dark:border-white/[0.12] dark:bg-[#0E142B]/80 dark:shadow-[0_20px_50px_-18px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)]">
        {!heroArtFailed && (
          <img
            src={PIXABAY_MEDIA.adminHero}
            alt="Enterprise server rack cluster with blue status indicators"
            referrerPolicy="no-referrer"
            onError={() => setHeroArtFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-60 dark:opacity-28"
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#f8faff] via-[#f4f6ff]/92 to-[#f4f6ff]/25 dark:from-[#0C1226] dark:via-[#0E142B]/90 dark:to-[#0E142B]/40"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-indigo-500/60 to-cyan-400/60"
        />
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-indigo-700 dark:text-cyan-300">
              Enterprise Operations
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 text-balance sm:text-3xl dark:text-white">
              Usage &amp; Feedback <span className="text-kestrel-gradient">Analytics</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {data
                ? `${data.periodLabel} · ${data.dataFreshness}`
                : 'Workspace adoption, token consumption, and live WebSocket metrics'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Reporting date range"
              className="flex items-center gap-1 rounded-xl border border-white/80 bg-white/80 p-1 shadow-xs backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#0B1022]/80"
            >
              {(['7d', '30d', '90d'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRange(preset)}
                  className={`whitespace-nowrap rounded-lg px-3 py-1 text-xs font-medium transition-all ${
                    range === preset
                      ? 'bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {preset === '7d' ? '7 days' : preset === '30d' ? '30 days' : '90 days'}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!data}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300/80 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs backdrop-blur-xl transition-all hover:border-indigo-400/60 hover:bg-white hover:text-indigo-700 disabled:opacity-50 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-slate-100 dark:hover:bg-white/[0.14]"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchAnalytics} />
      ) : data ? (
        <>
          {/* Creative Bento KPI Row */}
          <section aria-label="Key metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rim-accent-top group relative overflow-hidden rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-12px_rgba(79,70,229,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/65 dark:border-white/[0.11] dark:bg-[#10162B]/66 dark:shadow-[0_12px_34px_-12px_rgba(0,0,0,0.55)] dark:hover:border-indigo-400/45">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total users
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/12 text-indigo-600 transition-transform duration-200 group-hover:scale-105 dark:bg-indigo-500/20 dark:text-indigo-300">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.kpis.totalUsers.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Provisioned workspace seats
              </div>
            </div>

            <div className="rim-accent-top group relative overflow-hidden rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-12px_rgba(6,182,212,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-400/65 dark:border-white/[0.11] dark:bg-[#10162B]/66 dark:shadow-[0_12px_34px_-12px_rgba(0,0,0,0.55)] dark:hover:border-cyan-400/45">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Monthly active users
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 transition-transform duration-200 group-hover:scale-105 dark:bg-cyan-500/20 dark:text-cyan-300">
                  <Activity className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.kpis.monthlyActiveUsers.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Distinct accounts in 30d window
              </div>
            </div>

            <div className="rim-accent-top group relative overflow-hidden rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-12px_rgba(124,58,237,0.18),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-400/65 dark:border-white/[0.11] dark:bg-[#10162B]/66 dark:shadow-[0_12px_34px_-12px_rgba(0,0,0,0.55)] dark:hover:border-violet-400/45">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Weekly active users
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 transition-transform duration-200 group-hover:scale-105 dark:bg-violet-500/20 dark:text-violet-300">
                  <TrendingUp className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.kpis.weeklyActiveUsers.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Distinct accounts in trailing 7d UTC
              </div>
            </div>

            <div className="rim-accent-top group relative overflow-hidden rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-12px_rgba(245,158,11,0.16),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-2xl transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400/65 dark:border-white/[0.11] dark:bg-[#10162B]/66 dark:shadow-[0_12px_34px_-12px_rgba(0,0,0,0.55)] dark:hover:border-amber-400/45">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total token usage
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 transition-transform duration-200 group-hover:scale-105 dark:bg-amber-500/20 dark:text-amber-300">
                  <Cpu className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.kpis.totalTokens.toLocaleString()}
              </div>
              <div className="mt-1 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                ~{data.kpis.avgTokensPerAnswer} tokens / answer · {data.range}
              </div>
            </div>
          </section>

          {/* Real-Time D3 Token Usage & WebSocket Throughput Panel */}
          <RealtimeTelemetryPanel />

          {/* Analytics Row: Token Usage by Data Source & Feedback Summary */}
          <section className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-white/75 bg-white/62 p-5 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl lg:col-span-2 dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Token usage by data source
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Combined prompt and completion tokens attributed per repository
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSourceViewMode((m) => (m === 'chart' ? 'table' : 'chart'))
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/75 bg-white/55 px-2.5 py-1 text-xs font-medium text-slate-600 backdrop-blur-md transition-colors hover:bg-white/85 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
                >
                  {sourceViewMode === 'chart' ? (
                    <>
                      <Table2 className="h-3.5 w-3.5" /> Table view
                    </>
                  ) : (
                    <>
                      <BarChart2 className="h-3.5 w-3.5" /> Chart view
                    </>
                  )}
                </button>
              </div>

              {sourceViewMode === 'chart' ? (
                <div className="mt-5 space-y-4">
                  {data.tokensBySource.map((src) => {
                    const pct = Math.max(4, Math.round((src.tokens / maxSourceTokens) * 100));
                    return (
                      <div key={src.sourceId} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {src.sourceName}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {src.tokens.toLocaleString()} tokens · {src.queries} queries
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/60 dark:bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-400 transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                      <tr>
                        <th className="py-2 font-medium">Data source</th>
                        <th className="py-2 font-medium">Type</th>
                        <th className="py-2 text-right font-medium">Queries</th>
                        <th className="py-2 text-right font-medium">Tokens</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {data.tokensBySource.map((src) => (
                        <tr key={src.sourceId} className="h-9">
                          <td className="font-medium text-slate-900 dark:text-slate-100">
                            {src.sourceName}
                          </td>
                          <td className="capitalize text-slate-600 dark:text-slate-400">
                            {src.sourceType}
                          </td>
                          <td className="text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {src.queries.toLocaleString()}
                          </td>
                          <td className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {src.tokens.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Feedback Summary Panel with Radial Progress Ring */}
            <div className="rim-accent-top rounded-2xl border border-white/80 bg-white/68 p-5 shadow-[0_10px_30px_-12px_rgba(79,70,229,0.16),inset_0_1px_0_rgba(255,255,255,0.88)] backdrop-blur-2xl dark:border-white/[0.11] dark:bg-[#10162B]/66 dark:shadow-[0_12px_34px_-12px_rgba(0,0,0,0.55)]">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Feedback summary
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Answer quality ratings across {data.kpis.totalFeedbackCount} responses
              </p>

              <div className="mt-5 flex items-center gap-4">
                <div className="relative h-24 w-24 shrink-0">
                  <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
                    <defs>
                      <linearGradient id="feedback-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#4f46e5" />
                        <stop offset="55%" stopColor="#7c3aed" />
                        <stop offset="100%" stopColor="#06b6d4" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="9"
                      className="text-slate-200/80 dark:text-white/[0.08]"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      fill="none"
                      stroke="url(#feedback-ring-grad)"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={`${2 * Math.PI * 40}`}
                      strokeDashoffset={`${2 * Math.PI * 40 * (1 - Math.max(0, Math.min(100, data.kpis.helpfulRate)) / 100)}`}
                      className="transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {data.kpis.helpfulRate}%
                    </span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Helpful rating
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-400">
                      {data.feedbackBreakdown.helpful}
                    </span>{' '}
                    positive vs{' '}
                    <span className="font-mono tabular-nums text-rose-600 dark:text-rose-400">
                      {data.feedbackBreakdown.notHelpful}
                    </span>{' '}
                    flagged
                  </p>
                </div>
              </div>

              <dl className="mt-5 space-y-2.5 border-t border-white/60 pt-4 text-xs dark:border-white/[0.08]">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Helpful ratings</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {data.feedbackBreakdown.helpful}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Not helpful ratings</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {data.feedbackBreakdown.notHelpful}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Pending admin review</dt>
                  <dd className="font-mono font-medium tabular-nums text-amber-700 dark:text-amber-400">
                    {data.feedbackBreakdown.pendingReview}
                  </dd>
                </div>
              </dl>

              <div className="mt-5">
                <Link
                  to="/admin/feedback"
                  className="text-xs font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
                >
                  Open feedback triage queue →
                </Link>
              </div>
            </div>
          </section>

          {/* Usage Over Time */}
          <section className="rounded-2xl border border-white/75 bg-white/62 p-5 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Usage over time
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daily token consumption ({data.periodLabel})
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setTimelineViewMode((m) => (m === 'chart' ? 'table' : 'chart'))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/75 bg-white/55 px-2.5 py-1 text-xs font-medium text-slate-600 backdrop-blur-md transition-colors hover:bg-white/85 dark:border-white/12 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.1]"
              >
                {timelineViewMode === 'chart' ? (
                  <>
                    <Table2 className="h-3.5 w-3.5" /> Table view
                  </>
                ) : (
                  <>
                    <BarChart2 className="h-3.5 w-3.5" /> Chart view
                  </>
                )}
              </button>
            </div>

            {timelineViewMode === 'chart' ? (
              <div className="relative mt-6 pt-5">
                {/* Horizontal dashed gridlines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-6 top-5 flex flex-col justify-between"
                >
                  <div className="border-t border-dashed border-slate-300/60 dark:border-white/[0.08]" />
                  <div className="border-t border-dashed border-slate-300/60 dark:border-white/[0.08]" />
                  <div className="border-t border-dashed border-slate-300/60 dark:border-white/[0.08]" />
                  <div className="border-t border-slate-300/70 dark:border-white/[0.12]" />
                </div>

                <div className="relative z-10 flex h-48 items-end gap-1.5 sm:gap-2">
                  {data.usageTimeline.map((point) => {
                    const heightPct = Math.max(8, Math.round((point.tokens / maxTimelineTokens) * 100));
                    return (
                      <div
                        key={point.date}
                        className="group relative flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                      >
                        <div className="pointer-events-none absolute -top-11 z-20 hidden whitespace-nowrap rounded-lg border border-slate-200/90 bg-white px-2 py-1 text-[10px] shadow-lg group-hover:block dark:border-white/15 dark:bg-[#0F152B]">
                          <div className="font-semibold text-slate-900 dark:text-white">{point.label}</div>
                          <div className="font-mono tabular-nums text-indigo-600 dark:text-cyan-300">
                            {point.tokens.toLocaleString()} tok · {point.queries}q
                          </div>
                        </div>
                        <div className="relative flex w-full flex-1 items-end justify-center">
                          <div
                            className="w-full max-w-9 rounded-t-lg bg-gradient-to-t from-indigo-600 via-violet-500 to-cyan-400 opacity-85 shadow-[0_0_16px_-4px_rgba(99,102,241,0.4)] transition-all duration-200 group-hover:opacity-100 group-hover:brightness-110"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="hidden truncate font-mono text-[10px] tabular-nums text-slate-500 sm:block dark:text-slate-400">
                          {point.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                    <tr>
                      <th className="py-2 font-medium">Date</th>
                      <th className="py-2 text-right font-medium">Active users</th>
                      <th className="py-2 text-right font-medium">Queries</th>
                      <th className="py-2 text-right font-medium">Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {data.usageTimeline.map((point) => (
                      <tr key={point.date} className="h-9">
                        <td className="font-mono text-slate-700 dark:text-slate-300">
                          {point.date}
                        </td>
                        <td className="text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {point.activeUsers}
                        </td>
                        <td className="text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {point.queries.toLocaleString()}
                        </td>
                        <td className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {point.tokens.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Recent Feedback Table */}
          <section className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
            <div className="flex items-center justify-between border-b border-white/60 px-5 py-4 dark:border-white/[0.09]">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Recent answer feedback
              </h2>
              <Link
                to="/admin/feedback"
                className="text-xs font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
              >
                View all
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Rating</th>
                    <th className="px-5 py-2.5 font-medium">Conversation</th>
                    <th className="px-5 py-2.5 font-medium">User</th>
                    <th className="px-5 py-2.5 font-medium">Comment</th>
                    <th className="px-5 py-2.5 text-right font-medium">Submitted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                  {data.recentFeedback.map((fb) => (
                    <tr key={fb.id} className="h-11 transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]">
                      <td className="px-5">
                        <StatusIndicator
                          variant={fb.rating === 'helpful' ? 'success' : 'error'}
                          label={fb.rating === 'helpful' ? 'Helpful' : 'Not helpful'}
                        />
                      </td>
                      <td className="px-5 font-medium text-slate-900 dark:text-slate-100">
                        {fb.conversationTitle}
                      </td>
                      <td className="px-5 text-slate-600 dark:text-slate-300">{fb.userName}</td>
                      <td className="max-w-xs truncate px-5 text-slate-600 dark:text-slate-400">
                        {fb.comment || (
                          <span className="italic text-slate-400 dark:text-slate-500">
                            No comment provided
                          </span>
                        )}
                      </td>
                      <td className="px-5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatRelativeTime(fb.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </AdminLayout>
  );
}
