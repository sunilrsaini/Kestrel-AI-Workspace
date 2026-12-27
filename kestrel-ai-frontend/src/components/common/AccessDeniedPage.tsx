import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { AppShell } from '../layout/AppShell';

export function AccessDeniedPage() {
  const { user } = useAuth();

  return (
    <AppShell>
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white/90 p-8 text-center shadow-xl shadow-slate-900/5 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#101526]/90">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-semibold text-slate-900 dark:text-white">
            Access denied
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Your current role (<span className="font-medium capitalize">{user?.role || 'guest'}</span>)
            does not include permission to view this administration page. All protected operations
            are verified on the server.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Link
              to="/chat"
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-sm font-medium text-white shadow-xs shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:to-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Return to Chat
            </Link>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
