import { API_BASE_URL, getAccessToken, getActiveUserId } from './api';
import type {
  AgentExecutionStep,
  ClientNotification,
  NotificationAudience,
  NotificationSeverity,
  RealtimeTelemetryPoint,
} from '../shared/types';

export type WebSocketConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed';

export interface TelemetryTickPayload {
  point: RealtimeTelemetryPoint;
  activeSockets: number;
  cumulativeTokens: number;
  cumulativeWsMessages: number;
}

export interface AdminAlertPayload {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  audience: NotificationAudience;
  category?: string;
  source?: string;
  createdAt: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
}

export type AgentRunStatus =
  | 'idle'
  | 'queued'
  | 'routing'
  | 'running'
  | 'synthesizing'
  | 'completed'
  | 'error'
  | 'cancelled';

export interface AgentStatusUpdatePayload {
  runId: string;
  conversationId?: string;
  messageId?: string;
  status: AgentRunStatus;
  step?: AgentExecutionStep;
  steps?: AgentExecutionStep[];
  activeAgents?: number;
  message?: string;
  latencyMs?: number;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export interface ConnectionStateChangePayload {
  state: WebSocketConnectionState;
  attempt: number;
  reason?: string;
}

export interface ConnectionReadyPayload {
  userId?: string;
  sessionId?: string;
  timestamp: string;
}

export interface WsEnvelope<T = unknown> {
  type: string;
  event?: T;
  payload?: T;
  data?: T;
  timestamp?: string;
  [key: string]: unknown;
}

export interface WebSocketEventMap {
  'connection:state': ConnectionStateChangePayload;
  'connection:ready': ConnectionReadyPayload;
  'notification:new': ClientNotification;
  'admin:alert': AdminAlertPayload;
  'agent:status': AgentStatusUpdatePayload;
  'telemetry:tick': TelemetryTickPayload;
  pong: { timestamp?: string; seq?: number };
  error: { error: string; timestamp: string };
  message: WsEnvelope;
}

export type WebSocketEventName = keyof WebSocketEventMap;
export type WebSocketEventListener<K extends WebSocketEventName> = (
  payload: WebSocketEventMap[K]
) => void;

export interface WebSocketConnectOptions {
  userId?: string | null;
  token?: string | null;
  params?: Record<string, string | number | boolean | undefined>;
}

export interface RealtimeWebSocketOptions {
  url?: string;
  path?: string;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterMs?: number;
  maxReconnectAttempts?: number;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  maxQueueSize?: number;
  maxSeenIds?: number;
}

const isBrowser = typeof window !== 'undefined';

function readEnv(key: string): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.[key]?.trim() ?? '';
}

function httpToWsProtocol(url: string): string {
  if (url.startsWith('https://')) return `wss://${url.slice('https://'.length)}`;
  if (url.startsWith('http://')) return `ws://${url.slice('http://'.length)}`;
  return url;
}

function resolveWebSocketBaseUrl(): string {
  const explicitWsBase = readEnv('VITE_WS_BASE_URL');
  if (explicitWsBase) {
    return explicitWsBase.replace(/\/+$/, '');
  }
  if (API_BASE_URL) {
    return httpToWsProtocol(API_BASE_URL).replace(/\/+$/, '');
  }
  if (!isBrowser) {
    return 'ws://localhost:3000';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

function isValidClientNotification(payload: unknown): payload is ClientNotification {
  if (!payload || typeof payload !== 'object') return false;
  const obj = payload as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.message === 'string' &&
    typeof obj.createdAt === 'string'
  );
}

function isValidAdminAlert(payload: unknown): payload is AdminAlertPayload {
  if (!payload || typeof payload !== 'object') return false;
  const obj = payload as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    typeof obj.title === 'string' &&
    typeof obj.message === 'string'
  );
}

function isValidAgentStatus(payload: unknown): payload is AgentStatusUpdatePayload {
  if (!payload || typeof payload !== 'object') return false;
  const obj = payload as Record<string, unknown>;
  return typeof obj.runId === 'string' || typeof obj.status === 'string' || Boolean(obj.step);
}

export class RealtimeWebSocketClient {
  private readonly explicitUrl?: string;
  private readonly path: string;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly jitterMs: number;
  private readonly maxReconnectAttempts: number;
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatTimeoutMs: number;
  private readonly maxQueueSize: number;
  private readonly maxSeenIds: number;

  private ws: WebSocket | null = null;
  private state: WebSocketConnectionState = 'disconnected';
  private connectOptions: WebSocketConnectOptions = {};
  private manualDisconnect = true;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private networkListenersBound = false;

  private readonly listeners = new Map<WebSocketEventName, Set<(...args: unknown[]) => void>>();
  private readonly outboundQueue: string[] = [];
  private readonly subscribedChannels = new Map<string, Record<string, unknown> | undefined>();
  private readonly seenNotificationIds = new Set<string>();
  private readonly seenNotificationOrder: string[] = [];

  constructor(options: RealtimeWebSocketOptions = {}) {
    this.explicitUrl = options.url;
    this.path = options.path ?? (readEnv('VITE_WS_PATH') || '/ws/notifications');
    this.baseDelayMs = options.baseDelayMs ?? 1_000;
    this.maxDelayMs = options.maxDelayMs ?? 30_000;
    this.jitterMs = options.jitterMs ?? 500;
    this.maxReconnectAttempts = options.maxReconnectAttempts ?? Number.POSITIVE_INFINITY;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 10_000;
    this.maxQueueSize = options.maxQueueSize ?? 100;
    this.maxSeenIds = options.maxSeenIds ?? 500;
  }

  get connectionState(): WebSocketConnectionState {
    return this.state;
  }

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  get reconnectAttempts(): number {
    return this.reconnectAttempt;
  }

  /** Registers IDs already loaded via REST so reconnect replays do not duplicate toasts. */
  markNotificationSeen(id: string): boolean {
    if (!id) return false;
    if (this.seenNotificationIds.has(id)) return false;

    this.seenNotificationIds.add(id);
    this.seenNotificationOrder.push(id);

    if (this.seenNotificationOrder.length > this.maxSeenIds) {
      const oldest = this.seenNotificationOrder.shift();
      if (oldest) this.seenNotificationIds.delete(oldest);
    }
    return true;
  }

  clearSeenNotifications(): void {
    this.seenNotificationIds.clear();
    this.seenNotificationOrder.length = 0;
  }

  on<K extends WebSocketEventName>(
    event: K,
    listener: WebSocketEventListener<K>
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    const fn = listener as (...args: unknown[]) => void;
    set.add(fn);
    return () => {
      this.off(event, listener);
    };
  }

  off<K extends WebSocketEventName>(
    event: K,
    listener: WebSocketEventListener<K>
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(listener as (...args: unknown[]) => void);
  }

  once<K extends WebSocketEventName>(
    event: K,
    listener: WebSocketEventListener<K>
  ): () => void {
    const unsubscribe = this.on(event, (payload) => {
      unsubscribe();
      listener(payload);
    });
    return unsubscribe;
  }

  onConnectionState(listener: WebSocketEventListener<'connection:state'>): () => void {
    return this.on('connection:state', listener);
  }

  onNotification(listener: WebSocketEventListener<'notification:new'>): () => void {
    return this.on('notification:new', listener);
  }

  onAdminAlert(listener: WebSocketEventListener<'admin:alert'>): () => void {
    return this.on('admin:alert', listener);
  }

  onAgentStatus(listener: WebSocketEventListener<'agent:status'>): () => void {
    return this.on('agent:status', listener);
  }

  onTelemetryTick(listener: WebSocketEventListener<'telemetry:tick'>): () => void {
    return this.on('telemetry:tick', listener);
  }

  private emit<K extends WebSocketEventName>(event: K, payload: WebSocketEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const fn of Array.from(set)) {
      try {
        fn(payload);
      } catch {
        // Isolate subscriber errors so other listeners continue receiving events
      }
    }
  }

  private setState(nextState: WebSocketConnectionState, reason?: string): void {
    if (this.state === nextState && !reason) return;
    this.state = nextState;
    this.emit('connection:state', {
      state: nextState,
      attempt: this.reconnectAttempt,
      reason,
    });
  }

  private buildSocketUrl(): string {
    const base = this.explicitUrl || `${resolveWebSocketBaseUrl()}${this.path.startsWith('/') ? '' : '/'}${this.path}`;
    const url = new URL(base);

    const token =
      this.connectOptions.token !== undefined ? this.connectOptions.token : getAccessToken();
    const userId =
      this.connectOptions.userId !== undefined ? this.connectOptions.userId : getActiveUserId();

    if (token) {
      url.searchParams.set('token', token);
    }
    if (userId) {
      url.searchParams.set('userId', userId);
    }
    if (this.connectOptions.params) {
      for (const [key, value] of Object.entries(this.connectOptions.params)) {
        if (value === undefined) continue;
        url.searchParams.set(key, String(value));
      }
    }

    return url.toString();
  }

  connect(options: WebSocketConnectOptions = {}): void {
    if (!isBrowser) return;

    this.connectOptions = { ...this.connectOptions, ...options };
    this.manualDisconnect = false;
    this.bindNetworkListeners();

    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.clearReconnectTimer();
    this.openSocket();
  }

  disconnect(reason = 'Client disconnected'): void {
    this.manualDisconnect = true;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.stopHeartbeat();
    this.unbindNetworkListeners();

    const socket = this.ws;
    this.ws = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      if (
        socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING
      ) {
        socket.close(1000, reason);
      }
    }

    this.setState('disconnected', reason);
  }

  reconnectNow(): void {
    if (this.manualDisconnect) return;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    this.stopHeartbeat();

    const oldSocket = this.ws;
    this.ws = null;
    if (oldSocket) {
      oldSocket.onopen = null;
      oldSocket.onmessage = null;
      oldSocket.onclose = null;
      oldSocket.onerror = null;
      if (
        oldSocket.readyState === WebSocket.OPEN ||
        oldSocket.readyState === WebSocket.CONNECTING
      ) {
        oldSocket.close(4000, 'Manual reconnect');
      }
    }

    this.openSocket();
  }

  send(payload: Record<string, unknown>, queueIfOffline = true): boolean {
    const serialized = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(serialized);
      return true;
    }

    if (queueIfOffline && payload.type !== 'ping') {
      this.outboundQueue.push(serialized);
      if (this.outboundQueue.length > this.maxQueueSize) {
        this.outboundQueue.shift();
      }
    }
    return false;
  }

  subscribeChannel(channel: string, metadata?: Record<string, unknown>): void {
    this.subscribedChannels.set(channel, metadata);
    if (this.isConnected) {
      this.send({ type: 'channel:subscribe', channel, ...metadata }, false);
    }
  }

  unsubscribeChannel(channel: string): void {
    this.subscribedChannels.delete(channel);
    if (this.isConnected) {
      this.send({ type: 'channel:unsubscribe', channel }, false);
    }
  }

  sendPingBurst(count = 5): boolean {
    if (!this.isConnected) return false;
    const safeCount = Math.max(1, Math.min(20, Math.round(count)));
    for (let i = 0; i < safeCount; i += 1) {
      setTimeout(() => {
        if (this.isConnected) {
          this.send({ type: 'ping', seq: i + 1 }, false);
        }
      }, i * 110);
    }
    return true;
  }

  private openSocket(): void {
    if (this.manualDisconnect || !isBrowser) return;

    this.setState(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.buildSocketUrl());
    } catch {
      this.scheduleReconnect('Invalid WebSocket URL or connection blocked');
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || this.manualDisconnect) {
        socket.close(1000, 'Stale connection');
        return;
      }

      this.reconnectAttempt = 0;
      this.setState('connected');
      this.startHeartbeat();
      this.resubscribeChannels();
      this.flushQueue();
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket) return;
      this.handleRawMessage(String(event.data));
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      this.emit('error', {
        error: 'WebSocket connection error',
        timestamp: new Date().toISOString(),
      });
    };

    socket.onclose = (event) => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();

      if (this.manualDisconnect) {
        this.setState('disconnected', event.reason || 'Closed');
        return;
      }

      // 4401 / 4403 from FastAPI auth middleware means unauthorized/forbidden — do not tight-loop
      if (event.code === 4401 || event.code === 4403 || event.code === 1008) {
        this.setState('failed', event.reason || 'Unauthorized WebSocket session');
        return;
      }

      this.scheduleReconnect(event.reason || `Closed (${event.code})`);
    };
  }

  private handleRawMessage(raw: string): void {
    let parsed: WsEnvelope;
    try {
      parsed = JSON.parse(raw) as WsEnvelope;
    } catch {
      return;
    }

    if (!parsed || typeof parsed !== 'object') return;

    this.clearPongTimeout();
    this.emit('message', parsed);

    const msgType = String(parsed.type || '');
    const inner = parsed.event ?? parsed.payload ?? parsed.data;

    switch (msgType) {
      case 'connection:ready':
        this.emit('connection:ready', {
          userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
          sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : undefined,
          timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
        });
        break;

      case 'pong':
        this.emit('pong', {
          timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : undefined,
          seq: typeof parsed.seq === 'number' ? parsed.seq : undefined,
        });
        break;

      case 'notification:new': {
        if (!isValidClientNotification(inner)) break;
        if (!this.markNotificationSeen(inner.id)) break;
        this.emit('notification:new', inner);

        // Mirror high-severity or admin-scoped notifications to admin alert listeners
        if (inner.audience === 'admins' || inner.severity === 'warning') {
          this.emit('admin:alert', {
            id: inner.id,
            title: inner.title,
            message: inner.message,
            severity: inner.severity,
            audience: inner.audience,
            createdAt: inner.createdAt,
            category: inner.audience === 'admins' ? 'admin' : 'system',
          });
        }
        break;
      }

      case 'admin:alert':
      case 'alert:admin': {
        const candidate = inner ?? parsed;
        if (!isValidAdminAlert(candidate)) break;
        if (!this.markNotificationSeen(candidate.id)) break;
        this.emit('admin:alert', {
          ...candidate,
          severity: candidate.severity ?? 'info',
          audience: candidate.audience ?? 'admins',
          createdAt: candidate.createdAt ?? new Date().toISOString(),
        });
        break;
      }

      case 'agent:status':
      case 'agent:step':
      case 'agent_step': {
        const candidate = (inner ?? parsed) as Partial<AgentStatusUpdatePayload> & {
          step?: AgentExecutionStep;
        };
        if (!isValidAgentStatus(candidate)) break;
        this.emit('agent:status', {
          runId: candidate.runId || candidate.conversationId || candidate.step?.id || 'live-run',
          conversationId: candidate.conversationId,
          messageId: candidate.messageId,
          status:
            candidate.status ||
            (candidate.step?.status === 'error'
              ? 'error'
              : candidate.step?.status === 'completed'
                ? 'running'
                : 'running'),
          step: candidate.step,
          steps: candidate.steps,
          activeAgents: candidate.activeAgents,
          message: candidate.message,
          latencyMs: candidate.latencyMs ?? candidate.step?.latencyMs,
          timestamp: candidate.timestamp || new Date().toISOString(),
          metadata: candidate.metadata,
        });
        break;
      }

      case 'telemetry:tick': {
        const point = parsed.point as RealtimeTelemetryPoint | undefined;
        if (!point) break;
        this.emit('telemetry:tick', {
          point,
          activeSockets:
            typeof parsed.activeSockets === 'number' ? parsed.activeSockets : point.activeSockets,
          cumulativeTokens:
            typeof parsed.cumulativeTokens === 'number' ? parsed.cumulativeTokens : 0,
          cumulativeWsMessages:
            typeof parsed.cumulativeWsMessages === 'number' ? parsed.cumulativeWsMessages : 0,
        });
        break;
      }

      case 'error':
        this.emit('error', {
          error:
            typeof parsed.error === 'string'
              ? parsed.error
              : typeof parsed.message === 'string'
                ? parsed.message
                : 'Unknown WebSocket server error',
          timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
        });
        break;

      default:
        break;
    }
  }

  private scheduleReconnect(reason?: string): void {
    if (this.manualDisconnect) return;

    if (this.reconnectAttempt >= this.maxReconnectAttempts) {
      this.setState('failed', reason || 'Maximum reconnection attempts exceeded');
      return;
    }

    this.setState('reconnecting', reason);
    const attempt = this.reconnectAttempt;
    this.reconnectAttempt += 1;

    const expDelay = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, attempt));
    const jitter = Math.round(Math.random() * this.jitterMs);

    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.openSocket();
    }, expDelay + jitter);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    if (this.heartbeatIntervalMs <= 0) return;

    this.heartbeatTimer = setInterval(() => {
      if (!this.isConnected) return;
      this.send({ type: 'ping', ts: Date.now() }, false);

      this.clearPongTimeout();
      if (this.heartbeatTimeoutMs > 0) {
        this.pongTimeoutTimer = setTimeout(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.close(4001, 'Heartbeat timeout');
          }
        }, this.heartbeatTimeoutMs);
      }
    }, this.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.clearPongTimeout();
  }

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private flushQueue(): void {
    if (!this.isConnected || this.outboundQueue.length === 0) return;
    while (this.outboundQueue.length > 0 && this.isConnected) {
      const next = this.outboundQueue.shift();
      if (next && this.ws) {
        this.ws.send(next);
      }
    }
  }

  private resubscribeChannels(): void {
    for (const [channel, metadata] of this.subscribedChannels.entries()) {
      this.send({ type: 'channel:subscribe', channel, ...metadata }, false);
    }
  }

  private readonly handleOnline = () => {
    if (!this.manualDisconnect && !this.isConnected) {
      this.reconnectNow();
    }
  };

  private readonly handleOffline = () => {
    if (!this.manualDisconnect) {
      this.setState('reconnecting', 'Browser offline');
    }
  };

  private readonly handleVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      !this.manualDisconnect &&
      !this.isConnected
    ) {
      this.reconnectNow();
    }
  };

  private bindNetworkListeners(): void {
    if (!isBrowser || this.networkListenersBound) return;
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.networkListenersBound = true;
  }

  private unbindNetworkListeners(): void {
    if (!isBrowser || !this.networkListenersBound) return;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.networkListenersBound = false;
  }
}

export function createWebSocketClient(
  options?: RealtimeWebSocketOptions
): RealtimeWebSocketClient {
  return new RealtimeWebSocketClient(options);
}

/** Shared singleton WebSocket client for real-time notifications, admin alerts, telemetry, and live agent updates. */
export const wsClient = new RealtimeWebSocketClient();
