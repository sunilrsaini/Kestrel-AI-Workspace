import React, { useState } from 'react';
import {
  BarChart3,
  Bell,
  Database,
  MessageSquareHeart,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import type { Permission } from '../../shared/types';
import { AppShell } from '../layout/AppShell';

interface NavItem {
  label: string;
  to: string;
  permission: Permission;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/admin/dashboard', permission: 'admin:dashboard', icon: BarChart3 },
  { label: 'Users', to: '/admin/users', permission: 'admin:users', icon: Users },
  {
    label: 'Data Sources',
    to: '/admin/data-sources',
    permission: 'admin:sources',
    icon: Database,
  },
  { label: 'Prompts', to: '/admin/prompts', permission: 'admin:prompts', icon: Sparkles },
  {
    label: 'Notifications',
    to: '/admin/notifications',
    permission: 'admin:notifications',
    icon: Bell,
  },
  {
    label: 'Feedback',
    to: '/admin/feedback',
    permission: 'admin:feedback',
    icon: MessageSquareHeart,
  },
];

export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { hasPermission } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleItems = ADMIN_NAV_ITEMS.filter((item) => hasPermission(item.permission));

  const navList = (
    <div className="flex h-full flex-col justify-between p-3.5">
      <nav aria-label="Administration" className="space-y-1">
        <div className="px-3 py-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Administration
        </div>
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-cyan-500 ${
                active
                  ? 'btn-sheen bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 text-white shadow-[0_8px_20px_-6px_rgba(79,70,229,0.45),inset_0_1px_0_rgba(255,255,255,0.28)]'
                  : 'text-slate-700 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/[0.07] dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mt-6 rounded-2xl border border-white/75 bg-white/60 p-3.5 text-xs backdrop-blur-xl dark:border-white/[0.1] dark:bg-white/[0.04]">
        <p className="font-display font-semibold text-slate-900 dark:text-white">
          Kestrel Chat Studio
        </p>
        <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-400">
          Test live playbooks, knowledge graph, and source citations.
        </p>
        <Link
          to="/chat"
          onClick={() => setMobileOpen(false)}
          className="mt-2.5 inline-flex items-center gap-1 font-semibold text-indigo-600 transition-colors hover:text-cyan-600 hover:underline dark:text-cyan-400"
        >
          Open workspace →
        </Link>
      </div>
    </div>
  );

  return (
    <AppShell showMobileNavTrigger onOpenMobileNav={() => setMobileOpen(true)}>
      {/* Desktop Admin Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-white/60 bg-white/52 backdrop-blur-2xl lg:block dark:border-white/[0.09] dark:bg-[#0C1021]/58">
        {navList}
      </aside>

      {/* Mobile / Tablet Admin Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Administration navigation"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full w-64 border-r border-white/65 bg-white/75 shadow-2xl backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#0B1022]/82">
            <div className="flex items-center justify-between border-b border-white/60 px-4 py-3 dark:border-white/[0.09]">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Admin Menu
              </span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close admin menu"
                className="rounded-lg p-1 text-slate-500 hover:bg-white/60 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {navList}
          </div>
        </div>
      )}

      <main className="relative min-h-0 min-w-0 flex-1 overflow-y-auto bg-transparent">
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 pb-10 sm:px-8">{children}</div>
      </main>
    </AppShell>
  );
}
