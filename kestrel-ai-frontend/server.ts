import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { buildDemoGroundedResponse } from './server/demoAnswers';
import {
  clearApiConnectorCache,
  hasSourceAccess,
  normalizeApiConfigInput,
  runApiRequest,
  sanitizeHeaderName,
  sanitizeHeaderValue,
  shouldTriggerApiConnector,
  type ApiExecutionResult,
} from './server/apiAgent.ts';
import {
  auditLogs,
  buildAnalytics,
  buildKnowledgeGraph,
  checkUserQuota,
  conversations,
  createId,
  dataSources,
  deleteApiConnectorSecret,
  feedbackRecords,
  flushPersistedState,
  getApiConnectorSecret,
  getUserQuotaUsage,
  isUserEligibleForAudience,
  notifications,
  persistState,
  recordTokenUsage,
  recordUserQueryUsage,
  ROLE_PERMISSIONS,
  roleQuotas,
  sanitizeDataSource,
  savedPrompts,
  setApiConnectorSecret,
  setUserPassword,
  suggestedPrompts,
  users,
  verifyUserPassword,
} from './server/store.ts';
import type {
  AgentExecutionStep,
  ChatMessage,
  Citation,
  ClientNotification,
  Conversation,
  DataSource,
  DataSourceDocument,
  DataSourceType,
  DateRangePreset,
  FeedbackRating,
  FeedbackRecord,
  FeedbackReviewStatus,
  NotificationAudience,
  NotificationRecord,
  NotificationSeverity,
  Permission,
  PromptLibraryCategory,
  ResponseStyle,
  RoleQuota,
  SavedPrompt,
  SuggestedPrompt,
  User,
  UserRole,
  UserStatus,
} from './src/shared/types.ts';

const PORT = 3000;
const app = express();
app.use(express.json({ limit: '4mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

function getAuthenticatedUser(req: express.Request): User | null {
  const headerId = req.header('x-user-id');
  const cookies = parseCookies(req.headers.cookie);
  const candidateId = headerId || cookies.kestrel_uid || 'usr-elena';
  if (candidateId === 'signed-out') return null;
  const user = users.find((u) => u.id === candidateId);
  if (!user || user.status === 'inactive') return null;
  return user;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  (req as express.Request & { currentUser: User }).currentUser = user;
  next();
}

function requirePermission(permission: Permission) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!user.permissions.includes(permission)) {
      res.status(403).json({
        error: 'Access denied. Your account does not have permission for this administrative resource.',
        requiredPermission: permission,
      });
      return;
    }
    (req as express.Request & { currentUser: User }).currentUser = user;
    next();
  };
}

// --- WebSocket Notification Server & Real-Time Telemetry ---
interface SocketClient {
  ws: WebSocket;
  userId: string;
}

const wsClients = new Set<SocketClient>();

const TELEMETRY_INTERVAL_MS = 2000;
const TELEMETRY_MAX_POINTS = 30;

interface TelemetryBucket {
  tokens: number;
  wsInbound: number;
  wsOutbound: number;
}

function formatTimeLabel(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

let currentTelemetryBucket: TelemetryBucket = {
  tokens: 0,
  wsInbound: 0,
  wsOutbound: 0,
};
let cumulativeTelemetryTokens = 0;
let cumulativeTelemetryWsMessages = 0;

// Seed rolling 60s history with calm baseline points so the live D3 chart starts populated
const realtimeTelemetryHistory: Array<{
  ts: string;
  label: string;
  tokens: number;
  wsInbound: number;
  wsOutbound: number;
  wsTotal: number;
  activeSockets: number;
}> = [];

{
  const nowMs = Date.now();
  for (let i = TELEMETRY_MAX_POINTS - 1; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * TELEMETRY_INTERVAL_MS);
    const wave = Math.sin((TELEMETRY_MAX_POINTS - i) * 0.48);
    const baseTokens = Math.max(0, Math.round(90 + wave * 65 + (i % 4 === 0 ? 110 : 12)));
    const baseIn = i % 3 === 0 ? 2 : 1;
    const baseOut = Math.max(1, Math.round(2 + (wave + 1) * 1.4));
    realtimeTelemetryHistory.push({
      ts: d.toISOString(),
      label: formatTimeLabel(d),
      tokens: baseTokens,
      wsInbound: baseIn,
      wsOutbound: baseOut,
      wsTotal: baseIn + baseOut,
      activeSockets: 0,
    });
  }
}

function recordTelemetryTokens(count: number) {
  const safe = Math.max(0, Math.round(count));
  currentTelemetryBucket.tokens += safe;
  cumulativeTelemetryTokens += safe;
}

function recordTelemetryWsInbound(count = 1) {
  currentTelemetryBucket.wsInbound += count;
  cumulativeTelemetryWsMessages += count;
}

function recordTelemetryWsOutbound(count = 1) {
  currentTelemetryBucket.wsOutbound += count;
  cumulativeTelemetryWsMessages += count;
}

function sendWsJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
  recordTelemetryWsOutbound(1);
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname !== '/ws/notifications') {
    return;
  }

  const cookies = parseCookies(req.headers.cookie);
  const userId = reqUrl.searchParams.get('userId') || cookies.kestrel_uid || 'usr-elena';
  const user = users.find((u) => u.id === userId && u.status === 'active');

  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, user);
  });
});

wss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, user: User) => {
  const client: SocketClient = { ws, userId: user.id };
  wsClients.add(client);

  sendWsJson(ws, {
    type: 'connection:ready',
    userId: user.id,
    timestamp: new Date().toISOString(),
  });

  ws.on('message', (raw) => {
    recordTelemetryWsInbound(1);
    try {
      const parsed = JSON.parse(raw.toString()) as { type?: string };
      if (parsed.type === 'ping') {
        sendWsJson(ws, { type: 'pong', timestamp: new Date().toISOString() });
      }
    } catch {
      // Ignore malformed client heartbeats
    }
  });

  ws.on('close', () => {
    wsClients.delete(client);
  });
});

function broadcastNotification(record: NotificationRecord) {
  for (const client of wsClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const user = users.find((u) => u.id === client.userId && u.status === 'active');
    if (!user) continue;
    if (!isUserEligibleForAudience(user, record.audience)) continue;

    const payload: { type: string; event: ClientNotification } = {
      type: 'notification:new',
      event: {
        id: record.id,
        title: record.title,
        message: record.message,
        audience: record.audience,
        severity: record.severity,
        createdAt: record.sentAt || record.createdAt,
        read: record.readByUserIds.includes(user.id),
      },
    };
    sendWsJson(client.ws, payload);
  }
}

// Flush rolling 2s telemetry sample and push live frames to admin dashboard listeners
const telemetryTimer = setInterval(() => {
  const now = new Date();
  const point = {
    ts: now.toISOString(),
    label: formatTimeLabel(now),
    tokens: currentTelemetryBucket.tokens,
    wsInbound: currentTelemetryBucket.wsInbound,
    wsOutbound: currentTelemetryBucket.wsOutbound,
    wsTotal: currentTelemetryBucket.wsInbound + currentTelemetryBucket.wsOutbound,
    activeSockets: wsClients.size,
  };

  currentTelemetryBucket = { tokens: 0, wsInbound: 0, wsOutbound: 0 };
  realtimeTelemetryHistory.push(point);
  if (realtimeTelemetryHistory.length > TELEMETRY_MAX_POINTS) {
    realtimeTelemetryHistory.shift();
  }

  for (const client of wsClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    const user = users.find((u) => u.id === client.userId && u.status === 'active');
    if (!user || !user.permissions.includes('admin:dashboard')) continue;

    client.ws.send(
      JSON.stringify({
        type: 'telemetry:tick',
        point,
        activeSockets: wsClients.size,
        cumulativeTokens: cumulativeTelemetryTokens,
        cumulativeWsMessages: cumulativeTelemetryWsMessages,
      })
    );
  }
}, TELEMETRY_INTERVAL_MS);
telemetryTimer.unref?.();

function listActiveAccountSummaries() {
  return users
    .filter((u) => u.status === 'active')
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      title: u.title,
      avatarUrl: u.avatarUrl,
    }));
}

// --- Auth & Workspace Routes ---
app.get('/api/auth/accounts', (_req, res) => {
  res.json({ availableAccounts: listActiveAccountSummaries() });
});

app.get('/api/auth/me', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({
      error: 'Not signed in',
      availableAccounts: listActiveAccountSummaries(),
    });
    return;
  }

  res.json({
    user,
    quotaUsage: getUserQuotaUsage(user),
    availableAccounts: listActiveAccountSummaries(),
  });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ error: 'Email address and password are required.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const target = users.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!target || !verifyUserPassword(target.id, password)) {
    res.status(401).json({ error: 'Invalid email address or password.' });
    return;
  }

  if (target.status === 'inactive') {
    res.status(403).json({
      error: 'This account has been deactivated. Contact a workspace administrator.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  if (target.status === 'invited') {
    target.status = 'active';
    auditLogs.unshift({
      id: createId('aud'),
      actorId: target.id,
      actorName: target.name,
      action: 'user.activated',
      targetUserId: target.id,
      targetUserName: target.name,
      details: 'Accepted workspace invitation on first sign-in.',
      createdAt: nowIso,
    });
  }

  target.lastActiveAt = nowIso;
  persistState();
  res.setHeader(
    'Set-Cookie',
    `kestrel_uid=${encodeURIComponent(target.id)}; Path=/; SameSite=Lax`
  );
  res.json({
    user: target,
    quotaUsage: getUserQuotaUsage(target),
    availableAccounts: listActiveAccountSummaries(),
  });
});

app.post('/api/auth/register', (req, res) => {
  const { name, email, password, title } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    title?: string;
  };

  if (!name?.trim() || name.trim().length < 2) {
    res.status(400).json({ error: 'Full name (at least 2 characters) is required.' });
    return;
  }
  const normalizedEmail = email?.trim().toLowerCase() || '';
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (!password || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }
  if (users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
    res.status(409).json({ error: 'An account with this email address already exists.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const newUser: User = {
    id: createId('usr'),
    name: name.trim(),
    email: normalizedEmail,
    role: 'member',
    status: 'active',
    title: title?.trim() || 'Workspace Member',
    avatarUrl: '',
    lastActiveAt: nowIso,
    createdAt: nowIso,
    permissions: ROLE_PERMISSIONS.member,
  };

  users.unshift(newUser);
  setUserPassword(newUser.id, password);

  auditLogs.unshift({
    id: createId('aud'),
    actorId: newUser.id,
    actorName: newUser.name,
    action: 'user.registered',
    targetUserId: newUser.id,
    targetUserName: newUser.name,
    details: 'Self-registered workspace member account.',
    createdAt: nowIso,
  });
  persistState();

  res.setHeader(
    'Set-Cookie',
    `kestrel_uid=${encodeURIComponent(newUser.id)}; Path=/; SameSite=Lax`
  );
  res.status(201).json({
    user: newUser,
    quotaUsage: getUserQuotaUsage(newUser),
    availableAccounts: listActiveAccountSummaries(),
  });
});

app.post('/api/auth/switch-user', (req, res) => {
  const { userId } = req.body as { userId?: string };
  const target = users.find((u) => u.id === userId && u.status === 'active');
  if (!target) {
    res.status(404).json({ error: 'Active account not found' });
    return;
  }
  target.lastActiveAt = new Date().toISOString();
  persistState();
  res.setHeader(
    'Set-Cookie',
    `kestrel_uid=${encodeURIComponent(target.id)}; Path=/; SameSite=Lax`
  );
  res.json({
    user: target,
    quotaUsage: getUserQuotaUsage(target),
    availableAccounts: listActiveAccountSummaries(),
  });
});

app.patch('/api/auth/profile', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const { name, title, currentPassword, newPassword } = req.body as {
    name?: string;
    title?: string;
    currentPassword?: string;
    newPassword?: string;
  };

  if (typeof name === 'string' && name.trim().length > 0) {
    if (name.trim().length < 2) {
      res.status(400).json({ error: 'Display name must be at least 2 characters.' });
      return;
    }
    user.name = name.trim();
  }
  if (typeof title === 'string') {
    user.title = title.trim() || user.title;
  }

  if (newPassword && newPassword.trim()) {
    if (!currentPassword || !verifyUserPassword(user.id, currentPassword)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.trim().length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters long.' });
      return;
    }
    setUserPassword(user.id, newPassword.trim());
  }

  persistState();
  res.json({
    user,
    quotaUsage: getUserQuotaUsage(user),
    availableAccounts: listActiveAccountSummaries(),
  });
});

app.post('/api/auth/sign-out', (_req, res) => {
  res.setHeader('Set-Cookie', 'kestrel_uid=signed-out; Path=/; SameSite=Lax');
  res.json({ ok: true });
});

// --- User-Facing Chat, Sources, Prompts, Feedback, Notifications ---
app.get('/api/sources', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const safeSources = dataSources
    .filter((src) => src.type !== 'api' || hasSourceAccess(user, src))
    .map((src) => sanitizeDataSource(src));
  res.json({ sources: safeSources });
});

app.get('/api/sources/graph', requireAuth, (_req, res) => {
  res.json(buildKnowledgeGraph());
});

app.get('/api/sources/:id/tree', requireAuth, (req, res) => {
  const src = dataSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Data source not found.' });
    return;
  }
  const safe = sanitizeDataSource(src);
  const folderSet = new Set<string>();
  for (const doc of safe.documents) {
    if (doc.folderPath) {
      const parts = doc.folderPath.split('/').filter(Boolean);
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        folderSet.add(acc);
      }
    }
  }
  res.json({
    source: safe,
    folderCount: folderSet.size,
    fileCount: safe.documents.length,
  });
});

app.get('/api/search', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const q = String(req.query.q || '').trim().toLowerCase();

  const files = dataSources
    .flatMap((src) =>
      src.documents.map((doc) => ({
        docId: doc.id,
        title: doc.title,
        fileName: doc.fileName || `${doc.title}.md`,
        folderPath: doc.folderPath || 'root',
        section: doc.section,
        excerpt: doc.excerpt,
        sourceId: src.id,
        sourceName: src.name,
        sourceType: src.type,
      }))
    )
    .filter((item) => {
      if (!q) return true;
      const hay = `${item.title} ${item.fileName} ${item.folderPath} ${item.section} ${item.sourceName} ${item.excerpt}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, 10);

  const matchedConversations = conversations
    .filter((c) => c.userId === user.id)
    .filter((c) => {
      if (!q) return true;
      const msgText = c.messages.map((m) => m.content).join(' ').toLowerCase();
      return c.title.toLowerCase().includes(q) || msgText.includes(q);
    })
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 8)
    .map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
    }));

  const libraryMatches = savedPrompts
    .filter((p) => p.scope === 'system' || p.userId === user.id)
    .filter((p) => {
      if (!q) return true;
      return `${p.title} ${p.category} ${p.promptText}`.toLowerCase().includes(q);
    })
    .map((p) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      promptText: p.promptText,
      kind: 'library' as const,
      scope: p.scope,
    }));

  const suggestedMatches = suggestedPrompts
    .filter((p) => p.enabled && !(p.visibility === 'analysts' && user.role === 'member'))
    .filter((p) => {
      if (!q) return true;
      return `${p.title} ${p.category} ${p.promptText}`.toLowerCase().includes(q);
    })
    .map((p) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      promptText: p.promptText,
      kind: 'suggested' as const,
    }));

  res.json({
    files,
    conversations: matchedConversations,
    prompts: [...libraryMatches, ...suggestedMatches].slice(0, 10),
  });
});

app.get('/api/prompts', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const visible = suggestedPrompts
    .filter((p) => {
      if (!p.enabled) return false;
      if (p.visibility === 'analysts' && user.role === 'member') return false;
      return true;
    })
    .sort((a, b) => a.displayOrder - b.displayOrder);
  res.json({ prompts: visible });
});

// --- Two-Tier Prompt Library (System Admin Global + Private User Prompts & Approval Workflow) ---
const VALID_PROMPT_LIBRARY_CATEGORIES: PromptLibraryCategory[] = [
  'Technical',
  'Research',
  'Technical Analysis',
  'Data Summary',
  'Architecture',
  'Security & Compliance',
  'Operations',
  'General',
];

function isPromptAdmin(user: User): boolean {
  return user.role === 'admin' || user.permissions.includes('admin:prompts');
}

function normalizePromptCategory(raw: unknown): PromptLibraryCategory {
  if (typeof raw === 'string' && VALID_PROMPT_LIBRARY_CATEGORIES.includes(raw as PromptLibraryCategory)) {
    return raw === 'Technical Analysis' ? 'Technical' : (raw as PromptLibraryCategory);
  }
  return 'Technical';
}

function serializeSavedPrompt(p: SavedPrompt, viewer: User): SavedPrompt {
  const favList = Array.isArray(p.favoritedByUserIds) ? p.favoritedByUserIds : [];
  const { favoritedByUserIds: _omit, ...rest } = p;
  return {
    ...rest,
    scope: p.scope === 'system' ? 'system' : 'user',
    approvalStatus: p.approvalStatus || (p.scope === 'system' ? 'approved' : 'private'),
    createdByName:
      p.createdByName ||
      users.find((u) => u.id === p.userId)?.name ||
      (p.scope === 'system' ? 'System Admin' : 'Workspace User'),
    isFavorite: favList.includes(viewer.id),
  };
}

function appendPromptAudit(actor: User, action: string, target: SavedPrompt, details: string) {
  const owner = users.find((u) => u.id === target.userId);
  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action,
    targetUserId: target.userId,
    targetUserName: owner?.name || target.createdByName || 'Workspace User',
    details,
    createdAt: new Date().toISOString(),
  });
}

app.get('/api/prompt-library', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const items = savedPrompts
    .filter((p) => p.scope === 'system' || p.userId === user.id)
    .map((p) => serializeSavedPrompt(p, user))
    .sort((a, b) => {
      if (Boolean(a.isFavorite) !== Boolean(b.isFavorite)) {
        return a.isFavorite ? -1 : 1;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  res.json({ prompts: items });
});

app.post('/api/prompt-library', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const { title, promptText, category, isFavorite, scope } = req.body as {
    title?: string;
    promptText?: string;
    category?: PromptLibraryCategory;
    isFavorite?: boolean;
    scope?: 'system' | 'user';
  };

  if (!title?.trim() || !promptText?.trim()) {
    res.status(400).json({ error: 'Prompt title and text are required.' });
    return;
  }

  // Only system admins can publish directly into the global system prompt library
  const requestedSystem = scope === 'system';
  if (requestedSystem && !isPromptAdmin(user)) {
    res.status(403).json({
      error: 'Only system administrators can add prompts directly to the system prompt library. Save it as your private prompt and submit an approval request.',
    });
    return;
  }

  const effectiveScope = requestedSystem ? 'system' : 'user';
  const nowIso = new Date().toISOString();
  const created: SavedPrompt = {
    id: createId(effectiveScope === 'system' ? 'sys' : 'pl'),
    userId: user.id,
    createdByName: user.name,
    scope: effectiveScope,
    approvalStatus: effectiveScope === 'system' ? 'approved' : 'private',
    reviewedAt: effectiveScope === 'system' ? nowIso : undefined,
    reviewedBy: effectiveScope === 'system' ? user.name : undefined,
    favoritedByUserIds: isFavorite ? [user.id] : [],
    title: title.trim().slice(0, 100),
    promptText: promptText.trim().slice(0, 10_000),
    category: normalizePromptCategory(category),
    isFavorite: Boolean(isFavorite),
    usageCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  savedPrompts.unshift(created);
  if (effectiveScope === 'system') {
    appendPromptAudit(user, 'prompt.system_created', created, `Created system prompt "${created.title}".`);
  }
  persistState();
  res.status(201).json({ prompt: serializeSavedPrompt(created, user) });
});

app.patch('/api/prompt-library/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const target = savedPrompts.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Saved prompt not found.' });
    return;
  }

  const isSystem = target.scope === 'system';
  const isOwner = target.userId === user.id;
  const admin = isPromptAdmin(user);

  // Visibility check first: users can never access another user's private prompt
  if (!isSystem && !isOwner) {
    res.status(403).json({ error: 'You do not have permission to access this prompt.' });
    return;
  }

  const { title, promptText, category, isFavorite, incrementUsage } = req.body as {
    title?: string;
    promptText?: string;
    category?: PromptLibraryCategory;
    isFavorite?: boolean;
    incrementUsage?: boolean;
  };

  const wantsContentEdit =
    title !== undefined || promptText !== undefined || category !== undefined;

  if (wantsContentEdit) {
    if (isSystem && !admin) {
      res.status(403).json({
        error: 'Only system administrators can edit system prompt library templates.',
      });
      return;
    }
    if (!isSystem && !isOwner) {
      res.status(403).json({
        error: 'Only the creator can edit this private prompt.',
      });
      return;
    }
    if (typeof title === 'string' && title.trim()) {
      target.title = title.trim().slice(0, 100);
    }
    if (typeof promptText === 'string' && promptText.trim()) {
      target.promptText = promptText.trim().slice(0, 10_000);
    }
    if (category !== undefined) {
      target.category = normalizePromptCategory(category);
    }
    // If owner modifies a rejected prompt, reset it to private so they can cleanly resubmit
    if (!isSystem && target.approvalStatus === 'rejected') {
      target.approvalStatus = 'private';
      target.reviewNote = undefined;
      target.reviewedAt = undefined;
      target.reviewedBy = undefined;
    }
    target.updatedAt = new Date().toISOString();
    if (isSystem && admin) {
      appendPromptAudit(user, 'prompt.system_updated', target, `Updated system prompt "${target.title}".`);
    }
  }

  if (typeof isFavorite === 'boolean') {
    const favSet = new Set(Array.isArray(target.favoritedByUserIds) ? target.favoritedByUserIds : []);
    if (isFavorite) {
      favSet.add(user.id);
    } else {
      favSet.delete(user.id);
    }
    target.favoritedByUserIds = Array.from(favSet);
  }

  if (incrementUsage) {
    target.usageCount += 1;
  }

  persistState();
  res.json({ prompt: serializeSavedPrompt(target, user) });
});

app.delete('/api/prompt-library/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const idx = savedPrompts.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Saved prompt not found.' });
    return;
  }
  const target = savedPrompts[idx];
  const isSystem = target.scope === 'system';

  if (isSystem && !isPromptAdmin(user)) {
    res.status(403).json({
      error: 'Only system administrators can delete system prompt library templates.',
    });
    return;
  }
  if (!isSystem && target.userId !== user.id) {
    res.status(403).json({ error: 'Only the creator can delete this private prompt.' });
    return;
  }

  savedPrompts.splice(idx, 1);
  if (isSystem) {
    appendPromptAudit(user, 'prompt.system_deleted', target, `Deleted system prompt "${target.title}".`);
  }
  persistState();
  res.json({ ok: true });
});

app.post('/api/prompt-library/:id/request-approval', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const target = savedPrompts.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Saved prompt not found.' });
    return;
  }
  if (target.scope === 'system') {
    res.status(400).json({ error: 'This prompt is already published in the system prompt library.' });
    return;
  }
  if (target.userId !== user.id) {
    res.status(403).json({ error: 'Only the prompt creator can submit an approval request.' });
    return;
  }
  if (target.approvalStatus === 'pending') {
    res.status(409).json({ error: 'An approval request is already pending for this prompt.' });
    return;
  }

  const nowIso = new Date().toISOString();
  target.approvalStatus = 'pending';
  target.requestedAt = nowIso;
  target.reviewedAt = undefined;
  target.reviewedBy = undefined;
  target.reviewNote = undefined;
  target.updatedAt = nowIso;

  appendPromptAudit(
    user,
    'prompt.approval_requested',
    target,
    `${user.name} requested approval to publish "${target.title}" to the system prompt library.`
  );

  // Notify system admins immediately over WebSocket
  const notif: NotificationRecord = {
    id: createId('ntf'),
    title: 'Prompt approval request',
    message: `${user.name} submitted "${target.title}" for addition to the System Prompt Library.`,
    audience: 'admins',
    severity: 'info',
    status: 'sent',
    createdAt: nowIso,
    sentAt: nowIso,
    createdBy: user.name,
    readByUserIds: [],
  };
  notifications.unshift(notif);
  broadcastNotification(notif);

  persistState();
  res.json({ prompt: serializeSavedPrompt(target, user) });
});

app.post('/api/prompt-library/:id/withdraw-request', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const target = savedPrompts.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Saved prompt not found.' });
    return;
  }
  if (target.userId !== user.id || target.scope !== 'user') {
    res.status(403).json({ error: 'Only the prompt creator can withdraw this request.' });
    return;
  }
  if (target.approvalStatus !== 'pending') {
    res.status(400).json({ error: 'No pending approval request to withdraw.' });
    return;
  }

  target.approvalStatus = 'private';
  target.requestedAt = undefined;
  target.updatedAt = new Date().toISOString();

  appendPromptAudit(
    user,
    'prompt.approval_withdrawn',
    target,
    `${user.name} withdrew the approval request for "${target.title}".`
  );
  persistState();
  res.json({ prompt: serializeSavedPrompt(target, user) });
});

app.get('/api/conversations', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const list = conversations
    .filter((c) => c.userId === user.id)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  res.json({ conversations: list });
});

app.post('/api/conversations', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const { workspaceId, selectedSourceIds, title, pinned } = req.body as {
    workspaceId?: string;
    selectedSourceIds?: string[];
    title?: string;
    pinned?: boolean;
  };
  const nowIso = new Date().toISOString();
  const conv: Conversation = {
    id: createId('conv'),
    workspaceId: workspaceId || 'ws-core',
    userId: user.id,
    title: title?.trim() || 'New conversation',
    pinned: Boolean(pinned),
    createdAt: nowIso,
    updatedAt: nowIso,
    selectedSourceIds:
      Array.isArray(selectedSourceIds) && selectedSourceIds.length > 0
        ? selectedSourceIds
        : ['src-arch', 'src-sec'],
    messages: [],
  };
  conversations.unshift(conv);
  persistState();
  res.status(201).json({ conversation: conv });
});

app.patch('/api/conversations/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const conv = conversations.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const { title, selectedSourceIds, pinned } = req.body as {
    title?: string;
    selectedSourceIds?: string[];
    pinned?: boolean;
  };
  if (typeof title === 'string' && title.trim()) {
    conv.title = title.trim().slice(0, 120);
  }
  if (Array.isArray(selectedSourceIds)) {
    conv.selectedSourceIds = selectedSourceIds;
  }
  if (typeof pinned === 'boolean') {
    conv.pinned = pinned;
  }
  conv.updatedAt = new Date().toISOString();
  persistState();
  res.json({ conversation: conv });
});

app.delete('/api/conversations/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const idx = conversations.findIndex((c) => c.id === req.params.id && c.userId === user.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  conversations.splice(idx, 1);
  persistState();
  res.json({ ok: true });
});

function extractErrorDetails(err: unknown): { code?: number; status?: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown error');
  let current: unknown = raw;

  // Unwrap nested JSON error strings produced by @google/genai
  for (let depth = 0; depth < 3; depth++) {
    if (typeof current === 'string') {
      const trimmed = current.trim();
      if (trimmed.startsWith('{')) {
        try {
          current = JSON.parse(trimmed);
          continue;
        } catch {
          break;
        }
      }
      break;
    }
    if (current && typeof current === 'object') {
      const obj = current as Record<string, unknown>;
      if (obj.error && typeof obj.error === 'object') {
        current = obj.error;
        continue;
      }
      if (typeof obj.message === 'string' && obj.message.trim().startsWith('{')) {
        current = obj.message;
        continue;
      }
    }
    break;
  }

  if (current && typeof current === 'object') {
    const obj = current as Record<string, unknown>;
    const code = typeof obj.code === 'number' ? obj.code : undefined;
    const status = typeof obj.status === 'string' ? obj.status : undefined;
    const message =
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message.trim()
        : raw;
    return { code, status, message };
  }

  return { message: typeof current === 'string' ? current : raw };
}

function isTransientGeminiError(err: unknown): boolean {
  const { code, status, message } = extractErrorDetails(err);
  if (code === 503 || code === 502 || code === 504 || code === 429) return true;
  if (status === 'UNAVAILABLE' || status === 'RESOURCE_EXHAUSTED' || status === 'INTERNAL') {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('service unavailable') ||
    lower.includes('try again later') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

function formatGeminiError(err: unknown): string {
  const { code, status, message } = extractErrorDetails(err);
  if (code === 503 || status === 'UNAVAILABLE' || message.toLowerCase().includes('high demand')) {
    return 'The AI service is temporarily experiencing high demand. Please wait a moment and click Retry.';
  }
  if (
    code === 403 ||
    status === 'PERMISSION_DENIED' ||
    status === 'API_KEY_INVALID' ||
    message.toLowerCase().includes('api key')
  ) {
    return 'Gemini API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (code === 429 || status === 'RESOURCE_EXHAUSTED') {
    return 'Gemini API rate limit or quota reached. Please wait briefly and try again.';
  }
  return message || 'Unable to reach Gemini AI service.';
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function embedTexts(texts: string[]): Promise<(number[] | undefined)[]> {
  if (
    process.env.KESTREL_USE_LIVE_AI !== 'true' ||
    !process.env.GEMINI_API_KEY ||
    texts.length === 0
  ) {
    return texts.map(() => undefined);
  }
  try {
    const response = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: texts,
    });
    const list = response.embeddings || [];
    return texts.map((_, idx) => {
      const vec = list[idx]?.values;
      return Array.isArray(vec) && vec.length > 0 ? vec : undefined;
    });
  } catch {
    return texts.map(() => undefined);
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function chunkDocumentText(text: string, maxChars = 680, overlap = 90): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushChunk = (value: string) => {
    const trimmed = value.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current) {
        pushChunk(current);
        current = '';
      }
      let start = 0;
      while (start < para.length) {
        const end = Math.min(para.length, start + maxChars);
        pushChunk(para.slice(start, end));
        if (end >= para.length) break;
        start = Math.max(start + 1, end - overlap);
      }
      continue;
    }

    if (!current) {
      current = para;
    } else if (current.length + para.length + 2 <= maxChars) {
      current = `${current}\n\n${para}`;
    } else {
      pushChunk(current);
      const tail = current.slice(-overlap);
      current = tail ? `${tail}\n\n${para}` : para;
    }
  }
  if (current) pushChunk(current);
  return chunks;
}

async function generateFollowUpSuggestions(
  prompt: string,
  answerText: string,
  sourceNames: string[]
): Promise<string[]> {
  const fallback = [
    sourceNames[0]
      ? `What edge cases or SLOs apply in ${sourceNames[0]}?`
      : 'Can you break this down into concrete implementation steps?',
    'What permissions or security checks are required?',
    'Summarize the key risks and rollout checklist.',
  ];

  if (!process.env.GEMINI_API_KEY || !answerText.trim()) {
    return fallback;
  }

  try {
    const task = ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: `User question: ${prompt.slice(0, 300)}
Assistant answer excerpt: ${answerText.slice(0, 700)}
Active sources: ${sourceNames.join(', ') || 'General'}

Generate exactly 3 short, specific follow-up questions (each under 12 words) the user would naturally ask next.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
    });

    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200));
    const response = await Promise.race([task, timeout]);
    if (!response || !response.text) return fallback;

    const parsed = JSON.parse(response.text.trim()) as unknown;
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 4)
        .map((s) => s.trim())
        .slice(0, 3);
      if (cleaned.length > 0) return cleaned;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

// Real Gemini AI streaming endpoint with Semantic + Keyword RAG and inline citations
app.post('/api/chat/stream', requireAuth, async (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const {
    conversationId,
    workspaceId,
    prompt,
    selectedSourceIds,
    selectedDocIds,
    regenerateMessageId,
    editFromMessageId,
    retryLastUserMessage,
    responseStyle,
  } = req.body as {
    conversationId?: string;
    workspaceId?: string;
    prompt?: string;
    selectedSourceIds?: string[];
    selectedDocIds?: string[];
    regenerateMessageId?: string;
    editFromMessageId?: string;
    retryLastUserMessage?: boolean;
    responseStyle?: ResponseStyle;
  };

  if (!prompt || !prompt.trim()) {
    res.status(400).json({ error: 'Message prompt cannot be empty.' });
    return;
  }

  const quotaCheck = checkUserQuota(user);
  if (!quotaCheck.allowed) {
    res.status(429).json({
      error: quotaCheck.reason || 'Daily usage quota reached.',
      quotaUsage: getUserQuotaUsage(user),
    });
    return;
  }

  const useLiveGemini =
    process.env.KESTREL_USE_LIVE_AI === 'true' && Boolean(process.env.GEMINI_API_KEY);

  let conv = conversationId
    ? conversations.find((c) => c.id === conversationId && c.userId === user.id)
    : undefined;

  const nowIso = new Date().toISOString();
  let reusedTrailingUserMsg = false;

  if (!conv) {
    conv = {
      id: createId('conv'),
      workspaceId: workspaceId || 'ws-core',
      userId: user.id,
      title: prompt.trim().slice(0, 56),
      createdAt: nowIso,
      updatedAt: nowIso,
      selectedSourceIds: Array.isArray(selectedSourceIds) ? selectedSourceIds : [],
      messages: [],
    };
    conversations.unshift(conv);
  } else if (Array.isArray(selectedSourceIds)) {
    conv.selectedSourceIds = selectedSourceIds;
  }

  // Handle edit-and-branch, regenerate, retry of trailing user turn, or brand-new user prompt
  const lastMsg = conv.messages[conv.messages.length - 1];
  if (editFromMessageId) {
    const editIdx = conv.messages.findIndex(
      (m) => m.id === editFromMessageId && m.role === 'user'
    );
    if (editIdx !== -1) {
      conv.messages = conv.messages.slice(0, editIdx);
    }
    const editedMsg: ChatMessage = {
      id: createId('msg'),
      conversationId: conv.id,
      role: 'user',
      content: prompt.trim(),
      createdAt: nowIso,
    };
    conv.messages.push(editedMsg);
    if (conv.messages.length === 1) {
      conv.title = prompt.trim().slice(0, 56);
    }
  } else if (regenerateMessageId) {
    const targetIdx = conv.messages.findIndex((m) => m.id === regenerateMessageId);
    if (targetIdx !== -1) {
      conv.messages = conv.messages.slice(0, targetIdx);
    }
  } else if (
    retryLastUserMessage &&
    lastMsg?.role === 'user' &&
    lastMsg.content.trim() === prompt.trim()
  ) {
    reusedTrailingUserMsg = true;
  } else {
    const userMsg: ChatMessage = {
      id: createId('msg'),
      conversationId: conv.id,
      role: 'user',
      content: prompt.trim(),
      createdAt: nowIso,
    };
    conv.messages.push(userMsg);
    if (conv.messages.length === 1 || conv.title === 'New conversation') {
      conv.title = prompt.trim().slice(0, 56);
    }
  }

  conv.updatedAt = new Date().toISOString();
  user.lastActiveAt = conv.updatedAt;

  // Gather active data sources & split embedded stores vs live API connectors
  const activeSources = dataSources.filter(
    (s) => conv!.selectedSourceIds.includes(s.id) && s.status !== 'paused'
  );
  const embeddedSources = activeSources.filter((s) => s.type !== 'api');
  const apiSources = activeSources.filter((s) => s.type === 'api');

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  sendEvent('meta', {
    conversationId: conv.id,
    conversationTitle: conv.title,
    userMessage: conv.messages[conv.messages.length - 1],
    reusedTrailingUserMsg,
    editedBranch: Boolean(editFromMessageId),
  });

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const agentTrace: AgentExecutionStep[] = [];
  const upsertAgentStep = (step: AgentExecutionStep) => {
    const idx = agentTrace.findIndex((s) => s.id === step.id);
    if (idx !== -1) {
      agentTrace[idx] = step;
    } else {
      agentTrace.push(step);
    }
    sendEvent('agent_step', { step });
  };

  const pipelineStartedAt = Date.now();
  const docIdSet =
    Array.isArray(selectedDocIds) && selectedDocIds.length > 0 ? new Set(selectedDocIds) : null;

  upsertAgentStep({
    id: 'step-router',
    kind: 'router',
    label: 'Query router',
    detail:
      activeSources.length === 0
        ? 'No sources selected · general answer'
        : `Dispatched ${embeddedSources.length} indexed store${embeddedSources.length === 1 ? '' : 's'} + ${apiSources.length} live API connector${apiSources.length === 1 ? '' : 's'} in parallel`,
    status: 'completed',
    latencyMs: Math.max(4, Date.now() - pipelineStartedAt),
    resultCount: activeSources.length,
  });

  // Pre-emit pending/running states for parallel lanes
  const ragStepId = 'step-rag';
  if (embeddedSources.length > 0 || Boolean(docIdSet)) {
    upsertAgentStep({
      id: ragStepId,
      kind: 'rag',
      label: 'Knowledge base RAG',
      detail: `Searching ${embeddedSources.length || dataSources.length} document store${(embeddedSources.length || dataSources.length) === 1 ? '' : 's'}`,
      status: 'running',
    });
  } else {
    upsertAgentStep({
      id: ragStepId,
      kind: 'rag',
      label: 'Knowledge base RAG',
      detail: 'No embedded document stores selected',
      status: 'skipped',
    });
  }

  for (const src of apiSources) {
    const stepId = `step-api-${src.id}`;
    if (!hasSourceAccess(user, src)) {
      upsertAgentStep({
        id: stepId,
        kind: 'api',
        sourceId: src.id,
        label: src.name,
        detail: `Skipped · requires higher access scope (${src.scope})`,
        status: 'skipped',
      });
    } else if (!src.apiConfig) {
      upsertAgentStep({
        id: stepId,
        kind: 'api',
        sourceId: src.id,
        label: src.name,
        detail: 'Skipped · connector endpoint not configured',
        status: 'skipped',
      });
    } else if (!shouldTriggerApiConnector(src, prompt)) {
      upsertAgentStep({
        id: stepId,
        kind: 'api',
        sourceId: src.id,
        label: src.name,
        detail: 'Auto-mode skipped (query did not match keywords)',
        status: 'skipped',
      });
    } else {
      upsertAgentStep({
        id: stepId,
        kind: 'api',
        sourceId: src.id,
        label: src.name,
        detail: `${src.apiConfig.method} ${src.apiConfig.endpointPath || '/'}`,
        status: 'running',
      });
    }
  }

  const runRagLane = async (): Promise<
    Array<{
      src: DataSource;
      doc: DataSourceDocument;
      keywordHits: number;
      semanticScore: number;
      combinedScore: number;
    }>
  > => {
    if (embeddedSources.length === 0 && !docIdSet) {
      return [];
    }
    const ragStart = Date.now();
    let queryEmbedding: number[] | undefined;
    if (useLiveGemini && embeddedSources.length > 0) {
      const unembedded: Array<{ doc: DataSourceDocument; text: string }> = [];
      for (const src of embeddedSources) {
        for (const doc of src.documents) {
          if (!doc.embedding || doc.embedding.length === 0) {
            unembedded.push({
              doc,
              text: `${src.name} — ${doc.title} (${doc.section}): ${doc.excerpt}`,
            });
          }
          if (unembedded.length >= 12) break;
        }
        if (unembedded.length >= 12) break;
      }

      const textsToEmbed = [prompt.trim(), ...unembedded.map((item) => item.text)];
      const embeddings = await embedTexts(textsToEmbed);
      queryEmbedding = embeddings[0];
      let cachedNewEmbeddings = false;
      for (let i = 0; i < unembedded.length; i++) {
        const vec = embeddings[i + 1];
        if (vec) {
          unembedded[i].doc.embedding = vec;
          cachedNewEmbeddings = true;
        }
      }
      if (cachedNewEmbeddings) {
        persistState();
      }
    }

    const queryTerms = prompt
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2);

    const candidateDocs = (docIdSet ? dataSources.filter((s) => s.type !== 'api') : embeddedSources).flatMap((src) =>
      src.documents
        .filter((doc) => (docIdSet ? docIdSet.has(doc.id) : true))
        .map((doc) => {
          const haystack = `${src.name} ${doc.title} ${doc.section} ${doc.folderPath || ''} ${doc.fileName || ''} ${doc.excerpt}`.toLowerCase();
          const keywordHits = queryTerms.reduce(
            (acc, term) => (haystack.includes(term) ? acc + 1 : acc),
            0
          );
          const keywordScore = queryTerms.length > 0 ? keywordHits / queryTerms.length : 0;
          const semanticScore =
            queryEmbedding && doc.embedding ? Math.max(0, cosineSimilarity(queryEmbedding, doc.embedding)) : 0;
          const combinedScore =
            queryEmbedding && doc.embedding
              ? semanticScore * 0.72 + Math.min(1, keywordScore) * 0.28
              : keywordScore;
          return { src, doc, keywordHits, semanticScore, combinedScore };
        })
    );

    const matched = candidateDocs
      .filter((item) => Boolean(docIdSet) || item.keywordHits > 0 || item.semanticScore >= 0.45)
      .sort((a, b) => b.combinedScore - a.combinedScore)
      .slice(0, 4);

    upsertAgentStep({
      id: ragStepId,
      kind: 'rag',
      label: 'Knowledge base RAG',
      detail:
        matched.length > 0
          ? `Matched ${matched.length} passage${matched.length === 1 ? '' : 's'} across indexed docs`
          : `Searched ${embeddedSources.length} store${embeddedSources.length === 1 ? '' : 's'} · 0 exact hits`,
      status: 'completed',
      latencyMs: Math.max(12, Date.now() - ragStart),
      resultCount: matched.length,
    });
    return matched;
  };

  interface LiveApiMatch {
    src: DataSource;
    result: ApiExecutionResult;
  }

  const eligibleApiSources = apiSources.filter(
    (src) => src.apiConfig && hasSourceAccess(user, src) && shouldTriggerApiConnector(src, prompt)
  );

  const runSingleApiLane = async (src: DataSource): Promise<LiveApiMatch | null> => {
    const stepId = `step-api-${src.id}`;
    if (!src.apiConfig) return null;
    const secretConfig = getApiConnectorSecret(src.id);
    const result = await runApiRequest({
      config: {
        sourceId: src.id,
        baseUrl: src.apiConfig.baseUrl,
        endpointPath: src.apiConfig.endpointPath,
        method: src.apiConfig.method,
        queryTemplate: src.apiConfig.queryTemplate,
        bodyTemplate: src.apiConfig.bodyTemplate,
        responsePath: src.apiConfig.responsePath,
        authType: src.apiConfig.authType,
        authHeaderName: src.apiConfig.authHeaderName,
        timeoutMs: src.apiConfig.timeoutMs,
        cacheTtlSeconds: src.apiConfig.cacheTtlSeconds,
        maxPayloadChars: src.apiConfig.maxPayloadChars,
      },
      query: prompt.trim(),
      user,
      secretConfig,
      signal: abortController.signal,
    });

    if (result.ok) {
      upsertAgentStep({
        id: stepId,
        kind: 'api',
        sourceId: src.id,
        label: src.name,
        detail: result.cached
          ? `Served from cache · ${result.endpointLabel}`
          : `${result.endpointLabel}${typeof result.extractedCount === 'number' ? ` · ${result.extractedCount} items` : ''}`,
        status: 'completed',
        latencyMs: result.latencyMs,
        httpStatus: result.httpStatus,
        resultCount: result.extractedCount,
        cached: result.cached,
      });
      return { src, result };
    }

    upsertAgentStep({
      id: stepId,
      kind: 'api',
      sourceId: src.id,
      label: src.name,
      detail: result.endpointLabel,
      status: 'error',
      latencyMs: result.latencyMs,
      httpStatus: result.httpStatus,
      error: result.error || 'Upstream API call failed.',
    });
    return null;
  };

  // Execute RAG retrieval and ALL live API connector fetches concurrently!
  const [ragSettled, ...apiSettled] = await Promise.allSettled([
    runRagLane(),
    ...eligibleApiSources.map((src) => runSingleApiLane(src)),
  ]);

  const matchedDocs = ragSettled.status === 'fulfilled' ? ragSettled.value : [];
  if (ragSettled.status === 'rejected') {
    upsertAgentStep({
      id: ragStepId,
      kind: 'rag',
      label: 'Knowledge base RAG',
      status: 'error',
      error: ragSettled.reason instanceof Error ? ragSettled.reason.message : 'Retrieval error',
    });
  }

  const liveApiMatches: LiveApiMatch[] = [];
  for (const entry of apiSettled) {
    if (entry.status === 'fulfilled' && entry.value) {
      liveApiMatches.push(entry.value);
    }
  }

  if (eligibleApiSources.length > 0) {
    auditLogs.unshift({
      id: createId('aud'),
      actorId: user.id,
      actorName: user.name,
      action: 'agent.api_invoked',
      targetUserId: eligibleApiSources.map((s) => s.id).join(','),
      targetUserName: `${eligibleApiSources.length} API connector${eligibleApiSources.length === 1 ? '' : 's'}`,
      details: `Parallel fetch: ${liveApiMatches.length}/${eligibleApiSources.length} succeeded (${eligibleApiSources.map((s) => s.name).join(', ')}).`,
      createdAt: new Date().toISOString(),
    });
    if (auditLogs.length > 250) auditLogs.length = 250;
  }

  const synthesisStepId = 'step-synthesis';
  const synthesisStart = Date.now();
  upsertAgentStep({
    id: synthesisStepId,
    kind: 'synthesis',
    label: 'Answer synthesis',
    detail: `Merging ${matchedDocs.length} doc passage${matchedDocs.length === 1 ? '' : 's'} + ${liveApiMatches.length} live API payload${liveApiMatches.length === 1 ? '' : 's'}`,
    status: 'running',
  });

  const docContextBlock =
    embeddedSources.length === 0
      ? ''
      : matchedDocs.length > 0
        ? matchedDocs
            .map(
              ({ src, doc }, idx) =>
                `[${idx + 1}] Source: ${src.name} (${src.type}) | Document: "${doc.title}" (${doc.section})\nExcerpt: ${doc.excerpt}`
            )
            .join('\n\n')
        : embeddedSources
            .map(
              (src) =>
                `SOURCE [${src.id}] (${src.name} · ${src.type}):\n` +
                src.documents
                  .slice(0, 3)
                  .map((d) => `- "${d.title}" (${d.section}): ${d.excerpt}`)
                  .join('\n')
            )
            .join('\n\n');

  const apiContextBlock =
    liveApiMatches.length > 0
      ? liveApiMatches
          .map(
            ({ src, result }, idx) =>
              `[${matchedDocs.length + idx + 1}] LIVE API CONNECTOR: ${src.name} (${src.apiConfig?.method || 'GET'} ${result.endpointLabel}, HTTP ${result.httpStatus ?? 200}, ${result.latencyMs}ms${result.cached ? ', cached' : ''})\nFetched at: ${result.fetchedAt}\nLive JSON Data:\n${result.payloadText}`
          )
          .join('\n\n')
      : '';

  const contextBlock =
    activeSources.length === 0
      ? 'No enterprise data sources are currently selected. Answer clearly using general knowledge and explicitly note that no internal data sources were queried.'
      : [docContextBlock, apiContextBlock].filter(Boolean).join('\n\n---\n\n') ||
        'No matching passages or live API payloads were returned.';

  const historyMessages = conv.messages.slice(-8).map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content }],
  }));

  const styleDirective =
    responseStyle === 'concise'
      ? 'Style: Be ultra-concise and executive-ready. Prefer short bullet points and highlight key numbers or rules immediately.'
      : responseStyle === 'technical'
        ? 'Style: Provide deep technical precision, protocol details, edge cases, exact field names, and code/config snippets when applicable.'
        : 'Style: Balanced, well-structured paragraphs and bullet lists that are easy to scan.';

  const totalCitationSources = matchedDocs.length + liveApiMatches.length;
  const citationRule =
    totalCitationSources > 0
      ? 'When referencing a fact from the numbered sources or live API connectors below, cite it inline using bracketed numbers like [1] or [2] matching the exact source numbers provided.'
      : 'Do NOT invent bracketed citations or claim an internal source verified a fact if it is not present in the context below.';

  const systemInstruction = `You are Kestrel, a precise enterprise AI assistant.
${styleDirective}
Use ONLY the provided internal data sources and live API connector payloads when answering questions about internal policies, architecture, RBAC, analytics, design guidelines, or live external systems.
${citationRule}
If the user asks a general question unrelated to the selected sources, answer accurately and note when no internal source applies.

SELECTED DATA SOURCES & LIVE API CONTEXT:
${contextBlock}`;

  let fullText = '';
  let resolvedMatchedDocs = matchedDocs.map(({ src, doc }) => ({ src, doc }));
  let demoFollowUps: string[] | null = null;

  try {
    let usedLiveStream = false;

    if (useLiveGemini) {
      const modelAttempts = [
        { model: 'gemini-4-hydrogen', delayBeforeMs: 0 },
        { model: 'gemini-3.1-flash-lite', delayBeforeMs: 400 },
      ];
      let lastError: unknown = null;

      for (let i = 0; i < modelAttempts.length; i++) {
        if (abortController.signal.aborted) break;
        const attempt = modelAttempts[i];
        if (attempt.delayBeforeMs > 0) {
          await sleepWithSignal(attempt.delayBeforeMs, abortController.signal);
        }

        try {
          const stream = await ai.models.generateContentStream({
            model: attempt.model,
            contents: historyMessages,
            config: { systemInstruction },
          });

          for await (const chunk of stream) {
            if (abortController.signal.aborted) break;
            const text = chunk.text || '';
            if (text) {
              fullText += text;
              sendEvent('chunk', { text });
            }
          }
          lastError = null;
          usedLiveStream = fullText.trim().length > 0;
          break;
        } catch (attemptErr) {
          lastError = attemptErr;
          if (
            fullText.length > 0 ||
            abortController.signal.aborted ||
            !isTransientGeminiError(attemptErr)
          ) {
            break;
          }
        }
      }

      if (!usedLiveStream && lastError && !isTransientGeminiError(lastError)) {
        throw lastError;
      }
    }

    // Grounded Demo Q&A Mode (also merges REAL live API connector payloads directly into the response!)
    if (!usedLiveStream && !abortController.signal.aborted) {
      let answerText = '';
      if (embeddedSources.length > 0 || Boolean(docIdSet)) {
        const demo = buildDemoGroundedResponse({
          prompt: prompt.trim(),
          activeSources: embeddedSources,
          allSources: dataSources.filter((s) => s.type !== 'api'),
          selectedDocIds,
          responseStyle: responseStyle || 'balanced',
        });

        if (demo.matchedDocs.length > 0) {
          resolvedMatchedDocs = demo.matchedDocs;
        }
        demoFollowUps = demo.followUpSuggestions;
        answerText = demo.answerText;
      }

      if (liveApiMatches.length > 0) {
        const docOffset = resolvedMatchedDocs.length;
        const liveSections = liveApiMatches.map(({ src, result }, idx) => {
          const citNum = docOffset + idx + 1;
          const badge = `${result.httpStatus ?? 200} OK · ${result.latencyMs} ms${result.cached ? ' · cached' : ''}`;
          const preview = (result.payloadPreview || result.payloadText || '').trim();
          return `### ${src.name} [${citNum}]\n*Live \`${src.apiConfig?.method || 'GET'}\` \`${result.endpointLabel}\` — ${badge}*\n\n\`\`\`json\n${preview}\n\`\`\``;
        });

        const failedSteps = agentTrace.filter((s) => s.kind === 'api' && s.status === 'error');
        const failureNote =
          failedSteps.length > 0
            ? `\n\n> **Partial connector notice:** ${failedSteps
                .map((s) => `**${s.label}** returned an error (${s.error || 'request failed'})`)
                .join('; ')}.`
            : '';

        if (answerText.trim()) {
          answerText = `${answerText.trim()}\n\n---\n\n## Live API Data\n\n${liveSections.join('\n\n')}${failureNote}`;
        } else {
          answerText = `## Live API Response\n\nFetched live data in parallel from **${liveApiMatches.length}** active API connector${liveApiMatches.length === 1 ? '' : 's'} (no embeddings required).\n\n${liveSections.join('\n\n')}${failureNote}`;
          demoFollowUps = [
            `Summarize the key fields from ${liveApiMatches[0].src.name}`,
            `Compare this live payload with our architecture notes`,
            `Highlight any anomalies or missing fields in the API response`,
          ];
        }
      } else if (!answerText.trim()) {
        const failedSteps = agentTrace.filter((s) => s.kind === 'api' && s.status === 'error');
        if (failedSteps.length > 0) {
          answerText = `I attempted to fetch live data from ${failedSteps
            .map((s) => `**${s.label}**`)
            .join(', ')}, but the request could not be completed:\n\n${failedSteps
            .map((s) => `- **${s.label}**: ${s.error || 'Upstream API error'}`)
            .join('\n')}\n\nCheck the connector endpoint configuration in **Administration → Data Sources** or select an indexed knowledge base alongside it.`;
        } else {
          answerText =
            'All selected API connectors were skipped in auto-mode because this question did not match their configured trigger keywords. Try mentioning the connector topic or switch its trigger mode to **Always run when selected**.';
        }
      }

      const tokens = answerText.match(/\S+\s*/g) || [answerText];
      const chunkSize = Math.max(2, Math.ceil(tokens.length / 28));
      for (let i = 0; i < tokens.length; i += chunkSize) {
        if (abortController.signal.aborted) break;
        const slice = tokens.slice(i, i + chunkSize).join('');
        fullText += slice;
        sendEvent('chunk', { text: slice });
        await sleepWithSignal(38, abortController.signal);
      }
    }

    const docCitations: Citation[] = resolvedMatchedDocs.map(({ src, doc }) => ({
      id: createId('cit'),
      sourceId: src.id,
      sourceName: src.name,
      sourceType: src.type,
      documentTitle: doc.title,
      section: doc.section,
      excerpt: doc.excerpt,
      url: doc.url,
      citationType: 'document',
    }));

    const apiCitations: Citation[] = liveApiMatches.map(({ src, result }) => ({
      id: createId('cit'),
      sourceId: src.id,
      sourceName: src.name,
      sourceType: src.type,
      documentTitle: `${src.apiConfig?.method || 'GET'} ${result.endpointLabel}`,
      section: `Live API · HTTP ${result.httpStatus ?? 200} · ${result.latencyMs} ms${result.cached ? ' (cached)' : ''}`,
      excerpt: result.excerpt || result.payloadPreview || '',
      url: src.apiConfig?.baseUrl || `#api-${src.id}`,
      citationType: 'api',
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      fetchedAt: result.fetchedAt,
      endpointLabel: result.endpointLabel,
    }));

    const citations: Citation[] = [...docCitations, ...apiCitations];

    upsertAgentStep({
      id: synthesisStepId,
      kind: 'synthesis',
      label: 'Answer synthesis',
      detail: `Completed in ${Date.now() - pipelineStartedAt} ms · ${citations.length} citation${citations.length === 1 ? '' : 's'}`,
      status: 'completed',
      latencyMs: Math.max(10, Date.now() - synthesisStart),
      resultCount: citations.length,
    });

    const estimatedTokens = Math.max(
      48,
      Math.round((prompt.length + fullText.length) / 3.8)
    );
    recordTokenUsage(
      activeSources.map((s) => s.id),
      estimatedTokens
    );
    recordUserQueryUsage(user.id, estimatedTokens);
    recordTelemetryTokens(estimatedTokens);

    const followUpSuggestions =
      demoFollowUps ||
      (await generateFollowUpSuggestions(
        prompt,
        fullText,
        activeSources.map((s) => s.name)
      ));

    const assistantMsg: ChatMessage = {
      id: createId('msg'),
      conversationId: conv.id,
      role: 'assistant',
      content: fullText.trim() || 'Response cancelled before completion.',
      createdAt: new Date().toISOString(),
      citations: citations.length > 0 ? citations : undefined,
      agentTrace: agentTrace.length > 0 ? [...agentTrace] : undefined,
      followUpSuggestions,
      tokenCount: estimatedTokens,
    };

    conv.messages.push(assistantMsg);
    conv.updatedAt = assistantMsg.createdAt;
    persistState();

    sendEvent('done', {
      conversationId: conv.id,
      message: assistantMsg,
      quotaUsage: getUserQuotaUsage(user),
    });
    res.end();
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || abortController.signal.aborted) {
      res.end();
      return;
    }
    upsertAgentStep({
      id: synthesisStepId,
      kind: 'synthesis',
      label: 'Answer synthesis',
      status: 'error',
      error: formatGeminiError(err),
    });
    sendEvent('error', {
      error: formatGeminiError(err),
    });
    res.end();
  }
});

// Side-by-side answer style comparison endpoint (non-mutating)
app.post('/api/chat/compare', requireAuth, async (req, res) => {
  const { prompt, selectedSourceIds, selectedDocIds, targetStyle } = req.body as {
    prompt?: string;
    selectedSourceIds?: string[];
    selectedDocIds?: string[];
    targetStyle?: ResponseStyle;
  };

  if (!prompt || !prompt.trim()) {
    res.status(400).json({ error: 'Prompt is required for comparison.' });
    return;
  }

  const style: ResponseStyle =
    targetStyle === 'concise' || targetStyle === 'technical' ? targetStyle : 'balanced';
  const activeSources = Array.isArray(selectedSourceIds)
    ? dataSources.filter((s) => selectedSourceIds.includes(s.id) && s.status !== 'paused')
    : dataSources.filter((s) => s.status !== 'paused');

  const demo = buildDemoGroundedResponse({
    prompt: prompt.trim(),
    activeSources,
    allSources: dataSources,
    selectedDocIds,
    responseStyle: style,
  });

  const citations: Citation[] = demo.matchedDocs.map(({ src, doc }) => ({
    id: createId('cit'),
    sourceId: src.id,
    sourceName: src.name,
    sourceType: src.type,
    documentTitle: doc.title,
    section: doc.section,
    excerpt: doc.excerpt,
    url: doc.url,
  }));

  const compareTokens = Math.max(42, Math.round((prompt.length + demo.answerText.length) / 3.8));
  recordTelemetryTokens(compareTokens);

  res.json({
    style,
    content: demo.answerText,
    citations,
    tokenCount: compareTokens,
  });
});

// --- Feedback submission ---
app.post('/api/feedback', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const { conversationId, messageId, rating, comment } = req.body as {
    conversationId?: string;
    messageId?: string;
    rating?: FeedbackRating;
    comment?: string;
  };

  if (!conversationId || !messageId || (rating !== 'helpful' && rating !== 'not_helpful')) {
    res.status(400).json({ error: 'Invalid feedback payload.' });
    return;
  }

  const conv = conversations.find((c) => c.id === conversationId && c.userId === user.id);
  const msg = conv?.messages.find((m) => m.id === messageId && m.role === 'assistant');
  if (!conv || !msg) {
    res.status(404).json({ error: 'Target AI answer not found.' });
    return;
  }

  const nowIso = new Date().toISOString();
  msg.feedback = {
    rating,
    comment: comment?.trim() || undefined,
    submittedAt: nowIso,
  };

  const msgIndex = conv.messages.findIndex((m) => m.id === messageId);
  const previousUserMsg =
    msgIndex > 0 ? conv.messages[msgIndex - 1] : undefined;

  const existingIdx = feedbackRecords.findIndex((f) => f.messageId === messageId);
  const record: FeedbackRecord = {
    id: existingIdx !== -1 ? feedbackRecords[existingIdx].id : createId('fb'),
    messageId,
    conversationId: conv.id,
    conversationTitle: conv.title,
    userId: user.id,
    userName: user.name,
    rating,
    comment: comment?.trim() || '',
    sourceNames:
      msg.citations && msg.citations.length > 0
        ? Array.from(new Set(msg.citations.map((c) => c.sourceName)))
        : ['General Assistant'],
    questionExcerpt: previousUserMsg?.content.slice(0, 180) || 'Conversation follow-up',
    answerExcerpt: msg.content.slice(0, 220),
    reviewStatus: rating === 'not_helpful' ? 'pending' : 'reviewed',
    createdAt: nowIso,
  };

  if (existingIdx !== -1) {
    feedbackRecords[existingIdx] = record;
  } else {
    feedbackRecords.unshift(record);
  }

  // Notify admins in real time when negative feedback is logged
  if (rating === 'not_helpful') {
    const alertNotif: NotificationRecord = {
      id: createId('notif'),
      title: 'New negative answer feedback',
      message: `${user.name} flagged an answer in "${conv.title}".`,
      audience: 'admins',
      severity: 'warning',
      status: 'sent',
      createdAt: nowIso,
      sentAt: nowIso,
      createdBy: 'Feedback Triage',
      readByUserIds: [],
    };
    notifications.unshift(alertNotif);
    broadcastNotification(alertNotif);
  }

  persistState();
  res.json({ feedback: msg.feedback, record });
});

// --- Notifications (User Inbox + Read Status) ---
app.get('/api/notifications', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const userNotifications: ClientNotification[] = notifications
    .filter((n) => n.status === 'sent' && isUserEligibleForAudience(user, n.audience))
    .sort(
      (a, b) =>
        new Date(b.sentAt || b.createdAt).getTime() -
        new Date(a.sentAt || a.createdAt).getTime()
    )
    .map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      audience: n.audience,
      severity: n.severity,
      createdAt: n.sentAt || n.createdAt,
      read: n.readByUserIds.includes(user.id),
    }));

  res.json({ notifications: userNotifications });
});

app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  const notif = notifications.find((n) => n.id === req.params.id);
  if (!notif) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  if (!notif.readByUserIds.includes(user.id)) {
    notif.readByUserIds.push(user.id);
    persistState();
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  const user = (req as express.Request & { currentUser: User }).currentUser;
  let changed = false;
  for (const n of notifications) {
    if (
      n.status === 'sent' &&
      isUserEligibleForAudience(user, n.audience) &&
      !n.readByUserIds.includes(user.id)
    ) {
      n.readByUserIds.push(user.id);
      changed = true;
    }
  }
  if (changed) persistState();
  res.json({ ok: true });
});

// --- Admin Endpoints (Server-Side RBAC Enforced) ---
app.get('/api/admin/analytics', requirePermission('admin:dashboard'), (req, res) => {
  const rangeParam = String(req.query.range || '30d');
  const range: DateRangePreset =
    rangeParam === '7d' || rangeParam === '90d' ? rangeParam : '30d';
  res.json(buildAnalytics(range));
});

app.get('/api/admin/realtime-telemetry', requirePermission('admin:dashboard'), (_req, res) => {
  res.json({
    history: realtimeTelemetryHistory,
    activeSockets: wsClients.size,
    cumulativeTokens: cumulativeTelemetryTokens,
    cumulativeWsMessages: cumulativeTelemetryWsMessages,
    sampleIntervalMs: TELEMETRY_INTERVAL_MS,
  });
});

app.get('/api/admin/users', requirePermission('admin:users'), (_req, res) => {
  res.json({ users, auditLogs: auditLogs.slice(0, 30) });
});

app.post('/api/admin/users', requirePermission('admin:users'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const { name, email, role, title, password } = req.body as {
    name?: string;
    email?: string;
    role?: UserRole;
    title?: string;
    password?: string;
  };
  if (!name?.trim() || !email?.trim() || !role || !ROLE_PERMISSIONS[role]) {
    res.status(400).json({ error: 'Name, valid email, and role are required.' });
    return;
  }
  if (password && password.length < 6) {
    res.status(400).json({ error: 'Initial password must be at least 6 characters.' });
    return;
  }
  if (users.some((u) => u.email.toLowerCase() === email.trim().toLowerCase())) {
    res.status(409).json({ error: 'A user with this email already exists.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const newUser: User = {
    id: createId('usr'),
    name: name.trim(),
    email: email.trim().toLowerCase(),
    role,
    status: 'active',
    title: title?.trim() || 'Team Member',
    avatarUrl: '',
    lastActiveAt: nowIso,
    createdAt: nowIso,
    permissions: ROLE_PERMISSIONS[role],
  };
  users.unshift(newUser);
  setUserPassword(newUser.id, password?.trim() ? password : 'Kestrel@2026');
  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'user.created',
    targetUserId: newUser.id,
    targetUserName: newUser.name,
    details: `Created account with role ${role}.`,
    createdAt: nowIso,
  });
  persistState();
  res.status(201).json({ user: newUser });
});

app.patch('/api/admin/users/:id', requirePermission('admin:users'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const target = users.find((u) => u.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const { name, title, role, status, newPassword } = req.body as {
    name?: string;
    title?: string;
    role?: UserRole;
    status?: UserStatus;
    newPassword?: string;
  };

  if (typeof newPassword === 'string' && newPassword.trim() && newPassword.trim().length < 6) {
    res.status(400).json({ error: 'Reset password must be at least 6 characters.' });
    return;
  }

  const changes: string[] = [];
  if (typeof name === 'string' && name.trim() && name.trim() !== target.name) {
    target.name = name.trim();
    changes.push(`name -> ${target.name}`);
  }
  if (typeof title === 'string' && title.trim() && title.trim() !== target.title) {
    target.title = title.trim();
    changes.push(`title -> ${target.title}`);
  }
  if (role && ROLE_PERMISSIONS[role] && role !== target.role) {
    changes.push(`role ${target.role} -> ${role}`);
    target.role = role;
    target.permissions = ROLE_PERMISSIONS[role];
  }
  if (status && ['active', 'inactive', 'invited'].includes(status) && status !== target.status) {
    changes.push(`status ${target.status} -> ${status}`);
    target.status = status;
  }
  if (typeof newPassword === 'string' && newPassword.trim()) {
    setUserPassword(target.id, newPassword.trim());
    changes.push('password reset');
  }

  if (changes.length > 0) {
    auditLogs.unshift({
      id: createId('aud'),
      actorId: actor.id,
      actorName: actor.name,
      action: 'user.updated',
      targetUserId: target.id,
      targetUserName: target.name,
      details: changes.join('; '),
      createdAt: new Date().toISOString(),
    });
    persistState();
  }

  res.json({ user: target, auditLogs: auditLogs.slice(0, 30) });
});

// Admin Role Quotas
app.get('/api/admin/quotas', requirePermission('admin:users'), (_req, res) => {
  res.json({ roleQuotas });
});

app.patch('/api/admin/quotas', requirePermission('admin:users'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const incoming = req.body?.roleQuotas as Partial<Record<UserRole, Partial<RoleQuota>>> | undefined;
  if (!incoming || typeof incoming !== 'object') {
    res.status(400).json({ error: 'roleQuotas payload is required.' });
    return;
  }

  const updatedSummary: string[] = [];
  (['member', 'analyst', 'admin'] as UserRole[]).forEach((role) => {
    const patch = incoming[role];
    if (!patch) return;
    if (typeof patch.dailyTokenLimit === 'number' && patch.dailyTokenLimit >= 1000) {
      roleQuotas[role].dailyTokenLimit = Math.round(patch.dailyTokenLimit);
      updatedSummary.push(`${role} tokens=${roleQuotas[role].dailyTokenLimit}`);
    }
    if (typeof patch.dailyRequestLimit === 'number' && patch.dailyRequestLimit >= 5) {
      roleQuotas[role].dailyRequestLimit = Math.round(patch.dailyRequestLimit);
      updatedSummary.push(`${role} requests=${roleQuotas[role].dailyRequestLimit}`);
    }
  });

  if (updatedSummary.length > 0) {
    auditLogs.unshift({
      id: createId('aud'),
      actorId: actor.id,
      actorName: actor.name,
      action: 'quotas.updated',
      targetUserId: 'role-quotas',
      targetUserName: 'Role Daily Quotas',
      details: updatedSummary.join(', '),
      createdAt: new Date().toISOString(),
    });
    persistState();
  }

  res.json({ roleQuotas, auditLogs: auditLogs.slice(0, 30) });
});

// Admin Data Sources
app.get('/api/admin/sources', requirePermission('admin:sources'), (_req, res) => {
  res.json({ sources: dataSources.map((src) => sanitizeDataSource(src)) });
});

app.post('/api/admin/sources', requirePermission('admin:sources'), (req, res) => {
  const { name, type, scope, syncSchedule, description } = req.body as {
    name?: string;
    type?: DataSourceType;
    scope?: DataSource['scope'];
    syncSchedule?: string;
    description?: string;
  };
  if (!name?.trim() || !type) {
    res.status(400).json({ error: 'Source name and type are required.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const created: DataSource = {
    id: createId('src'),
    name: name.trim(),
    type,
    status: 'synced',
    scope: scope || 'organization',
    syncSchedule: syncSchedule?.trim() || 'Every 4 hours',
    documentCount: 1,
    lastSyncAt: nowIso,
    description:
      description?.trim() || 'Connected enterprise knowledge source indexed for retrieval.',
    documents: [
      {
        id: createId('doc'),
        title: `${name.trim()} Overview`,
        section: 'Section 1.0 · Indexed Summary',
        updatedAt: nowIso,
        excerpt: `${description?.trim() || name.trim()} has been indexed and is ready for grounded retrieval.`,
        url: `#source-${Date.now()}`,
      },
    ],
  };
  dataSources.unshift(created);
  persistState();
  res.status(201).json({ source: sanitizeDataSource(created) });
});

app.post('/api/admin/sources/:id/documents', requirePermission('admin:sources'), async (req, res) => {
  const src = dataSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Data source not found' });
    return;
  }

  const { title, section, folderPath, fileName, content, chunkSize } = req.body as {
    title?: string;
    section?: string;
    folderPath?: string;
    fileName?: string;
    content?: string;
    chunkSize?: number;
  };

  if (!title?.trim() || !content?.trim()) {
    res.status(400).json({ error: 'Document title and content are required.' });
    return;
  }

  const resolvedChunkSize = Math.min(1200, Math.max(280, Number(chunkSize) || 680));
  const chunks = chunkDocumentText(content, resolvedChunkSize, 90).slice(0, 24);
  if (chunks.length === 0) {
    res.status(400).json({ error: 'Document content produced no indexable chunks.' });
    return;
  }

  const cleanTitle = title.trim();
  const cleanFolder = (folderPath || 'uploaded')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/') || 'uploaded';
  const rawSlug = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'document';
  const baseFileName = fileName?.trim() || `${rawSlug}.md`;
  const extMatch = baseFileName.match(/\.([a-z0-9]+)$/i);
  const fileType = extMatch ? extMatch[1].toLowerCase() : 'md';
  const baseSection = section?.trim() || `${cleanFolder}/${baseFileName}`;
  const embeddings = await embedTexts(
    chunks.map((chunk, i) => `${src.name} (${cleanFolder}/${baseFileName}) — ${cleanTitle} (Part ${i + 1}): ${chunk}`)
  );

  const nowIso = new Date().toISOString();
  const newDocs: DataSourceDocument[] = chunks.map((chunk, idx) => ({
    id: createId('doc'),
    title: chunks.length > 1 ? `${cleanTitle} (Part ${idx + 1}/${chunks.length})` : cleanTitle,
    section: `${baseSection}${chunks.length > 1 ? ` · Chunk ${idx + 1}` : ''}`,
    folderPath: cleanFolder,
    fileName:
      chunks.length > 1
        ? baseFileName.replace(/(\.[^.]+)?$/, `-part-${idx + 1}$1`)
        : baseFileName,
    fileType,
    sizeBytes: Math.max(512, Buffer.byteLength(chunk, 'utf8')),
    updatedAt: nowIso,
    excerpt: chunk,
    url: `#${src.id}-${Date.now()}-${idx + 1}`,
    embedding: embeddings[idx],
  }));

  src.documents.unshift(...newDocs);
  src.documentCount += newDocs.length;
  src.lastSyncAt = nowIso;
  src.status = 'synced';
  persistState();

  res.status(201).json({
    source: sanitizeDataSource(src),
    addedChunks: newDocs.length,
  });
});

app.delete('/api/admin/sources/:id/documents/:docId', requirePermission('admin:sources'), (req, res) => {
  const src = dataSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Data source not found' });
    return;
  }
  const idx = src.documents.findIndex((d) => d.id === req.params.docId);
  if (idx === -1) {
    res.status(404).json({ error: 'Document file not found in source' });
    return;
  }
  src.documents.splice(idx, 1);
  src.documentCount = Math.max(src.documents.length, src.documentCount - 1);
  persistState();
  res.json({ source: sanitizeDataSource(src) });
});

app.patch('/api/admin/sources/:id', requirePermission('admin:sources'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const src = dataSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Data source not found' });
    return;
  }

  const { name, scope, syncSchedule, description } = req.body as {
    name?: string;
    scope?: DataSource['scope'];
    syncSchedule?: string;
    description?: string;
  };

  if (typeof name === 'string') {
    const trimmed = name.trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Source name cannot be empty.' });
      return;
    }
    src.name = trimmed.slice(0, 120);
  }
  if (scope && ['organization', 'engineering', 'product', 'security'].includes(scope)) {
    src.scope = scope;
  }
  if (typeof syncSchedule === 'string' && syncSchedule.trim()) {
    src.syncSchedule = syncSchedule.trim().slice(0, 60);
  }
  if (typeof description === 'string') {
    src.description = description.trim().slice(0, 400);
  }

  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'source.updated',
    targetUserId: src.id,
    targetUserName: src.name,
    details: `Updated metadata (${src.scope}, ${src.syncSchedule}).`,
    createdAt: new Date().toISOString(),
  });
  persistState();
  res.json({ source: sanitizeDataSource(src) });
});

// Test a draft or existing REST API connector endpoint without exposing stored secrets
app.post('/api/admin/sources/test-api', requirePermission('admin:sources'), async (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const body = (req.body || {}) as Record<string, unknown>;
  const sourceId = typeof body.sourceId === 'string' && body.sourceId.trim() ? body.sourceId.trim() : undefined;
  const existingSource = sourceId ? dataSources.find((s) => s.id === sourceId && s.type === 'api') : undefined;

  const normalized = normalizeApiConfigInput(body, existingSource?.apiConfig);
  if (!normalized.ok) {
    res.status(400).json({ ok: false, error: normalized.error });
    return;
  }

  const storedSecret = sourceId ? getApiConnectorSecret(sourceId) : undefined;
  const incomingSecret = typeof body.authSecret === 'string' ? body.authSecret.trim() : '';
  const clearSecret = body.clearSecret === true;

  const incomingHeaders: Record<string, string> = {};
  if (body.customHeaders && typeof body.customHeaders === 'object') {
    for (const [k, v] of Object.entries(body.customHeaders as Record<string, unknown>)) {
      const safeName = sanitizeHeaderName(k);
      const safeVal = sanitizeHeaderValue(String(v ?? ''));
      if (safeName && safeVal) incomingHeaders[safeName] = safeVal;
    }
  }

  const effectiveSecret = {
    authSecret: clearSecret
      ? undefined
      : incomingSecret
        ? incomingSecret
        : storedSecret?.authSecret,
    customHeaders:
      Object.keys(incomingHeaders).length > 0
        ? { ...(storedSecret?.customHeaders || {}), ...incomingHeaders }
        : storedSecret?.customHeaders,
  };

  const sampleQuery = typeof body.sampleQuery === 'string' ? body.sampleQuery.trim() : 'status';
  const result = await runApiRequest({
    config: {
      sourceId,
      baseUrl: normalized.config.baseUrl,
      endpointPath: normalized.config.endpointPath,
      method: normalized.config.method,
      queryTemplate: normalized.config.queryTemplate,
      bodyTemplate: normalized.config.bodyTemplate,
      responsePath: normalized.config.responsePath,
      authType: normalized.config.authType,
      authHeaderName: normalized.config.authHeaderName,
      timeoutMs: normalized.config.timeoutMs,
      cacheTtlSeconds: 0,
      maxPayloadChars: normalized.config.maxPayloadChars,
    },
    query: sampleQuery,
    user: actor,
    secretConfig: effectiveSecret,
    bypassCache: true,
  });

  if (existingSource?.apiConfig) {
    existingSource.apiConfig.lastTestStatus = result.httpStatus ?? null;
    existingSource.apiConfig.lastTestLatencyMs = result.latencyMs;
    existingSource.apiConfig.lastTestedAt = result.fetchedAt;
    existingSource.status = result.ok ? 'synced' : 'error';
    existingSource.errorMessage = result.ok ? undefined : result.error;
    persistState();
  }

  res.status(result.ok ? 200 : 200).json({
    ok: result.ok,
    httpStatus: result.httpStatus,
    latencyMs: result.latencyMs,
    contentType: result.contentType,
    endpointLabel: result.endpointLabel,
    extractedCount: result.extractedCount,
    payloadPreview: result.payloadPreview,
    error: result.error,
  });
});

// Create a live REST API connector as an active RAG knowledge source (no embeddings)
app.post('/api/admin/sources/api', requirePermission('admin:sources'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const body = (req.body || {}) as Record<string, unknown>;
  const name = String(body.name ?? '').trim();
  if (!name) {
    res.status(400).json({ error: 'Connector name is required.' });
    return;
  }

  const normalized = normalizeApiConfigInput(body);
  if (!normalized.ok) {
    res.status(400).json({ error: normalized.error });
    return;
  }

  const rawScope = String(body.scope ?? 'organization');
  const scope: DataSource['scope'] = ['organization', 'engineering', 'product', 'security'].includes(rawScope)
    ? (rawScope as DataSource['scope'])
    : 'organization';

  const description = String(body.description ?? '').trim().slice(0, 400);
  const authSecret = typeof body.authSecret === 'string' ? body.authSecret.trim() : '';

  const customHeaders: Record<string, string> = {};
  if (body.customHeaders && typeof body.customHeaders === 'object') {
    for (const [k, v] of Object.entries(body.customHeaders as Record<string, unknown>)) {
      const safeName = sanitizeHeaderName(k);
      const safeVal = sanitizeHeaderValue(String(v ?? ''));
      if (safeName && safeVal) customHeaders[safeName] = safeVal;
    }
  }

  const nowIso = new Date().toISOString();
  const id = createId('api');

  setApiConnectorSecret(id, {
    authSecret: authSecret || undefined,
    customHeaders: Object.keys(customHeaders).length > 0 ? customHeaders : undefined,
  });

  const lastTestStatus = typeof body.lastTestStatus === 'number' ? body.lastTestStatus : null;
  const lastTestLatencyMs = typeof body.lastTestLatencyMs === 'number' ? body.lastTestLatencyMs : null;

  const created: DataSource = {
    id,
    name: name.slice(0, 120),
    type: 'api',
    status: 'synced',
    scope,
    syncSchedule: 'Real-time · per query',
    documentCount: 0,
    lastSyncAt: nowIso,
    description:
      description ||
      `Live ${normalized.config.method} API connector (${normalized.config.baseUrl}${normalized.config.endpointPath}).`,
    documents: [],
    apiConfig: {
      ...normalized.config,
      hasAuthSecret: Boolean(authSecret),
      customHeaderNames: Object.keys(customHeaders),
      lastTestStatus,
      lastTestLatencyMs,
      lastTestedAt: lastTestStatus ? nowIso : null,
    },
  };

  dataSources.unshift(created);
  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'source.api_created',
    targetUserId: created.id,
    targetUserName: created.name,
    details: `Registered live API connector (${created.apiConfig?.method} ${created.apiConfig?.baseUrl}${created.apiConfig?.endpointPath}, auth: ${created.apiConfig?.authType}).`,
    createdAt: nowIso,
  });
  persistState();
  res.status(201).json({ source: sanitizeDataSource(created) });
});

// Update an existing live REST API connector
app.patch('/api/admin/sources/:id/api', requirePermission('admin:sources'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const src = dataSources.find((s) => s.id === req.params.id && s.type === 'api');
  if (!src) {
    res.status(404).json({ error: 'API connector not found.' });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  if (typeof body.name === 'string') {
    const trimmed = body.name.trim();
    if (!trimmed) {
      res.status(400).json({ error: 'Connector name cannot be empty.' });
      return;
    }
    src.name = trimmed.slice(0, 120);
  }
  if (typeof body.scope === 'string' && ['organization', 'engineering', 'product', 'security'].includes(body.scope)) {
    src.scope = body.scope as DataSource['scope'];
  }
  if (typeof body.description === 'string') {
    src.description = body.description.trim().slice(0, 400);
  }
  if (typeof body.status === 'string' && ['synced', 'paused', 'error'].includes(body.status)) {
    src.status = body.status as DataSource['status'];
  }

  const normalized = normalizeApiConfigInput(body, src.apiConfig);
  if (!normalized.ok) {
    res.status(400).json({ error: normalized.error });
    return;
  }

  const existingSecret = getApiConnectorSecret(src.id);
  const clearSecret = body.clearSecret === true;
  const incomingSecret = typeof body.authSecret === 'string' ? body.authSecret.trim() : '';

  let nextHeaders = existingSecret?.customHeaders ? { ...existingSecret.customHeaders } : undefined;
  if (body.customHeaders && typeof body.customHeaders === 'object') {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.customHeaders as Record<string, unknown>)) {
      const safeName = sanitizeHeaderName(k);
      const safeVal = sanitizeHeaderValue(String(v ?? ''));
      if (safeName && safeVal) cleaned[safeName] = safeVal;
    }
    nextHeaders = Object.keys(cleaned).length > 0 ? cleaned : undefined;
  }

  const nextSecret = clearSecret
    ? undefined
    : incomingSecret
      ? incomingSecret
      : existingSecret?.authSecret;

  setApiConnectorSecret(src.id, {
    authSecret: nextSecret,
    customHeaders: nextHeaders,
  });

  src.apiConfig = {
    ...normalized.config,
    hasAuthSecret: Boolean(nextSecret),
    customHeaderNames: nextHeaders ? Object.keys(nextHeaders) : [],
    lastTestStatus: src.apiConfig?.lastTestStatus ?? null,
    lastTestLatencyMs: src.apiConfig?.lastTestLatencyMs ?? null,
    lastTestedAt: src.apiConfig?.lastTestedAt ?? null,
  };
  src.lastSyncAt = new Date().toISOString();

  clearApiConnectorCache(src.id);
  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'source.api_updated',
    targetUserId: src.id,
    targetUserName: src.name,
    details: `Updated API connector (${src.apiConfig.method} ${src.apiConfig.baseUrl}${src.apiConfig.endpointPath}, trigger: ${src.apiConfig.triggerMode}).`,
    createdAt: src.lastSyncAt,
  });
  persistState();
  res.json({ source: sanitizeDataSource(src) });
});

app.delete('/api/admin/sources/:id', requirePermission('admin:sources'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const idx = dataSources.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Data source not found' });
    return;
  }
  const [removed] = dataSources.splice(idx, 1);
  deleteApiConnectorSecret(removed.id);
  clearApiConnectorCache(removed.id);
  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'source.deleted',
    targetUserId: removed.id,
    targetUserName: removed.name,
    details:
      removed.type === 'api'
        ? `Removed live API connector and cleared stored credentials.`
        : `Removed data source and ${removed.documents.length} indexed file records.`,
    createdAt: new Date().toISOString(),
  });
  persistState();
  res.json({ deletedId: removed.id });
});

app.post('/api/admin/sources/reindex-all', requirePermission('admin:sources'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const nowIso = new Date().toISOString();
  const count = dataSources.length;

  for (const src of dataSources) {
    src.status = 'syncing';
    src.errorMessage = undefined;
  }

  auditLogs.unshift({
    id: createId('aud'),
    actorId: actor.id,
    actorName: actor.name,
    action: 'sources.reindex_all',
    targetUserId: 'all-sources',
    targetUserName: `${count} knowledge bases`,
    details: `Initiated full re-index across ${count} connected repositories.`,
    createdAt: nowIso,
  });
  persistState();
  res.json({ sources: dataSources.map((src) => sanitizeDataSource(src)), count });

  setTimeout(() => {
    const doneIso = new Date().toISOString();
    let totalDocs = 0;
    for (const src of dataSources) {
      src.status = 'synced';
      src.lastSyncAt = doneIso;
      totalDocs += src.documentCount;
    }

    const notif: NotificationRecord = {
      id: createId('notif'),
      title: 'Full knowledge base re-index completed',
      message: `${totalDocs.toLocaleString()} documents across ${dataSources.length} data sources are now synced and searchable.`,
      audience: 'admins',
      severity: 'success',
      status: 'sent',
      createdAt: doneIso,
      sentAt: doneIso,
      createdBy: 'Sync Worker',
      readByUserIds: [],
    };
    notifications.unshift(notif);
    broadcastNotification(notif);
    persistState();
  }, 1600);
});

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'md',
  'txt',
  'json',
  'csv',
  'log',
  'yml',
  'yaml',
  'xml',
  'rst',
  'tsv',
]);

app.post(
  '/api/admin/sources/:id/documents/bulk',
  requirePermission('admin:sources'),
  async (req, res) => {
    const actor = (req as express.Request & { currentUser: User }).currentUser;
    const src = dataSources.find((s) => s.id === req.params.id);
    if (!src) {
      res.status(404).json({ error: 'Data source not found' });
      return;
    }

    const { files, folderPath, chunkSize, chunkOverlap } = req.body as {
      files?: Array<{
        title?: string;
        fileName?: string;
        section?: string;
        content?: string;
      }>;
      folderPath?: string;
      chunkSize?: number;
      chunkOverlap?: number;
    };

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'Provide at least one file to upload and index.' });
      return;
    }

    if (files.length > 12) {
      res.status(400).json({ error: 'Maximum 12 files can be indexed per batch.' });
      return;
    }

    const resolvedChunkSize = Math.min(1200, Math.max(280, Number(chunkSize) || 680));
    const resolvedOverlap = Math.min(
      Math.floor(resolvedChunkSize * 0.35),
      Math.max(0, Number(chunkOverlap) || 90)
    );

    const cleanFolder =
      (folderPath || 'uploaded')
        .trim()
        .replace(/\\/g, '/')
        .split('/')
        .map((seg) => seg.trim().replace(/[^a-zA-Z0-9._-]/g, '-'))
        .filter((seg) => seg && seg !== '.' && seg !== '..')
        .join('/') || 'uploaded';

    const nowIso = new Date().toISOString();
    const results: Array<{
      fileName: string;
      title: string;
      chunksAdded: number;
      sizeBytes: number;
      status: 'indexed' | 'error';
      error?: string;
    }> = [];

    let totalChunksAdded = 0;
    const createdDocs: DataSourceDocument[] = [];

    for (const rawFile of files) {
      const rawName = (rawFile?.fileName || rawFile?.title || 'document.md')
        .trim()
        .replace(/^.*[\\/]/, '');
      const safeFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'document.md';
      const extMatch = safeFileName.match(/\.([a-z0-9]+)$/i);
      const fileType = extMatch ? extMatch[1].toLowerCase() : 'md';
      const displayTitle =
        rawFile?.title?.trim() || safeFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

      if (!ALLOWED_UPLOAD_EXTENSIONS.has(fileType)) {
        results.push({
          fileName: safeFileName,
          title: displayTitle,
          chunksAdded: 0,
          sizeBytes: 0,
          status: 'error',
          error: `Unsupported extension .${fileType}. Allowed: .md, .txt, .json, .csv, .log, .yml, .xml.`,
        });
        continue;
      }

      const rawContent = typeof rawFile?.content === 'string' ? rawFile.content : '';
      if (!rawContent.trim()) {
        results.push({
          fileName: safeFileName,
          title: displayTitle,
          chunksAdded: 0,
          sizeBytes: 0,
          status: 'error',
          error: 'File content is empty.',
        });
        continue;
      }

      const boundedContent = rawContent.slice(0, 250_000);
      const chunks = chunkDocumentText(boundedContent, resolvedChunkSize, resolvedOverlap).slice(
        0,
        24
      );
      if (chunks.length === 0) {
        results.push({
          fileName: safeFileName,
          title: displayTitle,
          chunksAdded: 0,
          sizeBytes: 0,
          status: 'error',
          error: 'Content produced no indexable chunks.',
        });
        continue;
      }

      const baseSection = rawFile?.section?.trim() || `${cleanFolder}/${safeFileName}`;
      const embeddings = await embedTexts(
        chunks.map(
          (chunk, i) =>
            `${src.name} (${cleanFolder}/${safeFileName}) — ${displayTitle} (Part ${i + 1}): ${chunk}`
        )
      );

      let fileBytes = 0;
      const docsForFile: DataSourceDocument[] = chunks.map((chunk, idx) => {
        const bytes = Math.max(512, Buffer.byteLength(chunk, 'utf8'));
        fileBytes += bytes;
        return {
          id: createId('doc'),
          title:
            chunks.length > 1
              ? `${displayTitle} (Part ${idx + 1}/${chunks.length})`
              : displayTitle,
          section: `${baseSection}${chunks.length > 1 ? ` · Chunk ${idx + 1}` : ''}`,
          folderPath: cleanFolder,
          fileName:
            chunks.length > 1
              ? safeFileName.replace(/(\.[^.]+)?$/, `-part-${idx + 1}$1`)
              : safeFileName,
          fileType,
          sizeBytes: bytes,
          updatedAt: nowIso,
          excerpt: chunk,
          url: `#${src.id}-${Date.now()}-${idx + 1}`,
          embedding: embeddings[idx],
        };
      });

      createdDocs.push(...docsForFile);
      totalChunksAdded += docsForFile.length;
      results.push({
        fileName: safeFileName,
        title: displayTitle,
        chunksAdded: docsForFile.length,
        sizeBytes: fileBytes,
        status: 'indexed',
      });
    }

    if (createdDocs.length > 0) {
      src.documents.unshift(...createdDocs);
      src.documentCount += createdDocs.length;
      src.lastSyncAt = nowIso;
      src.status = 'synced';
      src.errorMessage = undefined;

      const indexedFileCount = results.filter((r) => r.status === 'indexed').length;
      auditLogs.unshift({
        id: createId('aud'),
        actorId: actor.id,
        actorName: actor.name,
        action: 'source.bulk_indexed',
        targetUserId: src.id,
        targetUserName: src.name,
        details: `Uploaded & indexed ${indexedFileCount} file${indexedFileCount === 1 ? '' : 's'} (${totalChunksAdded} chunks) into /${cleanFolder}.`,
        createdAt: nowIso,
      });

      const notif: NotificationRecord = {
        id: createId('notif'),
        title: `${indexedFileCount} file${indexedFileCount === 1 ? '' : 's'} indexed into ${src.name}`,
        message: `${totalChunksAdded} semantic chunks added under /${cleanFolder} and ready for citation-backed chat.`,
        audience: 'admins',
        severity: 'success',
        status: 'sent',
        createdAt: nowIso,
        sentAt: nowIso,
        createdBy: actor.name,
        readByUserIds: [],
      };
      notifications.unshift(notif);
      broadcastNotification(notif);
      persistState();
    }

    res.status(createdDocs.length > 0 ? 201 : 400).json({
      source: sanitizeDataSource(src),
      totalChunksAdded,
      results,
    });
  }
);

app.post('/api/admin/sources/:id/sync', requirePermission('admin:sources'), (req, res) => {
  const src = dataSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Data source not found' });
    return;
  }
  src.status = 'syncing';
  src.errorMessage = undefined;
  persistState();
  res.json({ source: sanitizeDataSource(src) });

  setTimeout(() => {
    const nowIso = new Date().toISOString();
    src.status = 'synced';
    src.lastSyncAt = nowIso;
    src.documentCount += 3;

    const notif: NotificationRecord = {
      id: createId('notif'),
      title: `${src.name} sync completed`,
      message: `${src.documentCount} documents are now indexed and ready for chat retrieval.`,
      audience: 'admins',
      severity: 'success',
      status: 'sent',
      createdAt: nowIso,
      sentAt: nowIso,
      createdBy: 'Sync Worker',
      readByUserIds: [],
    };
    notifications.unshift(notif);
    broadcastNotification(notif);
    persistState();
  }, 1500);
});

// Admin Prompts
app.get('/api/admin/prompts', requirePermission('admin:prompts'), (_req, res) => {
  const sorted = [...suggestedPrompts].sort((a, b) => a.displayOrder - b.displayOrder);
  res.json({ prompts: sorted });
});

app.post('/api/admin/prompts', requirePermission('admin:prompts'), (req, res) => {
  const { title, promptText, category, visibility, enabled, displayOrder } = req.body as Partial<SuggestedPrompt>;
  if (!title?.trim() || !promptText?.trim()) {
    res.status(400).json({ error: 'Prompt title and text are required.' });
    return;
  }
  const created: SuggestedPrompt = {
    id: createId('prm'),
    title: title.trim(),
    promptText: promptText.trim(),
    category: category || 'Product',
    visibility: visibility || 'all',
    enabled: enabled ?? true,
    displayOrder: typeof displayOrder === 'number' ? displayOrder : suggestedPrompts.length + 1,
    updatedAt: new Date().toISOString(),
  };
  suggestedPrompts.push(created);
  persistState();
  res.status(201).json({ prompt: created });
});

app.patch('/api/admin/prompts/:id', requirePermission('admin:prompts'), (req, res) => {
  const target = suggestedPrompts.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Prompt not found' });
    return;
  }
  const { title, promptText, category, visibility, enabled, displayOrder } =
    req.body as Partial<SuggestedPrompt>;
  if (typeof title === 'string' && title.trim()) target.title = title.trim();
  if (typeof promptText === 'string' && promptText.trim()) target.promptText = promptText.trim();
  if (category) target.category = category;
  if (visibility) target.visibility = visibility;
  if (typeof enabled === 'boolean') target.enabled = enabled;
  if (typeof displayOrder === 'number') target.displayOrder = displayOrder;
  target.updatedAt = new Date().toISOString();
  persistState();
  res.json({ prompt: target });
});

app.delete('/api/admin/prompts/:id', requirePermission('admin:prompts'), (req, res) => {
  const idx = suggestedPrompts.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Prompt not found' });
    return;
  }
  suggestedPrompts.splice(idx, 1);
  persistState();
  res.json({ ok: true });
});

// Admin System Prompt Library & User Approval Queue
app.get('/api/admin/prompt-library', requirePermission('admin:prompts'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const systemPrompts = savedPrompts
    .filter((p) => p.scope === 'system')
    .map((p) => serializeSavedPrompt(p, actor))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const approvalRequests = savedPrompts
    .filter((p) => p.scope === 'user' && p.approvalStatus === 'pending')
    .map((p) => serializeSavedPrompt(p, actor))
    .sort(
      (a, b) =>
        new Date(b.requestedAt || b.updatedAt).getTime() -
        new Date(a.requestedAt || a.updatedAt).getTime()
    );

  const reviewedRequests = savedPrompts
    .filter((p) => p.reviewedAt && (p.approvalStatus === 'rejected' || p.scope === 'system'))
    .map((p) => serializeSavedPrompt(p, actor))
    .sort((a, b) => new Date(b.reviewedAt || b.updatedAt).getTime() - new Date(a.reviewedAt || a.updatedAt).getTime())
    .slice(0, 20);

  res.json({ systemPrompts, approvalRequests, reviewedRequests });
});

app.post('/api/admin/prompt-library', requirePermission('admin:prompts'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const { title, promptText, category } = req.body as {
    title?: string;
    promptText?: string;
    category?: PromptLibraryCategory;
  };
  if (!title?.trim() || !promptText?.trim()) {
    res.status(400).json({ error: 'Prompt title and text are required.' });
    return;
  }
  const nowIso = new Date().toISOString();
  const created: SavedPrompt = {
    id: createId('sys'),
    userId: actor.id,
    createdByName: actor.name,
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: actor.name,
    reviewedAt: nowIso,
    favoritedByUserIds: [],
    title: title.trim().slice(0, 100),
    promptText: promptText.trim().slice(0, 10_000),
    category: normalizePromptCategory(category),
    isFavorite: false,
    usageCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  savedPrompts.unshift(created);
  appendPromptAudit(actor, 'prompt.system_created', created, `Created system prompt "${created.title}".`);
  persistState();
  res.status(201).json({ prompt: serializeSavedPrompt(created, actor) });
});

app.patch('/api/admin/prompt-library/:id', requirePermission('admin:prompts'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const target = savedPrompts.find((p) => p.id === req.params.id && p.scope === 'system');
  if (!target) {
    res.status(404).json({ error: 'System prompt not found.' });
    return;
  }
  const { title, promptText, category } = req.body as {
    title?: string;
    promptText?: string;
    category?: PromptLibraryCategory;
  };
  if (typeof title === 'string' && title.trim()) target.title = title.trim().slice(0, 100);
  if (typeof promptText === 'string' && promptText.trim()) {
    target.promptText = promptText.trim().slice(0, 10_000);
  }
  if (category !== undefined) target.category = normalizePromptCategory(category);
  target.updatedAt = new Date().toISOString();
  appendPromptAudit(actor, 'prompt.system_updated', target, `Updated system prompt "${target.title}".`);
  persistState();
  res.json({ prompt: serializeSavedPrompt(target, actor) });
});

app.delete('/api/admin/prompt-library/:id', requirePermission('admin:prompts'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const idx = savedPrompts.findIndex((p) => p.id === req.params.id && p.scope === 'system');
  if (idx === -1) {
    res.status(404).json({ error: 'System prompt not found.' });
    return;
  }
  const target = savedPrompts[idx];
  savedPrompts.splice(idx, 1);
  appendPromptAudit(actor, 'prompt.system_deleted', target, `Deleted system prompt "${target.title}".`);
  persistState();
  res.json({ ok: true });
});

app.post('/api/admin/prompt-library/:id/review', requirePermission('admin:prompts'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const target = savedPrompts.find((p) => p.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Prompt not found.' });
    return;
  }
  if (target.scope !== 'user' || target.approvalStatus !== 'pending') {
    res.status(409).json({ error: 'Only pending user prompt requests can be reviewed.' });
    return;
  }

  const { decision, reviewNote } = req.body as {
    decision?: 'approve' | 'reject';
    reviewNote?: string;
  };
  if (decision !== 'approve' && decision !== 'reject') {
    res.status(400).json({ error: 'Decision must be "approve" or "reject".' });
    return;
  }

  const nowIso = new Date().toISOString();
  const safeNote = typeof reviewNote === 'string' ? reviewNote.trim().slice(0, 500) : '';

  target.reviewedAt = nowIso;
  target.reviewedBy = actor.name;
  target.reviewNote = safeNote || undefined;
  target.updatedAt = nowIso;

  if (decision === 'approve') {
    target.scope = 'system';
    target.approvalStatus = 'approved';
    appendPromptAudit(
      actor,
      'prompt.request_approved',
      target,
      `Approved and published "${target.title}" to the System Prompt Library.`
    );

    const notif: NotificationRecord = {
      id: createId('ntf'),
      title: 'New system prompt available',
      message: `"${target.title}" was approved and added to the global System Prompt Library.`,
      audience: 'all',
      severity: 'success',
      status: 'sent',
      createdAt: nowIso,
      sentAt: nowIso,
      createdBy: actor.name,
      readByUserIds: [],
    };
    notifications.unshift(notif);
    broadcastNotification(notif);
  } else {
    target.approvalStatus = 'rejected';
    appendPromptAudit(
      actor,
      'prompt.request_rejected',
      target,
      `Rejected approval request for "${target.title}".${safeNote ? ` Note: ${safeNote}` : ''}`
    );
  }

  persistState();
  res.json({ prompt: serializeSavedPrompt(target, actor) });
});

// Admin Notifications
app.get('/api/admin/notifications', requirePermission('admin:notifications'), (_req, res) => {
  const sorted = [...notifications].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  res.json({ notifications: sorted });
});

app.post('/api/admin/notifications', requirePermission('admin:notifications'), (req, res) => {
  const actor = (req as express.Request & { currentUser: User }).currentUser;
  const { title, message, audience, severity, action, scheduledFor } = req.body as {
    title?: string;
    message?: string;
    audience?: NotificationAudience;
    severity?: NotificationSeverity;
    action?: 'draft' | 'schedule' | 'publish';
    scheduledFor?: string;
  };

  if (!title?.trim() || !message?.trim()) {
    res.status(400).json({ error: 'Notification title and message are required.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const mode = action || 'publish';
  const record: NotificationRecord = {
    id: createId('notif'),
    title: title.trim(),
    message: message.trim(),
    audience: audience || 'all',
    severity: severity || 'info',
    status: mode === 'draft' ? 'draft' : mode === 'schedule' ? 'scheduled' : 'sent',
    createdAt: nowIso,
    sentAt: mode === 'publish' ? nowIso : undefined,
    scheduledFor: mode === 'schedule' ? scheduledFor || nowIso : undefined,
    createdBy: actor.name,
    readByUserIds: [],
  };

  notifications.unshift(record);
  persistState();

  if (record.status === 'sent') {
    broadcastNotification(record);
  }

  res.status(201).json({ notification: record });
});

app.post('/api/admin/notifications/:id/publish', requirePermission('admin:notifications'), (req, res) => {
  const record = notifications.find((n) => n.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  record.status = 'sent';
  record.sentAt = new Date().toISOString();
  persistState();
  broadcastNotification(record);
  res.json({ notification: record });
});

// Admin Feedback
app.get('/api/admin/feedback', requirePermission('admin:feedback'), (_req, res) => {
  const sorted = [...feedbackRecords].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  res.json({ feedback: sorted });
});

app.patch('/api/admin/feedback/:id', requirePermission('admin:feedback'), (req, res) => {
  const record = feedbackRecords.find((f) => f.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Feedback entry not found' });
    return;
  }
  const { reviewStatus } = req.body as { reviewStatus?: FeedbackReviewStatus };
  if (!reviewStatus || !['pending', 'reviewed', 'resolved'].includes(reviewStatus)) {
    res.status(400).json({ error: 'Valid reviewStatus is required.' });
    return;
  }
  record.reviewStatus = reviewStatus;
  persistState();
  res.json({ record });
});

function dispatchDueScheduledNotifications() {
  const nowMs = Date.now();
  let publishedAny = false;
  for (const n of notifications) {
    if (n.status === 'scheduled' && n.scheduledFor) {
      const targetMs = new Date(n.scheduledFor).getTime();
      if (!Number.isNaN(targetMs) && targetMs <= nowMs) {
        n.status = 'sent';
        n.sentAt = new Date().toISOString();
        broadcastNotification(n);
        publishedAny = true;
      }
    }
  }
  if (publishedAny) {
    persistState();
  }
}

// --- Frontend Serving (Vite Dev Middleware or Production Dist) ---
async function start() {
  await new Promise<void>((resolve) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`Kestrel AI Workspace listening on http://0.0.0.0:${PORT}`);
      resolve();
    });
  });

  // Automatically publish scheduled notifications on time
  dispatchDueScheduledNotifications();
  const scheduler = setInterval(dispatchDueScheduledNotifications, 10_000);
  const shutdown = () => {
    clearInterval(scheduler);
    flushPersistedState();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }
}

start();
