import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { apiFetch } from '../../services/api';
import type { AuditLogEntry, RoleQuota, User, UserRole, UserStatus } from '../../shared/types';
import {
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  StatusIndicator,
  UserAvatar,
  formatRelativeTime,
} from '../common/UIStates';
import { AdminLayout } from './AdminLayout';

export function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [addOpen, setAddOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');
  const [newPassword, setNewPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editRole, setEditRole] = useState<UserRole>('member');
  const [editTitle, setEditTitle] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editNotice, setEditNotice] = useState<string | null>(null);
  const [confirmStatusChange, setConfirmStatusChange] = useState<{
    user: User;
    nextStatus: UserStatus;
  } | null>(null);

  const [roleQuotas, setRoleQuotas] = useState<Record<UserRole, RoleQuota> | null>(null);
  const [savingQuotas, setSavingQuotas] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, quotaRes] = await Promise.all([
        apiFetch<{ users: User[]; auditLogs: AuditLogEntry[] }>('/api/admin/users'),
        apiFetch<{ roleQuotas: Record<UserRole, RoleQuota> }>('/api/admin/quotas'),
      ]);
      setUsers(res.users);
      setAuditLogs(res.auditLogs);
      setRoleQuotas(quotaRes.roleQuotas);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSaveQuotas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleQuotas) return;
    setSavingQuotas(true);
    setQuotaNotice(null);
    try {
      const res = await apiFetch<{
        roleQuotas: Record<UserRole, RoleQuota>;
        auditLogs: AuditLogEntry[];
      }>('/api/admin/quotas', {
        method: 'PATCH',
        body: JSON.stringify({ roleQuotas }),
      });
      setRoleQuotas(res.roleQuotas);
      setAuditLogs(res.auditLogs);
      setQuotaNotice('Daily quotas updated.');
    } finally {
      setSavingQuotas(false);
    }
  };

  const handleExportAuditCsv = () => {
    const header = 'Timestamp,Actor,Action,Target,Details';
    const rows = auditLogs.map((entry) =>
      [
        entry.createdAt,
        entry.actorName,
        entry.action,
        entry.targetUserName,
        entry.details,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kestrel-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = users.filter((u) => {
    const matchesSearch =
      !search.trim() ||
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase());
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const matchesStatus = statusFilter === 'all' || u.status === statusFilter;
    return matchesSearch && matchesRole && matchesStatus;
  });

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!newName.trim() || !newEmail.trim()) {
      setFormError('Full name and email address are required.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          title: newTitle,
          role: newRole,
          password: newPassword.trim() || undefined,
        }),
      });
      setAddOpen(false);
      setNewName('');
      setNewEmail('');
      setNewTitle('');
      setNewRole('member');
      setNewPassword('');
      await loadUsers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setEditError(null);
    setEditNotice(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ user: User; auditLogs: AuditLogEntry[] }>(
        `/api/admin/users/${selectedUser.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            role: editRole,
            title: editTitle,
            newPassword: editPassword.trim() || undefined,
          }),
        }
      );
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setSelectedUser(res.user);
      setAuditLogs(res.auditLogs);
      setEditPassword('');
      setEditNotice('Account settings saved.');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setSaving(false);
    }
  };

  const executeStatusToggle = async () => {
    if (!confirmStatusChange) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ user: User; auditLogs: AuditLogEntry[] }>(
        `/api/admin/users/${confirmStatusChange.user.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: confirmStatusChange.nextStatus }),
        }
      );
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      if (selectedUser?.id === res.user.id) setSelectedUser(res.user);
      setAuditLogs(res.auditLogs);
      setConfirmStatusChange(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout>
      <PageHeader
        title="Users & Permissions"
        description="Manage team accounts, role assignments, and auditable access controls."
        actions={
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/20 transition-all hover:from-indigo-500 hover:via-violet-500 hover:to-cyan-500"
          >
            <Plus className="h-4 w-4" />
            Add user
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
            placeholder="Search by name or email…"
            aria-label="Search users"
            className="w-full rounded-xl border border-white/75 bg-white/60 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:bg-white/85 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-100 dark:focus:border-cyan-400/60"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label="Filter by role"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All roles</option>
          <option value="admin">Admin</option>
          <option value="analyst">Analyst</option>
          <option value="member">Member</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rounded-xl border border-white/75 bg-white/60 px-3 py-2 text-sm text-slate-700 backdrop-blur-xl transition-colors focus:border-indigo-500/70 focus:outline-none dark:border-white/[0.1] dark:bg-[#10162B]/65 dark:text-slate-200 dark:focus:border-cyan-400/60"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="invited">Invited</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadUsers} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No users match your filters"
          description="Adjust the role, status, or search query to inspect accounts."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/75 bg-white/62 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/60 bg-white/40 text-slate-500 dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">User</th>
                  <th className="px-5 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Last activity</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/45 dark:divide-white/[0.06]">
                {filtered.map((u) => (
                  <tr key={u.id} className="transition-colors hover:bg-white/45 dark:hover:bg-white/[0.04]">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={u.name} avatarUrl={u.avatarUrl} size="sm" />
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {u.name}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 capitalize font-medium text-slate-700 dark:text-slate-300">
                      {u.role}
                    </td>
                    <td className="px-5 py-3">
                      <StatusIndicator
                        variant={
                          u.status === 'active'
                            ? 'success'
                            : u.status === 'invited'
                              ? 'info'
                              : 'neutral'
                        }
                        label={
                          u.status === 'active'
                            ? 'Active'
                            : u.status === 'invited'
                              ? 'Invited'
                              : 'Inactive'
                        }
                      />
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatRelativeTime(u.lastActiveAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUser(u);
                            setEditRole(u.role);
                            setEditTitle(u.title);
                            setEditPassword('');
                            setEditError(null);
                            setEditNotice(null);
                          }}
                          className="rounded-lg px-2.5 py-1 font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-500/15"
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmStatusChange({
                              user: u,
                              nextStatus: u.status === 'active' ? 'inactive' : 'active',
                            })
                          }
                          className="rounded-lg px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]"
                        >
                          {u.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {roleQuotas && (
        <section className="rounded-2xl border border-white/75 bg-white/62 p-5 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <form onSubmit={handleSaveQuotas} className="space-y-4">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Role daily usage quotas
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enforced server-side on every AI chat stream request.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {quotaNotice && (
                  <span className="text-xs font-medium text-teal-600 dark:text-cyan-400">
                    {quotaNotice}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={savingQuotas}
                  className="rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {savingQuotas ? 'Saving…' : 'Save quotas'}
                </button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {(['member', 'analyst', 'admin'] as UserRole[]).map((role) => (
                <div
                  key={role}
                  className="rounded-xl border border-white/70 bg-white/55 p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.03]"
                >
                  <div className="font-semibold capitalize text-slate-900 dark:text-slate-100">
                    {role}
                  </div>
                  <div className="mt-2.5 space-y-2">
                    <div>
                      <label
                        htmlFor={`quota-tokens-${role}`}
                        className="block text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        Daily token limit
                      </label>
                      <input
                        id={`quota-tokens-${role}`}
                        type="number"
                        min={1000}
                        step={1000}
                        value={roleQuotas[role].dailyTokenLimit}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 1000;
                          setRoleQuotas((prev) =>
                            prev ? { ...prev, [role]: { ...prev[role], dailyTokenLimit: val } } : prev
                          );
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`quota-req-${role}`}
                        className="block text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        Daily request limit
                      </label>
                      <input
                        id={`quota-req-${role}`}
                        type="number"
                        min={5}
                        step={5}
                        value={roleQuotas[role].dailyRequestLimit}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 5;
                          setRoleQuotas((prev) =>
                            prev ? { ...prev, [role]: { ...prev[role], dailyRequestLimit: val } } : prev
                          );
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-[#101526] dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </form>
        </section>
      )}

      {auditLogs.length > 0 && (
        <section className="rounded-2xl border border-white/75 bg-white/62 p-5 shadow-[0_8px_28px_-12px_rgba(79,70,229,0.14),inset_0_1px_0_rgba(255,255,255,0.85)] backdrop-blur-2xl dark:border-white/[0.1] dark:bg-[#10162B]/60 dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.5)]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent access &amp; role audit log
            </h2>
            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/75 bg-white/70 px-3 py-1.5 text-xs font-medium text-slate-700 backdrop-blur-md transition-colors hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.1]"
            >
              <Download className="h-3.5 w-3.5" />
              Export audit CSV
            </button>
          </div>
          <ul className="mt-3 divide-y divide-white/45 text-xs dark:divide-white/[0.06]">
            {auditLogs.slice(0, 6).map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col justify-between gap-1 py-2.5 sm:flex-row sm:items-center"
              >
                <div className="text-slate-700 dark:text-slate-300">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {entry.actorName}
                  </span>{' '}
                  updated{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {entry.targetUserName}
                  </span>{' '}
                  · {entry.details}
                </div>
                <span className="shrink-0 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {formatRelativeTime(entry.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Add User Drawer */}
      <Drawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add workspace user"
        subtitle="Provision a new account and assign its permission role."
      >
        <form onSubmit={handleAddUser} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300">
              {formError}
            </div>
          )}
          <div>
            <label
              htmlFor="new-user-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Full name
            </label>
            <input
              id="new-user-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div>
            <label
              htmlFor="new-user-email"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Work email
            </label>
            <input
              id="new-user-email"
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div>
            <label
              htmlFor="new-user-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Job title
            </label>
            <input
              id="new-user-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Security Engineer"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div>
            <label
              htmlFor="new-user-role"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Role
            </label>
            <select
              id="new-user-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            >
              <option value="member">Member (Chat & sources)</option>
              <option value="analyst">Analyst (Chat, analytics, prompts, feedback)</option>
              <option value="admin">Admin (Full administration)</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="new-user-password"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Initial password (optional)
            </label>
            <input
              id="new-user-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Defaults to Kestrel@2026"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? 'Provisioning…' : 'Create user'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* User Detail & Permissions Drawer */}
      <Drawer
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUser(null)}
        title={selectedUser?.name || 'User details'}
        subtitle={selectedUser?.email}
      >
        {selectedUser && (
          <div className="space-y-6">
            <form onSubmit={handleUpdateUser} className="space-y-4">
              {editError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300">
                  {editError}
                </div>
              )}
              {editNotice && (
                <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs text-teal-700 dark:border-teal-500/30 dark:bg-teal-950/40 dark:text-teal-300">
                  {editNotice}
                </div>
              )}
              <div>
                <label
                  htmlFor="edit-user-title"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Title
                </label>
                <input
                  id="edit-user-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-user-role"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Assigned role
                </label>
                <select
                  id="edit-user-role"
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
                >
                  <option value="member">Member</option>
                  <option value="analyst">Analyst</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="edit-user-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Reset password (optional)
                </label>
                <input
                  id="edit-user-password"
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep current password"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04]"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </form>

            <div className="border-t border-slate-200/80 pt-4 dark:border-white/[0.08]">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Granted server permissions
              </h3>
              <ul className="mt-2.5 grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-600 dark:text-slate-400">
                {selectedUser.permissions.map((perm) => (
                  <li key={perm}>{perm}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirmStatusChange)}
        title={
          confirmStatusChange?.nextStatus === 'inactive'
            ? 'Deactivate user account'
            : 'Activate user account'
        }
        description={`Are you sure you want to set ${
          confirmStatusChange?.user.name || ''
        } to ${confirmStatusChange?.nextStatus || ''}? This change is recorded in the audit log.`}
        confirmLabel={
          confirmStatusChange?.nextStatus === 'inactive' ? 'Deactivate' : 'Activate'
        }
        destructive={confirmStatusChange?.nextStatus === 'inactive'}
        busy={saving}
        onCancel={() => setConfirmStatusChange(null)}
        onConfirm={executeStatusToggle}
      />
    </AdminLayout>
  );
}
