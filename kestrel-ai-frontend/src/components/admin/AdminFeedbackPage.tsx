import { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { FeedbackRecord, FeedbackReviewStatus } from '../../shared/types';
import {
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusIndicator,
  formatRelativeTime,
} from '../common/UIStates';
import { AdminLayout } from './AdminLayout';

export function AdminFeedbackPage() {
  const [records, setRecords] = useState<FeedbackRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selected, setSelected] = useState<FeedbackRecord | null>(null);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ feedback: FeedbackRecord[] }>('/api/admin/feedback');
      setRecords(res.feedback);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load feedback.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFeedback();
  }, [loadFeedback]);

  const handleStatusUpdate = async (id: string, reviewStatus: FeedbackReviewStatus) => {
    const res = await apiFetch<{ record: FeedbackRecord }>(`/api/admin/feedback/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ reviewStatus }),
    });
    setRecords((prev) => prev.map((r) => (r.id === id ? res.record : r)));
    if (selected?.id === id) setSelected(res.record);
  };

  const filtered = records.filter((f) => {
    const matchesSearch =
      !search.trim() ||
      f.conversationTitle.toLowerCase().includes(search.toLowerCase()) ||
      f.comment.toLowerCase().includes(search.toLowerCase()) ||
      f.sourceNames.some((s) => s.toLowerCase().includes(search.toLowerCase()));
    const matchesRating = ratingFilter === 'all' || f.rating === ratingFilter;
    const matchesStatus = statusFilter === 'all' || f.reviewStatus === statusFilter;
    return matchesSearch && matchesRating && matchesStatus;
  });

  const helpfulCount = records.filter((f) => f.rating === 'helpful').length;
  const helpfulPct =
    records.length > 0 ? Math.round((helpfulCount / records.length) * 100) : 100;

  const handleExportCsv = () => {
    const header = 'Created,User,Rating,ReviewStatus,Conversation,Sources,Comment';
    const rows = filtered.map((fb) =>
      [
        fb.createdAt,
        fb.userName,
        fb.rating,
        fb.reviewStatus,
        fb.conversationTitle,
        fb.sourceNames.join('; '),
        fb.comment || '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kestrel-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AdminLayout>
      <PageHeader
        title="User Feedback"
        description={`${records.length} answer ratings · ${helpfulPct}% helpfulness rate`}
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/75 bg-white/70 px-3.5 py-2 text-xs font-medium text-slate-700 backdrop-blur-md transition-colors hover:bg-white disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.1]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search comments, sources, or conversation…"
            aria-label="Search feedback"
            className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
          />
        </div>
        <select
          value={ratingFilter}
          onChange={(e) => setRatingFilter(e.target.value)}
          aria-label="Filter by rating"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All ratings</option>
          <option value="helpful">Helpful</option>
          <option value="not_helpful">Not helpful</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by review status"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All review states</option>
          <option value="pending">Pending review</option>
          <option value="reviewed">Reviewed</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadFeedback} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No feedback matches your filters"
          description="Feedback submitted on AI answers will appear here for review."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Rating</th>
                  <th className="px-5 py-3 font-medium">Comment</th>
                  <th className="px-5 py-3 font-medium">Conversation</th>
                  <th className="px-5 py-3 font-medium">Source</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                {filtered.map((fb) => (
                  <tr key={fb.id} className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]">
                    <td className="px-5 py-3">
                      <StatusIndicator
                        variant={fb.rating === 'helpful' ? 'success' : 'error'}
                        label={fb.rating === 'helpful' ? 'Helpful' : 'Not helpful'}
                      />
                    </td>
                    <td className="max-w-xs truncate px-5 py-3 text-slate-700 dark:text-slate-300">
                      {fb.comment ? (
                        fb.comment
                      ) : (
                        <span className="italic text-slate-400 dark:text-slate-500">
                          No comment provided
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                      {fb.conversationTitle}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">
                      {fb.sourceNames.join(', ')}
                    </td>
                    <td className="px-5 py-3">
                      <StatusIndicator
                        variant={
                          fb.reviewStatus === 'resolved'
                            ? 'success'
                            : fb.reviewStatus === 'pending'
                              ? 'warning'
                              : 'info'
                        }
                        label={
                          fb.reviewStatus === 'pending'
                            ? 'Pending'
                            : fb.reviewStatus === 'reviewed'
                              ? 'Reviewed'
                              : 'Resolved'
                        }
                      />
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatRelativeTime(fb.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(fb)}
                        className="rounded-lg px-2.5 py-1 font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Feedback Context Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Feedback review"
        subtitle={
          selected ? `${selected.conversationTitle} · ${formatRelativeTime(selected.createdAt)}` : ''
        }
      >
        {selected && (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between rounded-2xl border border-slate-200/90 bg-slate-50/75 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Rating</div>
                <div className="mt-1">
                  <StatusIndicator
                    variant={selected.rating === 'helpful' ? 'success' : 'error'}
                    label={selected.rating === 'helpful' ? 'Helpful' : 'Not helpful'}
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="fb-review-status"
                  className="block text-slate-500 dark:text-slate-400"
                >
                  Review status
                </label>
                <select
                  id="fb-review-status"
                  value={selected.reviewStatus}
                  onChange={(e) =>
                    handleStatusUpdate(selected.id, e.target.value as FeedbackReviewStatus)
                  }
                  className="mt-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                >
                  <option value="pending">Pending</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>
            </div>

            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">User comment</h3>
              <p className="mt-1.5 rounded-xl border border-slate-200/90 p-3 leading-relaxed text-slate-700 dark:border-white/[0.08] dark:text-slate-300">
                {selected.comment || (
                  <span className="italic text-slate-400">No comment was provided.</span>
                )}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                Permitted question excerpt
              </h3>
              <p className="mt-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 leading-relaxed text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300">
                {selected.questionExcerpt}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                Permitted AI answer excerpt
              </h3>
              <p className="mt-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3 leading-relaxed text-slate-700 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300">
                {selected.answerExcerpt}
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-slate-700 dark:text-slate-300">
                Sources attached
              </h3>
              <p className="mt-1 text-slate-600 dark:text-slate-400">
                {selected.sourceNames.join(' · ')}
              </p>
            </div>
          </div>
        )}
      </Drawer>
    </AdminLayout>
  );
}
