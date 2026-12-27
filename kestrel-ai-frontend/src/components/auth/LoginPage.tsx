import React, { useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Eye,
  EyeOff,
  FileSearch,
  Loader2,
  Moon,
  Network,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PIXABAY_MEDIA } from '../../shared/media';
import { UserAvatar } from '../common/UIStates';
import { Footer } from '../layout/Footer';

export function LoginPage() {
  const { availableAccounts, signIn, register, switchAccount, theme, toggleTheme } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [email, setEmail] = useState('elena.vance@kestrel.internal');
  const [password, setPassword] = useState('Kestrel@2026');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quickLoadingId, setQuickLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [artFailed, setArtFailed] = useState(false);

  const quickAccounts =
    availableAccounts.length > 0
      ? availableAccounts.slice(0, 3)
      : [
          {
            id: 'usr-elena',
            name: 'Elena Vance',
            email: 'elena.vance@kestrel.internal',
            role: 'admin' as const,
            title: 'VP of Platform Engineering',
            avatarUrl: PIXABAY_MEDIA.avatars['usr-elena'],
          },
          {
            id: 'usr-marcus',
            name: 'Marcus Chen',
            email: 'marcus.chen@kestrel.internal',
            role: 'analyst' as const,
            title: 'Staff Data Architect',
            avatarUrl: PIXABAY_MEDIA.avatars['usr-marcus'],
          },
          {
            id: 'usr-priya',
            name: 'Priya Nair',
            email: 'priya.nair@kestrel.internal',
            role: 'member' as const,
            title: 'Senior Product Specialist',
            avatarUrl: PIXABAY_MEDIA.avatars['usr-priya'],
          },
        ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
      } else {
        await register({ name, email, password, title });
      }
      navigate('/chat', { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to authenticate with these credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickSignIn = async (userId: string) => {
    setError(null);
    setQuickLoadingId(userId);
    try {
      await switchAccount(userId);
      navigate('/chat', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch into workspace account.');
    } finally {
      setQuickLoadingId(null);
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'register') {
      setEmail('');
      setPassword('');
    } else {
      setEmail('elena.vance@kestrel.internal');
      setPassword('Kestrel@2026');
    }
  };

  return (
    <div className="grid min-h-screen w-full overflow-x-hidden bg-white lg:grid-cols-[1.15fr_1fr] dark:bg-[#0A0F22]">
      {/* Left Full-Bleed Split Photography Panel (Pixabay) */}
      <section className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0b1026] via-[#171847] to-[#081d2e] px-8 py-8 text-white sm:px-12 sm:py-10 lg:min-h-screen lg:px-14 lg:py-12">
        {!artFailed && (
          <img
            src={PIXABAY_MEDIA.loginSplit}
            alt="Connected digital workspace with laptop, notes, and illuminated network pathways"
            referrerPolicy="no-referrer"
            onError={() => setArtFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-90"
          />
        )}
        {/* Measured scrim for crisp WCAG AA legibility across the photo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060a18]/92 via-[#0b122b]/68 to-[#060a18]/74"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent"
        />
        {/* Ambient drifting aurora tint */}
        <div
          aria-hidden="true"
          className="animate-aurora-a pointer-events-none absolute -top-24 -left-16 h-80 w-80 rounded-full bg-indigo-500/22 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-aurora-b pointer-events-none absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-cyan-400/18 blur-3xl"
        />

        {/* Top Brand Lockup */}
        <div className="relative z-10 flex items-center gap-3">
          <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <defs>
              <linearGradient
                id="login-crest-grad"
                x1="2"
                y1="2"
                x2="30"
                y2="30"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="55%" stopColor="#7C3AED" />
                <stop offset="100%" stopColor="#06B6D4" />
              </linearGradient>
            </defs>
            <rect x="2" y="2" width="28" height="28" rx="9" fill="url(#login-crest-grad)" />
            <path
              d="M10.5 10.5L16.5 16L10.5 21.5M17.5 21.5H22"
              stroke="white"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="font-display text-lg font-bold tracking-tight text-white">Kestrel</span>
        </div>

        {/* Center Editorial Headline & Highlights */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 my-10 max-w-lg lg:my-auto"
        >
          <p className="text-xs font-semibold tracking-wide text-cyan-300">
            Enterprise Knowledge Studio
          </p>
          <h1 className="mt-3 font-display text-3xl font-bold leading-[1.12] tracking-tight text-white text-balance sm:text-4xl lg:text-[2.75rem]">
            {mode === 'login' ? (
              <>
                Welcome back to your{' '}
                <span className="bg-gradient-to-r from-indigo-200 via-violet-200 to-cyan-300 bg-clip-text text-transparent">
                  connected workspace
                </span>
              </>
            ) : (
              <>
                Join the{' '}
                <span className="bg-gradient-to-r from-indigo-200 via-violet-200 to-cyan-300 bg-clip-text text-transparent">
                  Kestrel workspace
                </span>
              </>
            )}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-200/92 sm:text-[15px]">
            {mode === 'login'
              ? 'Synthesize internal wikis, architecture docs, and repositories into fast, citation-verified answers.'
              : 'Create your workspace account to search verified team knowledge with instant citations, playbooks, and exportable briefs.'}
          </p>

          <ul className="mt-8 space-y-3 border-t border-white/15 pt-6 text-xs text-slate-100/92 sm:text-sm">
            <li className="flex items-center gap-3">
              <FileSearch className="h-4 w-4 shrink-0 text-cyan-300" />
              <span>Source-grounded replies with instant citation inspection</span>
            </li>
            <li className="flex items-center gap-3">
              <Network className="h-4 w-4 shrink-0 text-cyan-300" />
              <span>Interactive knowledge graph, playbooks &amp; exportable briefs</span>
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-300" />
              <span>Role-based access, audit trails, and live telemetry</span>
            </li>
          </ul>
        </motion.div>

        {/* Bottom Workspace Metadata & Pixabay Credit */}
        <div className="relative z-10 flex items-center justify-between gap-4 text-xs text-slate-300/85">
          <span>kestrel.internal</span>
          <span className="flex items-center gap-2">
            <span>Enterprise Edition</span>
            <span aria-hidden="true">·</span>
            <a
              href="https://pixabay.com/"
              target="_blank"
              rel="noreferrer"
              className="text-slate-300/80 transition-colors hover:text-cyan-300"
            >
              Photo via Pixabay
            </a>
          </span>
        </div>
      </section>

      {/* Right Full-Height Auth Form Panel */}
      <section className="relative flex min-h-full flex-col justify-between bg-white px-6 py-8 sm:px-12 sm:py-10 lg:px-16 lg:py-12 dark:bg-[#0D1326]">
        {/* Top Row: Theme Toggle */}
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/70 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        {/* Centered Form Container */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.34, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto my-8 w-full max-w-[400px]"
        >
          <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            {mode === 'login' ? 'Sign in' : 'Create account'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {mode === 'login'
              ? 'Use your workspace credentials or pick a team profile below.'
              : 'Set up your account to start exploring verified team sources.'}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            {mode === 'register' && (
              <>
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400 dark:focus:bg-white/[0.06]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="auth-title"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-400"
                  >
                    Job Title (Optional)
                  </label>
                  <input
                    id="auth-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Product Engineer"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400 dark:focus:bg-white/[0.06]"
                  />
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@kestrel.internal"
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400 dark:focus:bg-white/[0.06]"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Password
              </label>
              <div className="relative mt-1.5 flex items-center">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-white/12 dark:bg-white/[0.04] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-cyan-400 dark:focus:bg-white/[0.06]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-sheen mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-5 py-3 text-sm font-semibold text-white shadow-[0_12px_26px_-8px_rgba(79,70,229,0.52),inset_0_1px_0_rgba(255,255,255,0.28)] transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{mode === 'login' ? 'Signing in…' : 'Creating account…'}</span>
                </>
              ) : (
                <>
                  <span>{mode === 'login' ? 'Continue to Workspace' : 'Create Account'}</span>
                  <ChevronRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick Workspace Access Buttons with Pixabay Avatars */}
          <div className="mt-7">
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" aria-hidden="true" />
              <span>Quick Workspace Access</span>
              <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" aria-hidden="true" />
            </div>

            <div className="mt-4 space-y-2.5">
              {quickAccounts.map((acc) => {
                const avatarSrc = acc.avatarUrl || PIXABAY_MEDIA.avatars[acc.id] || '';
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={quickLoadingId !== null}
                    onClick={() => handleQuickSignIn(acc.id)}
                    className="group flex w-full items-center gap-3 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-all hover:border-indigo-400/70 hover:bg-indigo-50/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-60 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-100 dark:hover:border-cyan-400/45 dark:hover:bg-white/[0.08]"
                  >
                    {quickLoadingId === acc.id ? (
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/12 text-indigo-600 dark:bg-indigo-500/20 dark:text-cyan-300">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      </span>
                    ) : (
                      <UserAvatar name={acc.name} avatarUrl={avatarSrc} size="md" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate whitespace-nowrap text-xs font-semibold text-slate-900 dark:text-white">
                        {acc.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {acc.title}
                      </p>
                    </div>
                    <span className="shrink-0 capitalize text-slate-500 transition-colors group-hover:text-indigo-600 dark:text-slate-400 dark:group-hover:text-cyan-300">
                      {acc.role} →
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Account Mode Switch & Demo Credential Note */}
          <div className="mt-7 flex flex-col gap-1.5 border-t border-slate-100 pt-5 text-center text-xs text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
            <div>
              {mode === 'login' ? (
                <>
                  Need an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                  >
                    Create workspace account
                  </button>
                </>
              ) : (
                <>
                  Already registered?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="font-semibold text-indigo-600 hover:underline dark:text-cyan-400"
                  >
                    Sign in instead
                  </button>
                </>
              )}
            </div>
            <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              Demo credentials password: Kestrel@2026
            </p>
          </div>
        </motion.div>

        {/* Footer anchored cleanly inside right split panel */}
        <Footer variant="compact" />
      </section>
    </div>
  );
}
