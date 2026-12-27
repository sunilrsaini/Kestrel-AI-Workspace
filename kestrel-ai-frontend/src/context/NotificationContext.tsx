import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import {
  wsClient,
  type AdminAlertPayload,
  type AgentStatusUpdatePayload,
  type TelemetryTickPayload,
} from '../services/websocket';
import { useAuth } from './AuthContext';
import type { ClientNotification } from '../shared/types';

export type { AdminAlertPayload, AgentStatusUpdatePayload, TelemetryTickPayload };

export interface ToastItem extends ClientNotification {
  receivedAt: number;
}

interface NotificationContextValue {
  notifications: ClientNotification[];
  adminAlerts: AdminAlertPayload[];
  latestAgentStatus: AgentStatusUpdatePayload | null;
  toasts: ToastItem[];
  unreadCount: number;
  connectionState: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  liveAnnouncement: string;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  dismissToast: (id: string) => void;
  refreshNotifications: () => Promise<void>;
  subscribeTelemetry: (listener: (tick: TelemetryTickPayload) => void) => () => void;
  subscribeAdminAlerts: (listener: (alert: AdminAlertPayload) => void) => () => void;
  subscribeAgentStatus: (listener: (update: AgentStatusUpdatePayload) => void) => () => void;
  sendPingBurst: (count?: number) => boolean;
}

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<ClientNotification[]>([]);
  const [adminAlerts, setAdminAlerts] = useState<AdminAlertPayload[]>([]);
  const [latestAgentStatus, setLatestAgentStatus] = useState<AgentStatusUpdatePayload | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [connectionState, setConnectionState] = useState<
    'connecting' | 'connected' | 'reconnecting' | 'disconnected'
  >('disconnected');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const telemetryListenersRef = useRef<Set<(tick: TelemetryTickPayload) => void>>(new Set());
  const adminAlertListenersRef = useRef<Set<(alert: AdminAlertPayload) => void>>(new Set());
  const agentStatusListenersRef = useRef<Set<(update: AgentStatusUpdatePayload) => void>>(new Set());
  const hasConnectedOnceRef = useRef(false);

  const subscribeTelemetry = useCallback(
    (listener: (tick: TelemetryTickPayload) => void) => {
      telemetryListenersRef.current.add(listener);
      return () => {
        telemetryListenersRef.current.delete(listener);
      };
    },
    []
  );

  const subscribeAdminAlerts = useCallback(
    (listener: (alert: AdminAlertPayload) => void) => {
      adminAlertListenersRef.current.add(listener);
      return () => {
        adminAlertListenersRef.current.delete(listener);
      };
    },
    []
  );

  const subscribeAgentStatus = useCallback(
    (listener: (update: AgentStatusUpdatePayload) => void) => {
      agentStatusListenersRef.current.add(listener);
      return () => {
        agentStatusListenersRef.current.delete(listener);
      };
    },
    []
  );

  const sendPingBurst = useCallback((count = 5) => {
    return wsClient.sendPingBurst(count);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      return;
    }
    try {
      const data = await apiFetch<{ notifications: ClientNotification[] }>('/api/notifications');
      setNotifications(data.notifications);
      for (const n of data.notifications) {
        wsClient.markNotificationSeen(n.id);
      }
    } catch {
      // Handled gracefully
    }
  }, [user]);

  useEffect(() => {
    wsClient.clearSeenNotifications();
    setToasts([]);
    setAdminAlerts([]);
    setLatestAgentStatus(null);
    hasConnectedOnceRef.current = false;
    refreshNotifications();
  }, [user?.id, refreshNotifications]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Auto-dismiss transient popups without interrupting focus
  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setToasts((prev) => prev.filter((t) => now - t.receivedAt < 7500));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [toasts.length]);

  useEffect(() => {
    if (!user) {
      wsClient.disconnect('Signed out');
      setConnectionState('disconnected');
      return;
    }

    const offState = wsClient.onConnectionState(({ state }) => {
      const normalizedState = state === 'failed' ? 'disconnected' : state;
      setConnectionState(normalizedState);

      if (state === 'connected') {
        if (hasConnectedOnceRef.current) {
          // Resync REST state after reconnect to close any missed-event gap
          refreshNotifications();
        }
        hasConnectedOnceRef.current = true;
      }
    });

    const offTelemetry = wsClient.onTelemetryTick((tick) => {
      telemetryListenersRef.current.forEach((listener) => listener(tick));
    });

    const offNotification = wsClient.onNotification((incoming) => {
      setNotifications((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });

      setToasts((prev) => {
        const next = [{ ...incoming, receivedAt: Date.now() }, ...prev];
        return next.slice(0, 3);
      });

      setLiveAnnouncement(`${incoming.title}. ${incoming.message}`);
    });

    const offAdminAlert = wsClient.onAdminAlert((alert) => {
      setAdminAlerts((prev) => {
        if (prev.some((a) => a.id === alert.id)) return prev;
        return [alert, ...prev].slice(0, 50);
      });
      adminAlertListenersRef.current.forEach((listener) => listener(alert));
    });

    const offAgentStatus = wsClient.onAgentStatus((update) => {
      setLatestAgentStatus(update);
      agentStatusListenersRef.current.forEach((listener) => listener(update));
    });

    wsClient.connect({ userId: user.id });

    return () => {
      offState();
      offTelemetry();
      offNotification();
      offAdminAlert();
      offAgentStatus();
      wsClient.disconnect('Provider unmounted');
    };
  }, [user, refreshNotifications]);

  const markAsRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    } catch {
      // Keep UI optimistic
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    try {
      await apiFetch('/api/notifications/read-all', { method: 'POST' });
    } catch {
      // Keep UI optimistic
    }
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        adminAlerts,
        latestAgentStatus,
        toasts,
        unreadCount,
        connectionState,
        liveAnnouncement,
        markAsRead,
        markAllAsRead,
        dismissToast,
        refreshNotifications,
        subscribeTelemetry,
        subscribeAdminAlerts,
        subscribeAgentStatus,
        sendPingBurst,
      }}
    >
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationProvider');
  return ctx;
}
