import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiClient,
  apiFetch,
  clearAuthTokens,
  setActiveUserId,
  setAuthTokens,
} from '../services/api';
import type { Permission, User, UserQuotaUsage, UserRole } from '../shared/types';

export interface AccountSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  avatarUrl: string;
}

interface AuthResponse {
  user: User;
  quotaUsage?: UserQuotaUsage;
  availableAccounts: AccountSummary[];
  accessToken?: string;
  access_token?: string;
  refreshToken?: string;
  refresh_token?: string;
}

interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  title?: string;
}

interface UpdateProfilePayload {
  name?: string;
  title?: string;
  currentPassword?: string;
  newPassword?: string;
}

interface AuthContextValue {
  user: User | null;
  quotaUsage: UserQuotaUsage | null;
  availableAccounts: AccountSummary[];
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  hasPermission: (permission: Permission) => boolean;
  hasAnyAdminPermission: boolean;
  setQuotaUsage: (usage: UserQuotaUsage | null) => void;
  signIn: (email: string, password: string) => Promise<User>;
  register: (payload: RegisterPayload) => Promise<User>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<User>;
  switchAccount: (userId: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const ADMIN_PERMISSIONS: Permission[] = [
  'admin:dashboard',
  'admin:users',
  'admin:sources',
  'admin:prompts',
  'admin:notifications',
  'admin:feedback',
];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [quotaUsage, setQuotaUsage] = useState<UserQuotaUsage | null>(null);
  const [availableAccounts, setAvailableAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = window.localStorage.getItem('kestrel_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('kestrel_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{
        user: User;
        quotaUsage?: UserQuotaUsage;
        availableAccounts: AccountSummary[];
      }>('/api/auth/me');
      setUser(data.user);
      setQuotaUsage(data.quotaUsage ?? null);
      setAvailableAccounts(data.availableAccounts);
      setActiveUserId(data.user.id);
    } catch {
      setUser(null);
      setQuotaUsage(null);
      try {
        const accountsData = await apiFetch<{ availableAccounts: AccountSummary[] }>(
          '/api/auth/accounts'
        );
        setAvailableAccounts(accountsData.availableAccounts);
      } catch {
        setAvailableAccounts([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  useEffect(() => {
    apiClient.setUnauthorizedHandler((_err, ctx) => {
      if (ctx.url.includes('/api/auth/')) return;
      clearAuthTokens();
      setUser(null);
      setQuotaUsage(null);
    });
    return () => {
      apiClient.setUnauthorizedHandler(null);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<User> => {
    const data = await apiFetch<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    const nextAccessToken = data.accessToken ?? data.access_token;
    const nextRefreshToken = data.refreshToken ?? data.refresh_token;
    if (nextAccessToken) {
      setAuthTokens({ accessToken: nextAccessToken, refreshToken: nextRefreshToken });
    }
    setActiveUserId(data.user.id);
    setUser(data.user);
    setQuotaUsage(data.quotaUsage ?? null);
    setAvailableAccounts(data.availableAccounts);
    return data.user;
  }, []);

  const register = useCallback(async (payload: RegisterPayload): Promise<User> => {
    const data = await apiFetch<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const nextAccessToken = data.accessToken ?? data.access_token;
    const nextRefreshToken = data.refreshToken ?? data.refresh_token;
    if (nextAccessToken) {
      setAuthTokens({ accessToken: nextAccessToken, refreshToken: nextRefreshToken });
    }
    setActiveUserId(data.user.id);
    setUser(data.user);
    setQuotaUsage(data.quotaUsage ?? null);
    setAvailableAccounts(data.availableAccounts);
    return data.user;
  }, []);

  const updateProfile = useCallback(async (payload: UpdateProfilePayload): Promise<User> => {
    const data = await apiFetch<{
      user: User;
      quotaUsage?: UserQuotaUsage;
      availableAccounts: AccountSummary[];
    }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    setUser(data.user);
    if (data.quotaUsage) setQuotaUsage(data.quotaUsage);
    setAvailableAccounts(data.availableAccounts);
    return data.user;
  }, []);

  const switchAccount = useCallback(
    async (userId: string) => {
      setActiveUserId(userId);
      const data = await apiFetch<{
        user: User;
        quotaUsage?: UserQuotaUsage;
        availableAccounts: AccountSummary[];
      }>('/api/auth/switch-user', {
        method: 'POST',
        body: JSON.stringify({ userId }),
      });
      setUser(data.user);
      setQuotaUsage(data.quotaUsage ?? null);
      setAvailableAccounts(data.availableAccounts);
    },
    []
  );

  const signOut = useCallback(async () => {
    clearAuthTokens();
    setActiveUserId('signed-out');
    await apiFetch('/api/auth/sign-out', { method: 'POST' });
    setUser(null);
    setQuotaUsage(null);
    try {
      const accountsData = await apiFetch<{ availableAccounts: AccountSummary[] }>(
        '/api/auth/accounts'
      );
      setAvailableAccounts(accountsData.availableAccounts);
    } catch {
      // Keep existing available accounts list
    }
  }, []);

  const hasPermission = useCallback(
    (permission: Permission) => {
      if (!user) return false;
      return user.permissions.includes(permission);
    },
    [user]
  );

  const hasAnyAdminPermission = Boolean(
    user && ADMIN_PERMISSIONS.some((perm) => user.permissions.includes(perm))
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        quotaUsage,
        availableAccounts,
        loading,
        theme,
        toggleTheme,
        hasPermission,
        hasAnyAdminPermission,
        setQuotaUsage,
        signIn,
        register,
        updateProfile,
        switchAccount,
        signOut,
        refreshAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
