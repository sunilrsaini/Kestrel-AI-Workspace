import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  HelpCircle,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { LoginPage } from '../auth/LoginPage';
import { CommandPaletteModal } from '../common/CommandPaletteModal';
import { UserAvatar } from '../common/UIStates';
import { Footer } from './Footer';
import { NotificationCenter } from './NotificationCenter';
import { NotificationToastStack } from './NotificationToastStack';

function KestrelCrest({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_4px_10px_rgba(79,70,229,0.35)] transition-transform duration-200 group-hover:scale-105"
    >
      <defs>
        <linearGradient id="kestrel-crest-grad" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4338CA" />
          <stop offset="52%" stopColor="#7C3AED" />
          <stop offset="100%" stopColor="#06B6D4" />
        </linearGradient>
        <linearGradient id="kestrel-crest-rim" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(255,255,255,0.65)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.08)" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="28" height="28" rx="9" fill="url(#kestrel-crest-grad)" />
      <rect x="2.5" y="2.5" width="27" height="27" rx="8.5" stroke="url(#kestrel-crest-rim)" strokeWidth="1" />
      <path d="M16 4L28 16L16 28L4 16L16 4Z" fill="white" fillOpacity="0.08" />
      <path
        d="M10.5 10.5L16.5 16L10.5 21.5M17.5 21.5H22"
        stroke="white"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({
  children,
  onOpenMobileNav,
  showMobileNavTrigger = false,
}: {
  children: React.ReactNode;
  onOpenMobileNav?: () => void;
  showMobileNavTrigger?: boolean;
}) {
  const {
    user,
    quotaUsage,
    availableAccounts,
    loading,
    theme,
    toggleTheme,
    hasAnyAdminPermission,
    updateProfile,
    switchAccount,
    signOut,
  } = useAuth();
  const { unreadCount } = useNotifications();
  const location = useLocation();
  const navigate = useNavigate();

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [profileName, setProfileName] = useState('');
  const [profileTitle, setProfileTitle] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const profileRef = useRef<HTMLDivElement>(null);

  const openProfileModal = () => {
    if (!user) return;
    setProfileName(user.name);
    setProfileTitle(user.title);
    setCurrentPassword('');
    setNewPassword('');
    setProfileError(null);
    setProfileNotice(null);
    setProfileOpen(false);
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileNotice(null);
    setSavingProfile(true);
    try {
      await updateProfile({
        name: profileName,
        title: profileTitle,
        currentPassword: currentPassword || undefined,
        newPassword: newPassword || undefined,
      });
      setCurrentPassword('');
      setNewPassword('');
      setProfileNotice('Profile settings updated.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleCmdK = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleCmdK);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleCmdK);
    };
  }, []);

  if (loading && !user) {
    return (
      <div className="bg-studio-aurora flex min-h-dvh items-center justify-center">
        <div className="flex items-center gap-3 rounded-2xl border border-white/75 bg-white/70 px-5 py-3 text-sm font-medium text-slate-700 shadow-lg backdrop-blur-xl dark:border-white/[0.12] dark:bg-[#10152B]/75 dark:text-slate-200">
          <KestrelCrest size={24} />
          <span>Loading workspace session…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const isChatRoute = location.pathname === '/' || location.pathname.startsWith('/chat');
  const isAdminRoute = location.pathname.startsWith('/admin');

  const handleSignOut = async () => {
    setProfileOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="bg-studio-aurora relative flex h-dvh flex-col overflow-hidden pt-14 text-slate-900 dark:text-slate-100">
      {/* Subtle deep ambient drifting gradient orbs behind glass surfaces */}
      <div
        aria-hidden="true"
        className="animate-aurora-a pointer-events-none absolute -top-28 left-[10%] h-[30rem] w-[30rem] rounded-full bg-indigo-500/20 blur-3xl dark:bg-indigo-600/24"
      />
      <div
        aria-hidden="true"
        className="animate-aurora-b pointer-events-none absolute top-[20%] right-[6%] h-[28rem] w-[28rem] rounded-full bg-cyan-400/18 blur-3xl dark:bg-cyan-500/18"
      />
      <div
        aria-hidden="true"
        className="animate-aurora-c pointer-events-none absolute -bottom-28 left-[40%] h-[26rem] w-[26rem] rounded-full bg-violet-500/16 blur-3xl dark:bg-violet-600/22"
      />

      <header className="header-prism-line fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between gap-4 border-b border-white/65 bg-white/64 px-4 shadow-[0_6px_28px_-10px_rgba(79,70,229,0.14)] backdrop-blur-2xl sm:px-6 dark:border-white/[0.09] dark:bg-[#090D1C]/74 dark:shadow-[0_6px_28px_-10px_rgba(0,0,0,0.55)]">
        {/* Left: Brand & Mobile Drawer Trigger */}
        <div className="flex items-center gap-3">
          {showMobileNavTrigger && onOpenMobileNav && (
            <button
              type="button"
              onClick={onOpenMobileNav}
              aria-label="Open navigation drawer"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-white/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 lg:hidden dark:text-slate-300 dark:hover:bg-white/[0.08]"
            >
              <Menu className="h-5 w-5" />
            </button>
          )}
          <Link
            to="/chat"
            className="group flex items-center gap-2.5 whitespace-nowrap shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <KestrelCrest size={28} />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Kestrel
            </span>
          </Link>

          {/* Primary Route Navigation */}
          <nav
            aria-label="Primary"
            className="ml-5 hidden items-center gap-6 text-sm font-medium sm:flex"
          >
            <Link
              to="/chat"
              className={`relative whitespace-nowrap shrink-0 py-4 transition-colors ${
                isChatRoute
                  ? 'text-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Chat
              {isChatRoute && (
                <motion.span
                  layoutId="primary-nav-indicator"
                  className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 dark:from-indigo-400 dark:via-violet-400 dark:to-cyan-400"
                />
              )}
            </Link>
            {hasAnyAdminPermission && (
              <Link
                to="/admin/dashboard"
                className={`relative whitespace-nowrap shrink-0 py-4 transition-colors ${
                  isAdminRoute
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                Administration
                {isAdminRoute && (
                  <motion.span
                    layoutId="primary-nav-indicator"
                    className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-indigo-600 via-violet-500 to-cyan-500 dark:from-indigo-400 dark:via-violet-400 dark:to-cyan-400"
                  />
                )}
              </Link>
            )}
          </nav>
        </div>

        {/* Right: Theme Switch, Notification Bell, Help, Profile Menu */}
        <div className="flex items-center gap-1.5 shrink-0">

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>

          <div className="relative">
            <button
              type="button"
              data-notification-bell="true"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={notifOpen}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <Bell className="h-[18px] w-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gradient-to-r from-indigo-600 to-cyan-500 px-1 font-mono text-[10px] font-semibold tabular-nums text-white shadow-xs">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <NotificationCenter open={notifOpen} onClose={() => setNotifOpen(false)} />
          </div>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Keyboard shortcuts and help"
            className="hidden h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition-colors hover:bg-white/75 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 sm:inline-flex dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <HelpCircle className="h-[18px] w-[18px]" />
          </button>

          <div className="relative ml-1" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              aria-expanded={profileOpen}
              aria-label={`Account menu for ${user.name}`}
              className="flex items-center gap-2 rounded-xl border border-white/70 bg-white/60 p-1 pr-2.5 backdrop-blur-md transition-all hover:border-indigo-300 hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-white/[0.1] dark:bg-white/[0.05] dark:hover:border-cyan-400/45 dark:hover:bg-white/[0.09]"
            >
              <UserAvatar name={user.name} avatarUrl={user.avatarUrl} size="sm" />
              <span className="hidden max-w-28 truncate text-xs font-medium text-slate-700 lg:inline dark:text-slate-200">
                {user.name}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-slate-200/90 bg-white p-2 shadow-2xl shadow-slate-900/15 ring-1 ring-slate-900/[0.04] dark:border-white/[0.14] dark:bg-[#0F152B] dark:shadow-black/75 dark:ring-white/[0.04]">
                <div className="border-b border-slate-200/70 px-2.5 py-2.5 dark:border-white/[0.08]">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {user.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {user.email} · <span className="capitalize">{user.role}</span>
                  </p>
                  {quotaUsage && (
                    <div className="mt-2.5 space-y-1">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        <span>Daily token quota</span>
                        <span>
                          {quotaUsage.tokensUsed.toLocaleString()} /{' '}
                          {quotaUsage.dailyTokenLimit.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-cyan-500 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (quotaUsage.tokensUsed / Math.max(1, quotaUsage.dailyTokenLimit)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
                        {quotaUsage.requestsUsed} of {quotaUsage.dailyRequestLimit} daily requests
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-b border-slate-100 py-1.5 sm:hidden dark:border-white/[0.07]">
                  <Link
                    to="/chat"
                    onClick={() => setProfileOpen(false)}
                    className="block rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                  >
                    Chat Workspace
                  </Link>
                  {hasAnyAdminPermission && (
                    <Link
                      to="/admin/dashboard"
                      onClick={() => setProfileOpen(false)}
                      className="block rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                    >
                      Administration
                    </Link>
                  )}
                </div>

                <div className="border-b border-slate-100 py-1.5 dark:border-white/[0.07]">
                  <button
                    type="button"
                    onClick={openProfileModal}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                  >
                    <span>Profile &amp; Password</span>
                    <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]"
                  >
                    <span>Appearance</span>
                    <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                      {theme === 'dark' ? (
                        <>
                          <Moon className="h-3.5 w-3.5" /> Dark
                        </>
                      ) : (
                        <>
                          <Sun className="h-3.5 w-3.5" /> Light
                        </>
                      )}
                    </span>
                  </button>
                </div>

                <div className="border-b border-slate-100 py-1.5 dark:border-white/[0.07]">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Switch Role Session
                  </div>
                  {availableAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        switchAccount(acc.id);
                        setProfileOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                        acc.id === user.id
                          ? 'bg-indigo-50/80 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="truncate">{acc.name}</span>
                      <span className="ml-2 inline-flex items-center gap-1 capitalize text-slate-500 dark:text-slate-400">
                        {acc.id === user.id && <UserCheck className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />}
                        {acc.role}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <NotificationToastStack />

      <div className="flex min-h-0 flex-1 overflow-hidden">{children}</div>

      <Footer variant="workspace" />

      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace guidance and keyboard shortcuts"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setHelpOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl dark:border-white/[0.08] dark:bg-[#101526]">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Workspace Shortcuts & Guide
              </h2>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close help dialog"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Send message</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">Enter</dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Insert new line</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">
                  Shift + Enter
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Prompt templates &amp; modes</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">Type /</dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Mention &amp; toggle data source</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">Type @</dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Global search</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">Cmd / Ctrl + K</dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-white/[0.06]">
                <dt className="text-slate-600 dark:text-slate-300">Close drawer or menu</dt>
                <dd className="font-mono text-xs text-slate-900 dark:text-slate-100">Esc</dd>
              </div>
            </dl>
            <p className="mt-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Use the Data Sources panel on the left to select indexed repositories, or click any
              inline [1] citation to inspect the exact source excerpt.
            </p>
          </div>
        </div>
      )}

      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Profile and password settings"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setProfileModalOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/75 bg-white/90 p-6 shadow-2xl backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#101526]/95">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Profile &amp; Password
              </h2>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                aria-label="Close profile dialog"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="mt-4 space-y-3.5 text-xs">
              {profileError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300">
                  {profileError}
                </div>
              )}
              {profileNotice && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-teal-700 dark:border-teal-500/30 dark:bg-teal-950/40 dark:text-teal-300">
                  {profileNotice}
                </div>
              )}
              <div>
                <label
                  htmlFor="profile-name"
                  className="block font-medium text-slate-700 dark:text-slate-300"
                >
                  Display name
                </label>
                <input
                  id="profile-name"
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-title"
                  className="block font-medium text-slate-700 dark:text-slate-300"
                >
                  Job title
                </label>
                <input
                  id="profile-title"
                  type="text"
                  value={profileTitle}
                  onChange={(e) => setProfileTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
                />
              </div>
              <div className="border-t border-slate-200/70 pt-3 dark:border-white/[0.08]">
                <p className="mb-2 font-semibold text-slate-700 dark:text-slate-300">
                  Change password (optional)
                </p>
                <div className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="profile-current-pw"
                      className="block font-medium text-slate-600 dark:text-slate-400"
                    >
                      Current password
                    </label>
                    <input
                      id="profile-current-pw"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="profile-new-pw"
                      className="block font-medium text-slate-600 dark:text-slate-400"
                    >
                      New password
                    </label>
                    <input
                      id="profile-new-pw"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/[0.05]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-xl bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {savingProfile ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <CommandPaletteModal open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}
