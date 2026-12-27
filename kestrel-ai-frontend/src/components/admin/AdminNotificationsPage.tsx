import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Plus, Search, Send } from 'lucide-react';
import { apiFetch } from '../../services/api';
import type {
  NotificationAudience,
  NotificationRecord,
  NotificationSeverity,
} from '../../shared/types';
import {
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusIndicator,
  formatRelativeTime,
} from '../common/UIStates';
import { AdminLayout } from './AdminLayout';

export function AdminNotificationsPage() {
  const [records, setRecords] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [audienceFilter, setAudienceFilter] = useState('all');

  const [composeOpen, setComposeOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<NotificationAudience>('all');
  const [severity, setSeverity] = useState<NotificationSeverity>('info');
  const [actionMode, setActionMode] = useState<'publish' | 'draft' | 'schedule'>('publish');
  const [scheduledFor, setScheduledFor] = useState('');

  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ notifications: NotificationRecord[] }>(
        '/api/admin/notifications'
      );
      setRecords(res.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const submitCompose = async () => {
    if (!title.trim() || !message.trim()) return;
    setSaving(true);
    try {
      await apiFetch('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify({
          title,
          message,
          audience,
          severity,
          action: actionMode,
          scheduledFor: actionMode === 'schedule' ? scheduledFor : undefined,
        }),
      });
      setConfirmPublishOpen(false);
      setComposeOpen(false);
      setTitle('');
      setMessage('');
      await loadNotifications();
    } finally {
      setSaving(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    if (actionMode === 'publish') {
      setConfirmPublishOpen(true);
    } else {
      submitCompose();
    }
  };

  const handlePublishExisting = async (id: string) => {
    await apiFetch(`/api/admin/notifications/${id}/publish`, { method: 'POST' });
    await loadNotifications();
  };

  const filtered = records.filter((n) => {
    const matchesSearch =
      !search.trim() ||
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.message.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || n.status === statusFilter;
    const matchesAudience = audienceFilter === 'all' || n.audience === audienceFilter;
    return matchesSearch && matchesStatus && matchesAudience;
  });

  const PreviewIcon =
    severity === 'success' ? CheckCircle2 : severity === 'warning' ? AlertTriangle : Info;
  const previewIconColor =
    severity === 'success'
      ? 'text-teal-600 dark:text-teal-400'
      : severity === 'warning'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-indigo-600 dark:text-indigo-400';

  return (
    <AdminLayout>
      <PageHeader
        title="Notifications"
        description="Broadcast live WebSocket popup alerts and manage scheduled announcements."
        actions={
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
          >
            <Plus className="h-4 w-4" />
            Create notification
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
            placeholder="Search notification title or body…"
            aria-label="Search notifications"
            className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by delivery status"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All statuses</option>
          <option value="sent">Sent</option>
          <option value="scheduled">Scheduled</option>
          <option value="draft">Draft</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={audienceFilter}
          onChange={(e) => setAudienceFilter(e.target.value)}
          aria-label="Filter by audience"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All audiences</option>
          <option value="admins">Admins only</option>
          <option value="analysts">Analysts & admins</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadNotifications} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No notifications found"
          description="Create a new announcement or broaden your status filters."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">Title & message</th>
                  <th className="px-5 py-3 font-medium">Audience</th>
                  <th className="px-5 py-3 font-medium">Delivery</th>
                  <th className="px-5 py-3 font-medium">Time</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                {filtered.map((n) => (
                  <tr key={n.id} className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]">
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {n.title}
                      </div>
                      <div className="mt-0.5 max-w-md truncate text-slate-500 dark:text-slate-400">
                        {n.message}
                      </div>
                    </td>
                    <td className="px-5 py-3 capitalize text-slate-700 dark:text-slate-300">
                      {n.audience === 'all' ? 'All users' : n.audience}
                    </td>
                    <td className="px-5 py-3">
                      <StatusIndicator
                        variant={
                          n.status === 'sent'
                            ? 'success'
                            : n.status === 'scheduled'
                              ? 'info'
                              : n.status === 'failed'
                                ? 'error'
                                : 'neutral'
                        }
                        label={
                          n.status === 'sent'
                            ? 'Sent'
                            : n.status === 'scheduled'
                              ? 'Scheduled'
                              : n.status === 'failed'
                                ? 'Failed'
                                : 'Draft'
                        }
                      />
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatRelativeTime(n.sentAt || n.scheduledFor || n.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {n.status !== 'sent' ? (
                        <button
                          type="button"
                          onClick={() => handlePublishExisting(n.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
                        >
                          <Send className="h-3 w-3" />
                          Publish now
                        </button>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Delivered</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Compose Notification + Live Toast Preview Drawer */}
      <Drawer
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Compose notification"
        subtitle="Publishing sends an authorized WebSocket toast to connected users immediately."
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="notif-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Title
            </label>
            <input
              id="notif-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Q4 Engineering Knowledge Base Updated"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>

          <div>
            <label
              htmlFor="notif-msg"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Message
            </label>
            <textarea
              id="notif-msg"
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Concise update delivered to toast popup and notification center…"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="notif-audience"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Audience scope
              </label>
              <select
                id="notif-audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value as NotificationAudience)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="all">All active users</option>
                <option value="analysts">Analysts & administrators</option>
                <option value="admins">Administrators only</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="notif-severity"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Severity
              </label>
              <select
                id="notif-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as NotificationSeverity)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              >
                <option value="info">Information</option>
                <option value="success">Success</option>
                <option value="warning">Warning</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="notif-action"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Delivery mode
            </label>
            <select
              id="notif-action"
              value={actionMode}
              onChange={(e) =>
                setActionMode(e.target.value as 'publish' | 'draft' | 'schedule')
              }
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            >
              <option value="publish">Publish immediately via WebSocket</option>
              <option value="schedule">Schedule for later</option>
              <option value="draft">Save as draft</option>
            </select>
          </div>

          {actionMode === 'schedule' && (
            <div>
              <label
                htmlFor="notif-schedule"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Scheduled time
              </label>
              <input
                id="notif-schedule"
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
              />
            </div>
          )}

          {/* Live Toast & Center Preview */}
          <div className="border-t border-slate-200/80 pt-4 dark:border-white/[0.08]">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live toast popup preview
            </div>
            <div className="mt-2 flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-lg dark:border-white/[0.09] dark:bg-[#101526]">
              <PreviewIcon className={`mt-0.5 h-4 w-4 shrink-0 ${previewIconColor}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {title.trim() || 'Notification title'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">Just now</span>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {message.trim() || 'Live notification message appears here.'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {actionMode === 'publish'
                ? 'Review & publish'
                : actionMode === 'schedule'
                  ? 'Schedule'
                  : 'Save draft'}
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        open={confirmPublishOpen}
        title="Publish live notification"
        description={`Send "${title}" to audience "${
          audience === 'all' ? 'All active users' : audience
        }" immediately over WebSocket? Connected eligible users will receive a popup toast right away.`}
        confirmLabel="Publish now"
        busy={saving}
        onCancel={() => setConfirmPublishOpen(false)}
        onConfirm={submitCompose}
      />
    </AdminLayout>
  );
}
