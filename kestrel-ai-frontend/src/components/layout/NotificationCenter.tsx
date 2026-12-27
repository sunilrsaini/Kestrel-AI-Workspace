import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, Check, CheckCircle2, Info, Wifi, WifiOff } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';
import { formatRelativeTime } from '../common/UIStates';

export function NotificationCenter({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { notifications, unreadCount, connectionState, markAsRead, markAllAsRead } =
    useNotifications();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        const target = e.target as HTMLElement;
        if (!target.closest('[data-notification-bell="true"]')) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    window.addEventListener('mousedown', handleClick);
    return () => {
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('mousedown', handleClick);
    };
  }, [open, onClose]);

  if (!open) return null;

  const displayed =
    filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Notification center"
      className="fixed inset-x-3 top-15 z-50 flex max-h-[75vh] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_20px_50px_-14px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/[0.04] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 dark:border-white/[0.14] dark:bg-[#0F152B] dark:shadow-black/75 dark:ring-white/[0.04]"
    >
      <div className="flex items-center justify-between border-b border-slate-200/75 px-4 py-3 dark:border-white/[0.08]">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Notifications
          </h2>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            {connectionState === 'connected' ? (
              <>
                <Wifi className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                <span>Live delivery connected</span>
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                <span>
                  {connectionState === 'reconnecting' ? 'Reconnecting stream…' : 'Offline'}
                </span>
              </>
            )}
          </div>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllAsRead}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-500/10 focus-visible:outline-2 focus-visible:outline-cyan-500 dark:text-cyan-400 dark:hover:bg-cyan-500/15"
          >
            <Check className="h-3.5 w-3.5" />
            Mark all read
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 border-b border-slate-200/75 bg-slate-50 px-4 py-2 dark:border-white/[0.08] dark:bg-[#141B34]">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
            filter === 'all'
              ? 'bg-white text-slate-900 shadow-xs dark:bg-white/12 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          All ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
            filter === 'unread'
              ? 'bg-white/85 text-slate-900 shadow-xs dark:bg-white/12 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
          }`}
        >
          Unread ({unreadCount})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06]">
        {displayed.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <Bell className="mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Live system and team updates will appear here.
            </p>
          </div>
        ) : (
          displayed.map((item) => {
            const Icon =
              item.severity === 'success'
                ? CheckCircle2
                : item.severity === 'warning'
                  ? AlertTriangle
                  : Info;
            const iconColor =
              item.severity === 'success'
                ? 'text-teal-600 dark:text-teal-400'
                : item.severity === 'warning'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-indigo-600 dark:text-indigo-400';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => markAsRead(item.id)}
                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/60 focus-visible:bg-white/60 focus-visible:outline-none dark:hover:bg-white/[0.05] ${
                  !item.read ? 'bg-indigo-500/[0.08] dark:bg-cyan-500/[0.08]' : ''
                }`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`truncate text-xs ${
                        !item.read
                          ? 'font-semibold text-slate-900 dark:text-slate-100'
                          : 'font-medium text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.message}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
