import { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';

type PolicyTab = 'privacy' | 'security' | 'terms';

const POLICY_CONTENT: Record<
  PolicyTab,
  { title: string; updated: string; summary: string; points: string[] }
> = {
  privacy: {
    title: 'Privacy Policy',
    updated: 'Effective November 2026',
    summary:
      'Kestrel processes prompts, workspace citations, and session identifiers solely to deliver grounded enterprise answers and role-aware administration.',
    points: [
      'Session authentication uses an HTTP cookie and scoped workspace headers without third-party ad tracking.',
      'Conversation history and feedback records remain scoped to your authenticated account and authorized workspace reviewers.',
      'Administrators cannot view raw user passwords; credentials are stored exclusively as salted scrypt cryptographic hashes on the server.',
    ],
  },
  security: {
    title: 'Data Security & Governance',
    updated: 'Policy Standard RBAC-v4',
    summary:
      'All data-source connections, model credentials, and administrative permissions are enforced server-side before returning any workspace payload.',
    points: [
      'Repository tokens and API keys remain isolated on the server and are never exposed in browser network responses.',
      'Administrative role and account status updates generate immutable audit log entries.',
      'Grounded AI answers attach citations only from repositories actively selected in your workspace context.',
    ],
  },
  terms: {
    title: 'Workspace Terms of Use',
    updated: 'Enterprise Edition',
    summary:
      'Use of the Kestrel AI workspace is governed by your organization’s internal access policies and approved data-source boundaries.',
    points: [
      'Verify cited source excerpts before acting on operational, security, or compliance recommendations.',
      'Accounts are provisioned with least-privilege permissions (Member, Analyst, or Admin) assigned by workspace administrators.',
      'Report inaccurate or outdated repository citations using the per-answer feedback controls.',
    ],
  },
};

export const APP_VERSION = 'v1.0.0';

export function Footer({
  variant = 'workspace',
}: {
  variant?: 'workspace' | 'auth' | 'compact';
}) {
  const [activePolicy, setActivePolicy] = useState<PolicyTab | null>(null);

  useEffect(() => {
    if (!activePolicy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePolicy(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePolicy]);

  const isAuth = variant === 'auth';
  const isCompact = variant === 'compact';

  return (
    <>
      <footer
        className={
          isAuth
            ? 'relative z-10 mt-6 w-full max-w-[900px] shrink-0 px-2 py-2 text-xs text-white/85'
            : isCompact
              ? 'relative z-10 w-full shrink-0 border-t border-slate-200/70 pt-4 text-[11px] text-slate-500 dark:border-white/[0.08] dark:text-slate-400'
              : 'relative z-20 shrink-0 border-t border-white/60 bg-white/55 px-4 py-2 text-[11px] text-slate-600 backdrop-blur-2xl sm:px-6 dark:border-white/[0.09] dark:bg-[#0A0E1D]/65 dark:text-slate-400'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <span
              className={
                isAuth
                  ? 'font-medium text-white'
                  : 'font-medium text-slate-700 dark:text-slate-300'
              }
            >
              © 2026 Kestrel
            </span>
            <span aria-hidden="true" className={isAuth ? 'text-white/50' : 'text-slate-400'}>
              ·
            </span>
            <span className={isAuth ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}>
              Enterprise AI Workspace
            </span>
          </div>

          <nav
            aria-label="Footer legal and version links"
            className="flex flex-wrap items-center gap-x-4 gap-y-1"
          >
            <button
              type="button"
              onClick={() => setActivePolicy('privacy')}
              className={
                isAuth
                  ? 'whitespace-nowrap transition-colors hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-white'
                  : 'whitespace-nowrap transition-colors hover:text-indigo-600 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:text-cyan-400'
              }
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setActivePolicy('security')}
              className={
                isAuth
                  ? 'whitespace-nowrap transition-colors hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-white'
                  : 'whitespace-nowrap transition-colors hover:text-indigo-600 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:text-cyan-400'
              }
            >
              Data Security
            </button>
            <button
              type="button"
              onClick={() => setActivePolicy('terms')}
              className={
                isAuth
                  ? 'whitespace-nowrap transition-colors hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-white'
                  : 'whitespace-nowrap transition-colors hover:text-indigo-600 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:hover:text-cyan-400'
              }
            >
              Terms
            </button>
            <span
              aria-hidden="true"
              className={isAuth ? 'text-white/40' : 'text-slate-300 dark:text-white/15'}
            >
              |
            </span>
            <span
              className={`font-mono tabular-nums whitespace-nowrap ${
                isAuth ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {APP_VERSION}
            </span>
          </nav>
        </div>
      </footer>

      {activePolicy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={POLICY_CONTENT[activePolicy].title}
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setActivePolicy(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl border border-white/75 bg-white/92 p-6 text-slate-900 shadow-2xl backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#10152B]/95 dark:text-slate-100">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-cyan-400">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-semibold">
                    {POLICY_CONTENT[activePolicy].title}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {POLICY_CONTENT[activePolicy].updated} · {APP_VERSION}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                aria-label="Close policy dialog"
                className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-1 rounded-xl bg-slate-100/90 p-1 dark:bg-white/[0.05]">
              {(['privacy', 'security', 'terms'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActivePolicy(tab)}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    activePolicy === tab
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1A2140] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab === 'privacy' ? 'Privacy' : tab === 'security' ? 'Security' : 'Terms'}
                </button>
              ))}
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {POLICY_CONTENT[activePolicy].summary}
            </p>
            <ul className="mt-3 space-y-2 border-t border-slate-200/80 pt-3 text-xs leading-relaxed text-slate-600 dark:border-white/[0.08] dark:text-slate-400">
              {POLICY_CONTENT[activePolicy].points.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500 dark:bg-cyan-400" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                className="rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:brightness-110"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
