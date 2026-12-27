import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNotifications } from '../../context/NotificationContext';
import { formatRelativeTime } from '../common/UIStates';

export function NotificationToastStack() {
  const { toasts, dismissToast, markAsRead } = useNotifications();

  return (
    <div
      aria-label="Live notifications"
      className="pointer-events-none fixed inset-x-3 top-16 z-40 flex flex-col gap-2 sm:inset-x-auto sm:right-5 sm:top-[4.25rem] sm:w-96"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const Icon =
            toast.severity === 'success'
              ? CheckCircle2
              : toast.severity === 'warning'
                ? AlertTriangle
                : Info;
          const iconColor =
            toast.severity === 'success'
              ? 'text-teal-600 dark:text-teal-400'
              : toast.severity === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-indigo-600 dark:text-indigo-400';

          return (
            <motion.div
              key={toast.id}
              layout="position"
              initial={{ opacity: 0, x: 24, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              role="status"
              className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-white/75 bg-white/78 p-3.5 shadow-[0_18px_40px_-14px_rgba(79,70,229,0.22)] backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/82 dark:shadow-black/55"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {toast.title}
                  </p>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                    {formatRelativeTime(toast.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  markAsRead(toast.id);
                  dismissToast(toast.id);
                }}
                aria-label={`Dismiss notification: ${toast.title}`}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:bg-white/[0.06] dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
