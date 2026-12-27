import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PIXABAY_MEDIA, resolveUserAvatarUrl } from '../src/shared/media.ts';
import type {
  AnalyticsSummary,
  AuditLogEntry,
  Conversation,
  DataSource,
  DataSourceDocument,
  DateRangePreset,
  FeedbackRecord,
  KnowledgeGraphData,
  KnowledgeGraphLink,
  KnowledgeGraphNode,
  NotificationAudience,
  NotificationRecord,
  Permission,
  RoleQuota,
  SavedPrompt,
  SuggestedPrompt,
  User,
  UserQuotaUsage,
  UserRole,
} from '../src/shared/types.ts';

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  admin: [
    'chat:use',
    'sources:read',
    'admin:dashboard',
    'admin:users',
    'admin:sources',
    'admin:prompts',
    'admin:notifications',
    'admin:feedback',
  ],
  analyst: [
    'chat:use',
    'sources:read',
    'admin:dashboard',
    'admin:feedback',
    'admin:prompts',
  ],
  member: ['chat:use', 'sources:read'],
};

const now = Date.now();
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();
const daysAgo = (d: number) => new Date(now - d * 86400_000).toISOString();

const userPasswordHashes = new Map<string, string>();

export interface ApiConnectorSecretRecord {
  authSecret?: string;
  customHeaders?: Record<string, string>;
}

const apiConnectorSecrets = new Map<string, ApiConnectorSecretRecord>();

export function setApiConnectorSecret(sourceId: string, secret: ApiConnectorSecretRecord): void {
  const cleanedHeaders: Record<string, string> = {};
  if (secret.customHeaders && typeof secret.customHeaders === 'object') {
    for (const [k, v] of Object.entries(secret.customHeaders)) {
      const key = k.trim();
      const val = String(v ?? '').trim();
      if (key && val && !/[\r\n]/.test(key) && !/[\r\n]/.test(val)) {
        cleanedHeaders[key] = val;
      }
    }
  }
  const hasSecret = typeof secret.authSecret === 'string' && secret.authSecret.trim().length > 0;
  if (!hasSecret && Object.keys(cleanedHeaders).length === 0) {
    apiConnectorSecrets.delete(sourceId);
    return;
  }
  apiConnectorSecrets.set(sourceId, {
    authSecret: hasSecret ? secret.authSecret!.trim() : undefined,
    customHeaders: Object.keys(cleanedHeaders).length > 0 ? cleanedHeaders : undefined,
  });
}

export function getApiConnectorSecret(sourceId: string): ApiConnectorSecretRecord | undefined {
  return apiConnectorSecrets.get(sourceId);
}

export function deleteApiConnectorSecret(sourceId: string): void {
  apiConnectorSecrets.delete(sourceId);
}

export function hasApiConnectorSecret(sourceId: string): boolean {
  const rec = apiConnectorSecrets.get(sourceId);
  return Boolean(rec?.authSecret && rec.authSecret.length > 0);
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function setUserPassword(userId: string, plainPassword: string): void {
  userPasswordHashes.set(userId, hashPassword(plainPassword));
}

export function verifyUserPassword(userId: string, plainPassword: string): boolean {
  const stored = userPasswordHashes.get(userId);
  if (!stored) return false;
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(plainPassword, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

// Seed default credentials for workspace accounts (never serialized onto User objects)
for (const id of ['usr-elena', 'usr-marcus', 'usr-priya', 'usr-david', 'usr-hannah', 'usr-lucas']) {
  setUserPassword(id, 'Kestrel@2026');
}

export const users: User[] = [
  {
    id: 'usr-elena',
    name: 'Elena Vance',
    email: 'elena.vance@kestrel.internal',
    role: 'admin',
    status: 'active',
    title: 'VP of Platform Engineering',
    avatarUrl: PIXABAY_MEDIA.avatars['usr-elena'],
    lastActiveAt: hoursAgo(0.2),
    createdAt: daysAgo(180),
    permissions: ROLE_PERMISSIONS.admin,
  },
  {
    id: 'usr-marcus',
    name: 'Marcus Chen',
    email: 'marcus.chen@kestrel.internal',
    role: 'analyst',
    status: 'active',
    title: 'Staff Data Architect',
    avatarUrl: PIXABAY_MEDIA.avatars['usr-marcus'],
    lastActiveAt: hoursAgo(1.5),
    createdAt: daysAgo(120),
    permissions: ROLE_PERMISSIONS.analyst,
  },
  {
    id: 'usr-priya',
    name: 'Priya Nair',
    email: 'priya.nair@kestrel.internal',
    role: 'member',
    status: 'active',
    title: 'Senior Product Specialist',
    avatarUrl: PIXABAY_MEDIA.avatars['usr-priya'],
    lastActiveAt: hoursAgo(3.1),
    createdAt: daysAgo(75),
    permissions: ROLE_PERMISSIONS.member,
  },
  {
    id: 'usr-david',
    name: 'David Lindqvist',
    email: 'david.lindqvist@kestrel.internal',
    role: 'member',
    status: 'active',
    title: 'Security Compliance Engineer',
    avatarUrl: '',
    lastActiveAt: daysAgo(2),
    createdAt: daysAgo(94),
    permissions: ROLE_PERMISSIONS.member,
  },
  {
    id: 'usr-hannah',
    name: 'Hannah Okafor',
    email: 'hannah.okafor@kestrel.internal',
    role: 'analyst',
    status: 'inactive',
    title: 'Operations Analyst',
    avatarUrl: '',
    lastActiveAt: daysAgo(19),
    createdAt: daysAgo(210),
    permissions: ROLE_PERMISSIONS.analyst,
  },
  {
    id: 'usr-lucas',
    name: 'Lucas Meyer',
    email: 'lucas.meyer@kestrel.internal',
    role: 'member',
    status: 'invited',
    title: 'Solutions Architect',
    avatarUrl: '',
    lastActiveAt: daysAgo(4),
    createdAt: daysAgo(4),
    permissions: ROLE_PERMISSIONS.member,
  },
];

export const dataSources: DataSource[] = [
  {
    id: 'src-arch',
    name: 'Platform Architecture Wiki',
    type: 'confluence',
    status: 'synced',
    scope: 'engineering',
    syncSchedule: 'Every 2 hours',
    documentCount: 148,
    lastSyncAt: hoursAgo(0.8),
    description: 'Service mesh topology, event-bus contracts, and latency SLOs.',
    documents: [
      {
        id: 'doc-arch-1',
        title: 'WebSocket Gateway & Notification Delivery Architecture',
        section: 'Section 3.2 · Connection Lifecycle & Backoff',
        folderPath: 'edge-gateway/realtime',
        fileName: 'websocket-lifecycle.md',
        fileType: 'md',
        sizeBytes: 18420,
        updatedAt: daysAgo(3),
        excerpt:
          'All real-time client notifications terminate at the edge WebSocket gateway on port 3000. Clients must authenticate via session token during upgrade, deduplicate incoming payloads by stable event_id, and apply bounded exponential backoff (1s to 30s with jitter) on disconnect.',
        url: '#source-doc-arch-1',
      },
      {
        id: 'doc-arch-2',
        title: 'API Gateway Rate Limiting & Circuit Breaking',
        section: 'Section 2.1 · Tiered Quotas',
        folderPath: 'edge-gateway/traffic',
        fileName: 'rate-limiting-circuit-breaker.md',
        fileType: 'md',
        sizeBytes: 14350,
        updatedAt: daysAgo(6),
        excerpt:
          'Interactive chat endpoints enforce a sliding-window limit of 60 requests per minute per authenticated user. Upstream AI model failures trigger exponential retry with a 15-second circuit cooldown and surface explicit recovery actions to the user.',
        url: '#source-doc-arch-2',
      },
      {
        id: 'doc-arch-3',
        title: 'Event-Bus Contracts & Latency SLO Matrix',
        section: 'Section 1.1 · Streaming Budget',
        folderPath: 'service-mesh/contracts',
        fileName: 'event-bus-slos.yaml',
        fileType: 'yaml',
        sizeBytes: 9840,
        updatedAt: daysAgo(4),
        excerpt:
          'SSE chat stream time-to-first-token p95 target is under 950ms across primary Gemini endpoints. Notification fan-out events include schemaVersion, event_id, audience scope, and severity.',
        url: '#source-doc-arch-3',
      },
    ],
  },
  {
    id: 'src-sec',
    name: 'Security & RBAC Handbook',
    type: 'notion',
    status: 'synced',
    scope: 'security',
    syncSchedule: 'Every 4 hours',
    documentCount: 84,
    lastSyncAt: hoursAgo(1.4),
    description: 'Access control matrices, audit logging standards, and secret handling.',
    documents: [
      {
        id: 'doc-sec-1',
        title: 'Role-Based Access Control Policy (RBAC v4)',
        section: 'Section 1.4 · Enforcement Boundaries',
        folderPath: 'policies/access-control',
        fileName: 'rbac-policy-v4.md',
        fileType: 'md',
        sizeBytes: 22190,
        updatedAt: daysAgo(2),
        excerpt:
          'Client-side route guards and navigation hiding are strictly UX enhancements. Every administrative read and mutation endpoint must verify session identity and specific permission claims on the server, recording immutable audit entries for role or status transitions.',
        url: '#source-doc-sec-1',
      },
      {
        id: 'doc-sec-2',
        title: 'Credential & Data-Source Secret Isolation',
        section: 'Section 4.1 · Zero Browser Exposure',
        folderPath: 'vault/secrets',
        fileName: 'secret-isolation-standard.md',
        fileType: 'md',
        sizeBytes: 12640,
        updatedAt: daysAgo(9),
        excerpt:
          'Data-source OAuth tokens, service account keys, and database DSNs are stored exclusively in server-side vaults. Administrative inspection views may display connection status, sync cadence, and masked identifiers, never raw secrets.',
        url: '#source-doc-sec-2',
      },
      {
        id: 'doc-sec-3',
        title: 'Audit Trail Event Schema & Retention',
        section: 'Section 3.0 · Immutable Logs',
        folderPath: 'audit/schemas',
        fileName: 'audit-event-schema.json',
        fileType: 'json',
        sizeBytes: 6480,
        updatedAt: daysAgo(5),
        excerpt:
          'Every RBAC permission change, quota update, user activation, or password reset emits an immutable AuditLogEntry containing actorId, action, targetUserId, timestamp, and diff summary.',
        url: '#source-doc-sec-3',
      },
    ],
  },
  {
    id: 'src-prod',
    name: 'Product Telemetry & KPI Spec',
    type: 'gdrive',
    status: 'synced',
    scope: 'product',
    syncSchedule: 'Daily at 02:00 UTC',
    documentCount: 62,
    lastSyncAt: hoursAgo(5.2),
    description: 'Definitions for MAU, WAU, token accounting, and satisfaction scoring.',
    documents: [
      {
        id: 'doc-prod-1',
        title: 'Active User & Token Accounting Standard',
        section: 'Section 2.3 · Reporting Windows',
        folderPath: 'telemetry/kpis',
        fileName: 'token-accounting-spec.md',
        fileType: 'md',
        sizeBytes: 15920,
        updatedAt: daysAgo(5),
        excerpt:
          'Weekly Active Users (WAU) counts distinct authenticated accounts submitting at least one prompt within the trailing 7-day UTC window. Token totals combine prompt context tokens and generated output tokens across the selected date range.',
        url: '#source-doc-prod-1',
      },
      {
        id: 'doc-prod-2',
        title: 'Answer Feedback & Quality Triage Workflow',
        section: 'Section 5.0 · Review SLA',
        folderPath: 'operations/triage',
        fileName: 'feedback-triage-sla.md',
        fileType: 'md',
        sizeBytes: 11200,
        updatedAt: daysAgo(1),
        excerpt:
          'Negative answer ratings ("Not helpful") with user comments enter the Pending Review queue. Analysts inspect the linked prompt, active sources, and generated excerpt to refine source indexing or suggested prompts within 48 hours.',
        url: '#source-doc-prod-2',
      },
      {
        id: 'doc-prod-3',
        title: 'Q4 Token Quota & Role Allocation Matrix',
        section: 'quotas/q4-limits.csv',
        folderPath: 'telemetry/reports',
        fileName: 'q4-role-quotas.csv',
        fileType: 'csv',
        sizeBytes: 4180,
        updatedAt: daysAgo(3),
        excerpt:
          'Daily request and token ceilings are enforced per role across member, analyst, and admin tiers to balance interactive responsiveness with predictable Gemini API budget controls.',
        url: '#source-doc-prod-3',
      },
    ],
  },
  {
    id: 'src-repo',
    name: 'Frontend Design System Repo',
    type: 'github',
    status: 'synced',
    scope: 'organization',
    syncSchedule: 'On push to main',
    documentCount: 215,
    lastSyncAt: hoursAgo(2.0),
    description: 'Component contracts, accessibility checklists, and responsive breakpoints.',
    documents: [
      {
        id: 'doc-repo-1',
        title: 'Accessible Drawer & Toast Focus Guidelines',
        section: 'docs/accessibility.md',
        folderPath: 'docs/accessibility',
        fileName: 'drawer-toast-focus.md',
        fileType: 'md',
        sizeBytes: 13840,
        updatedAt: daysAgo(4),
        excerpt:
          'Toast notifications must use aria-live="polite" and never steal focus from active text composers. Modal dialogs and slide-over drawers must trap focus cleanly, support Escape dismissal, and restore focus to the trigger control.',
        url: '#source-doc-repo-1',
      },
      {
        id: 'doc-repo-2',
        title: 'Citation Quick Peek & Drawer Interaction Contract',
        section: 'src/components/CitationCard.tsx',
        folderPath: 'components/chat',
        fileName: 'citation-card-contract.tsx',
        fileType: 'tsx',
        sizeBytes: 8740,
        updatedAt: daysAgo(2),
        excerpt:
          'Citation chips open a non-blocking Quick Peek preview on hover or keyboard focus with Escape dismissal, while click interactions open the full left-anchored SourceDrawer with repository context.',
        url: '#source-doc-repo-2',
      },
    ],
  },
  {
    id: 'src-s3',
    name: 'Customer Support Transcripts',
    type: 's3',
    status: 'error',
    scope: 'product',
    syncSchedule: 'Every 6 hours',
    documentCount: 410,
    lastSyncAt: daysAgo(1),
    errorMessage: 'Incremental prefix scan timed out after 30s on bucket partition /2026-11.',
    description: 'Redacted enterprise support escalations and resolution summaries.',
    documents: [
      {
        id: 'doc-s3-1',
        title: 'Q4 Escalation Digest',
        section: 'digest-2026-11.md',
        folderPath: 'partitions/2026-11',
        fileName: 'digest-2026-11.md',
        fileType: 'md',
        sizeBytes: 27400,
        updatedAt: daysAgo(7),
        excerpt:
          'Top recurring customer inquiries center around SSO SAML metadata rotation, workspace-level source permissions, and exporting monthly token audit reports to CSV.',
        url: '#source-doc-s3-1',
      },
      {
        id: 'doc-s3-2',
        title: 'SAML & Workspace Permission Tickets',
        section: 'tickets-2026-10.csv',
        folderPath: 'partitions/2026-10',
        fileName: 'saml-permission-tickets.csv',
        fileType: 'csv',
        sizeBytes: 19300,
        updatedAt: daysAgo(14),
        excerpt:
          'Escalation audit summarizing RBAC role assignment tickets, secret isolation verification requests, and CSV export formatting inquiries across enterprise tenants.',
        url: '#source-doc-s3-2',
      },
    ],
  },
];

export const suggestedPrompts: SuggestedPrompt[] = [
  {
    id: 'prm-1',
    title: 'WebSocket reconnection & deduplication',
    promptText:
      'Summarize our WebSocket notification delivery lifecycle, including how clients handle reconnection backoff and duplicate event IDs.',
    category: 'Architecture',
    visibility: 'all',
    enabled: true,
    displayOrder: 1,
    updatedAt: daysAgo(2),
  },
  {
    id: 'prm-2',
    title: 'RBAC enforcement & audit requirements',
    promptText:
      'What are the server-side authorization rules for administrative routes and how must role changes be audited?',
    category: 'Security',
    visibility: 'all',
    enabled: true,
    displayOrder: 2,
    updatedAt: daysAgo(3),
  },
  {
    id: 'prm-3',
    title: 'WAU, MAU, and token accounting definitions',
    promptText:
      'Explain how Weekly Active Users and total token usage are calculated across reporting windows.',
    category: 'Analytics',
    visibility: 'all',
    enabled: true,
    displayOrder: 3,
    updatedAt: daysAgo(1),
  },
  {
    id: 'prm-4',
    title: 'Accessible toast & drawer interaction rules',
    promptText:
      'List the accessibility requirements for live popup notifications and slide-over drawers so keyboard users are not interrupted.',
    category: 'Product',
    visibility: 'all',
    enabled: true,
    displayOrder: 4,
    updatedAt: daysAgo(4),
  },
];

export const savedPrompts: SavedPrompt[] = [
  {
    id: 'lib-1',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(9),
    favoritedByUserIds: ['usr-elena'],
    title: 'Failure Mode & Circuit Breaker Deep Dive',
    promptText:
      'Perform a technical analysis of upstream API failures, retry/backoff bounds, and circuit-breaker cooldown policies across our edge gateway.',
    category: 'Technical',
    isFavorite: true,
    usageCount: 14,
    createdAt: daysAgo(9),
    updatedAt: daysAgo(1),
  },
  {
    id: 'lib-2',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(7),
    favoritedByUserIds: ['usr-elena'],
    title: 'Executive Token & WAU Summary',
    promptText:
      'Provide a concise data summary of Weekly Active Users, total token accounting rules, and daily role quota thresholds.',
    category: 'Data Summary',
    isFavorite: true,
    usageCount: 11,
    createdAt: daysAgo(7),
    updatedAt: daysAgo(2),
  },
  {
    id: 'lib-3',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(6),
    favoritedByUserIds: [],
    title: 'RBAC & Secret Isolation Audit Checklist',
    promptText:
      'Audit all administrative RBAC enforcement boundaries, vault secret isolation guarantees, and required audit log fields.',
    category: 'Security & Compliance',
    isFavorite: false,
    usageCount: 8,
    createdAt: daysAgo(6),
    updatedAt: daysAgo(3),
  },
  {
    id: 'lib-4',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(5),
    favoritedByUserIds: [],
    title: 'WebSocket & UI Accessibility Contract',
    promptText:
      'Trace how real-time WebSocket notifications map to accessible aria-live toast updates without disrupting active composer focus.',
    category: 'Architecture',
    isFavorite: false,
    usageCount: 6,
    createdAt: daysAgo(5),
    updatedAt: daysAgo(4),
  },
  {
    id: 'lib-5',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(4),
    favoritedByUserIds: [],
    title: '48-Hour Feedback Triage Briefing',
    promptText:
      'Summarize the SLA and review workflow for negative answer ratings and how recurring S3 support escalations inform indexing updates.',
    category: 'Operations',
    isFavorite: false,
    usageCount: 4,
    createdAt: daysAgo(4),
    updatedAt: daysAgo(4),
  },
  {
    id: 'lib-6',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(3),
    favoritedByUserIds: ['usr-elena'],
    title: 'Cross-Source Evidence Synthesis',
    promptText:
      'Research and synthesize all overlapping guidelines across Platform Architecture Wiki, Security Handbook, and Frontend Design System, citing primary sources for each dependency.',
    category: 'Research',
    isFavorite: true,
    usageCount: 9,
    createdAt: daysAgo(3),
    updatedAt: daysAgo(1),
  },
  {
    id: 'lib-7',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(2),
    favoritedByUserIds: ['usr-elena'],
    title: 'Service SLO & Failure Mode Template',
    promptText:
      'Analyze {{service_name}} failure modes, retry/backoff bounds, and latency SLOs over a {{time_window}} window. Highlight any circuit-breaker risks.',
    category: 'Technical',
    isFavorite: true,
    usageCount: 7,
    createdAt: daysAgo(2),
    updatedAt: daysAgo(1),
  },
  {
    id: 'lib-8',
    userId: 'usr-elena',
    createdByName: 'Elena Vance',
    scope: 'system',
    approvalStatus: 'approved',
    reviewedBy: 'Elena Vance',
    reviewedAt: daysAgo(2),
    favoritedByUserIds: [],
    title: 'Role & Compliance Policy Review Template',
    promptText:
      'Review {{policy_topic}} governance requirements for the {{target_role}} role, including audit trail fields and secret isolation rules.',
    category: 'Security & Compliance',
    isFavorite: false,
    usageCount: 5,
    createdAt: daysAgo(2),
    updatedAt: daysAgo(1),
  },
  {
    id: 'pl-req-1',
    userId: 'usr-marcus',
    createdByName: 'Marcus Chen',
    scope: 'user',
    approvalStatus: 'pending',
    requestedAt: hoursAgo(4),
    favoritedByUserIds: ['usr-marcus'],
    title: 'Incident Postmortem Root-Cause Brief',
    promptText:
      '## Postmortem Brief\nSummarize the root cause, blast radius, and timeline for **{{incident_id}}**.\n\n- Contributing factors\n- Detection & mitigation lag\n- Preventative action items with owners',
    category: 'Operations',
    isFavorite: false,
    usageCount: 2,
    createdAt: daysAgo(1),
    updatedAt: hoursAgo(4),
  },
];

export const conversations: Conversation[] = [
  {
    id: 'conv-1',
    workspaceId: 'ws-core',
    userId: 'usr-elena',
    title: 'WebSocket notification delivery & backoff',
    createdAt: hoursAgo(3),
    updatedAt: hoursAgo(2.4),
    selectedSourceIds: ['src-arch', 'src-repo'],
    messages: [
      {
        id: 'msg-101',
        conversationId: 'conv-1',
        role: 'user',
        content:
          'How should our frontend handle WebSocket reconnects and ensure toast notifications never steal focus while typing?',
        createdAt: hoursAgo(3),
      },
      {
        id: 'msg-102',
        conversationId: 'conv-1',
        role: 'assistant',
        content:
          'Based on the Platform Architecture Wiki and Frontend Design System guidelines:\n\n1. **Authenticated Upgrade & Deduplication**: Connect to the edge WebSocket gateway using the active session context and validate each incoming payload. Deduplicate events client-side using the stable `event.id` before updating unread counts or rendering a toast.\n2. **Bounded Exponential Backoff**: On unexpected disconnects, reconnect with bounded backoff between **1s and 30s** with jitter, then reconcile missed history via the authorized REST notifications endpoint.\n3. **Non-Intrusive Accessibility**: Render incoming toasts inside a polite live region (`aria-live="polite"`) without shifting keyboard focus away from the message composer, and limit simultaneous popups.',
        createdAt: hoursAgo(2.9),
        tokenCount: 412,
        citations: [
          {
            id: 'cit-1',
            sourceId: 'src-arch',
            sourceName: 'Platform Architecture Wiki',
            sourceType: 'confluence',
            documentTitle: 'WebSocket Gateway & Notification Delivery Architecture',
            section: 'Section 3.2 · Connection Lifecycle & Backoff',
            excerpt:
              'All real-time client notifications terminate at the edge WebSocket gateway on port 3000. Clients must authenticate via session token during upgrade, deduplicate incoming payloads by stable event_id, and apply bounded exponential backoff (1s to 30s with jitter) on disconnect.',
            url: '#source-doc-arch-1',
          },
          {
            id: 'cit-2',
            sourceId: 'src-repo',
            sourceName: 'Frontend Design System Repo',
            sourceType: 'github',
            documentTitle: 'Accessible Drawer & Toast Focus Guidelines',
            section: 'docs/accessibility.md',
            excerpt:
              'Toast notifications must use aria-live="polite" and never steal focus from active text composers.',
            url: '#source-doc-repo-1',
          },
        ],
        feedback: {
          rating: 'helpful',
          comment: 'Clear summary with exact backoff bounds.',
          submittedAt: hoursAgo(2.4),
        },
      },
    ],
  },
  {
    id: 'conv-2',
    workspaceId: 'ws-core',
    userId: 'usr-elena',
    title: 'RBAC boundary checklist for admin APIs',
    createdAt: daysAgo(3),
    updatedAt: daysAgo(3),
    selectedSourceIds: ['src-sec'],
    messages: [
      {
        id: 'msg-201',
        conversationId: 'conv-2',
        role: 'user',
        content: 'Can we rely on hiding the Admin sidebar link to restrict standard members?',
        createdAt: daysAgo(3),
      },
      {
        id: 'msg-202',
        conversationId: 'conv-2',
        role: 'assistant',
        content:
          'No. Hiding navigation items and rendering an `/access-denied` route on the client are purely interface ergonomics.\n\nEvery administrative read and write operation must independently verify the caller’s session and permission claims on the server, returning `403 Forbidden` for unauthorized requests. Additionally, role and status modifications must emit immutable audit records and credentials must never reach browser-visible payloads.',
        createdAt: daysAgo(3),
        tokenCount: 298,
        citations: [
          {
            id: 'cit-3',
            sourceId: 'src-sec',
            sourceName: 'Security & RBAC Handbook',
            sourceType: 'notion',
            documentTitle: 'Role-Based Access Control Policy (RBAC v4)',
            section: 'Section 1.4 · Enforcement Boundaries',
            excerpt:
              'Client-side route guards and navigation hiding are strictly UX enhancements. Every administrative read and mutation endpoint must verify session identity and specific permission claims on the server, recording immutable audit entries for role or status transitions.',
            url: '#source-doc-sec-1',
          },
        ],
      },
    ],
  },
  {
    id: 'conv-3',
    workspaceId: 'ws-core',
    userId: 'usr-elena',
    title: 'Q4 token reporting window definitions',
    createdAt: daysAgo(12),
    updatedAt: daysAgo(12),
    selectedSourceIds: ['src-prod'],
    messages: [
      {
        id: 'msg-301',
        conversationId: 'conv-3',
        role: 'user',
        content: 'How are WAU and total token usage defined in our analytics spec?',
        createdAt: daysAgo(12),
      },
      {
        id: 'msg-302',
        conversationId: 'conv-3',
        role: 'assistant',
        content:
          'According to the Product Telemetry & KPI Spec, **Weekly Active Users (WAU)** counts distinct authenticated accounts submitting at least one prompt inside the trailing 7-day UTC window. **Total Token Usage** aggregates both prompt context tokens and generated response tokens over the selected reporting window.',
        createdAt: daysAgo(12),
        tokenCount: 245,
        citations: [
          {
            id: 'cit-4',
            sourceId: 'src-prod',
            sourceName: 'Product Telemetry & KPI Spec',
            sourceType: 'gdrive',
            documentTitle: 'Active User & Token Accounting Standard',
            section: 'Section 2.3 · Reporting Windows',
            excerpt:
              'Weekly Active Users (WAU) counts distinct authenticated accounts submitting at least one prompt within the trailing 7-day UTC window. Token totals combine prompt context tokens and generated output tokens across the selected date range.',
            url: '#source-doc-prod-1',
          },
        ],
      },
    ],
  },
  {
    id: 'conv-4',
    workspaceId: 'ws-core',
    userId: 'usr-priya',
    title: 'Product launch telemetry checklist',
    createdAt: hoursAgo(5),
    updatedAt: hoursAgo(5),
    selectedSourceIds: ['src-prod', 'src-repo'],
    messages: [
      {
        id: 'msg-401',
        conversationId: 'conv-4',
        role: 'user',
        content: 'What is our SLA for reviewing negative answer feedback?',
        createdAt: hoursAgo(5),
      },
      {
        id: 'msg-402',
        conversationId: 'conv-4',
        role: 'assistant',
        content:
          'Negative ratings with comments enter the Pending Review queue and should be triaged by an analyst or administrator within **48 hours** to refine source indexing or suggested prompts.',
        createdAt: hoursAgo(5),
        tokenCount: 184,
        citations: [
          {
            id: 'cit-5',
            sourceId: 'src-prod',
            sourceName: 'Product Telemetry & KPI Spec',
            sourceType: 'gdrive',
            documentTitle: 'Answer Feedback & Quality Triage Workflow',
            section: 'Section 5.0 · Review SLA',
            excerpt:
              'Negative answer ratings ("Not helpful") with user comments enter the Pending Review queue. Analysts inspect the linked prompt, active sources, and generated excerpt to refine source indexing or suggested prompts within 48 hours.',
            url: '#source-doc-prod-2',
          },
        ],
      },
    ],
  },
];

export const notifications: NotificationRecord[] = [
  {
    id: 'notif-1',
    title: 'Security & RBAC Handbook synced',
    message: '84 indexed documents refreshed with RBAC v4 enforcement policy updates.',
    audience: 'all',
    severity: 'success',
    status: 'sent',
    createdAt: hoursAgo(1.4),
    sentAt: hoursAgo(1.4),
    createdBy: 'System Sync',
    readByUserIds: [],
  },
  {
    id: 'notif-2',
    title: 'Customer Support Transcripts sync error',
    message: 'S3 partition /2026-11 timed out after 30s. Review connector settings or retry sync.',
    audience: 'admins',
    severity: 'warning',
    status: 'sent',
    createdAt: hoursAgo(4.2),
    sentAt: hoursAgo(4.2),
    createdBy: 'Connector Monitor',
    readByUserIds: [],
  },
  {
    id: 'notif-3',
    title: 'Weekly analytics snapshot published',
    message: '7-day and 30-day token usage benchmarks are ready in Administration > Dashboard.',
    audience: 'analysts',
    severity: 'info',
    status: 'sent',
    createdAt: daysAgo(1),
    sentAt: daysAgo(1),
    createdBy: 'Elena Vance',
    readByUserIds: ['usr-elena'],
  },
  {
    id: 'notif-4',
    title: 'Q4 maintenance window notice',
    message: 'Scheduled index compaction runs Sunday 03:00–03:15 UTC with zero chat downtime.',
    audience: 'all',
    severity: 'info',
    status: 'scheduled',
    createdAt: hoursAgo(6),
    scheduledFor: new Date(now + 48 * 3600_000).toISOString(),
    createdBy: 'Elena Vance',
    readByUserIds: [],
  },
  {
    id: 'notif-5',
    title: 'New Product Ops prompt templates',
    message: 'Updated suggested prompts for Product Operations workspace.',
    audience: 'all',
    severity: 'info',
    status: 'draft',
    createdAt: hoursAgo(9),
    createdBy: 'Marcus Chen',
    readByUserIds: [],
  },
];

export const feedbackRecords: FeedbackRecord[] = [
  {
    id: 'fb-1',
    messageId: 'msg-102',
    conversationId: 'conv-1',
    conversationTitle: 'WebSocket notification delivery & backoff',
    userId: 'usr-elena',
    userName: 'Elena Vance',
    rating: 'helpful',
    comment: 'Clear summary with exact backoff bounds.',
    sourceNames: ['Platform Architecture Wiki', 'Frontend Design System Repo'],
    questionExcerpt: 'How should our frontend handle WebSocket reconnects and ensure toast notifications never steal focus?',
    answerExcerpt: 'Connect to the edge WebSocket gateway, deduplicate by event.id, apply 1s–30s backoff, and render polite live regions.',
    reviewStatus: 'reviewed',
    createdAt: hoursAgo(2.4),
  },
  {
    id: 'fb-2',
    messageId: 'msg-901',
    conversationId: 'conv-archived-9',
    conversationTitle: 'SAML SSO metadata rotation',
    userId: 'usr-priya',
    userName: 'Priya Nair',
    rating: 'not_helpful',
    comment: 'Customer Support Transcripts source failed to sync so the latest November escalation steps were missing.',
    sourceNames: ['Customer Support Transcripts'],
    questionExcerpt: 'What were the November SAML rotation escalation steps?',
    answerExcerpt: 'Only historical October digest items were available during retrieval.',
    reviewStatus: 'pending',
    createdAt: hoursAgo(6.5),
  },
  {
    id: 'fb-3',
    messageId: 'msg-902',
    conversationId: 'conv-archived-10',
    conversationTitle: 'Rate limit thresholds for internal tools',
    userId: 'usr-marcus',
    userName: 'Marcus Chen',
    rating: 'helpful',
    comment: '',
    sourceNames: ['Platform Architecture Wiki'],
    questionExcerpt: 'What is the per-user sliding window rate limit on interactive chat?',
    answerExcerpt: 'Interactive chat endpoints enforce 60 requests per minute per authenticated user with a 15-second circuit cooldown.',
    reviewStatus: 'reviewed',
    createdAt: daysAgo(2),
  },
  {
    id: 'fb-4',
    messageId: 'msg-903',
    conversationId: 'conv-archived-11',
    conversationTitle: 'Credential masking in Admin UI',
    userId: 'usr-david',
    userName: 'David Lindqvist',
    rating: 'helpful',
    comment: 'Accurately cited Section 4.1 of the Security Handbook.',
    sourceNames: ['Security & RBAC Handbook'],
    questionExcerpt: 'Should connector settings expose connection strings to admins?',
    answerExcerpt: 'Secrets stay in server-side vaults; admin views may only show status, cadence, and masked identifiers.',
    reviewStatus: 'resolved',
    createdAt: daysAgo(4),
  },
  {
    id: 'fb-5',
    messageId: 'msg-904',
    conversationId: 'conv-archived-12',
    conversationTitle: 'Exporting monthly token metrics',
    userId: 'usr-priya',
    userName: 'Priya Nair',
    rating: 'not_helpful',
    comment: 'Would like clearer mention of whether prompt tokens and output tokens are summed.',
    sourceNames: ['Product Telemetry & KPI Spec'],
    questionExcerpt: 'Do exported token counts include system prompt overhead?',
    answerExcerpt: 'Token totals combine prompt context tokens and generated output tokens across the reporting window.',
    reviewStatus: 'pending',
    createdAt: daysAgo(5),
  },
];

export const auditLogs: AuditLogEntry[] = [
  {
    id: 'aud-1',
    actorId: 'usr-elena',
    actorName: 'Elena Vance',
    action: 'role.updated',
    targetUserId: 'usr-marcus',
    targetUserName: 'Marcus Chen',
    details: 'Changed role from member to analyst.',
    createdAt: daysAgo(14),
  },
  {
    id: 'aud-2',
    actorId: 'usr-elena',
    actorName: 'Elena Vance',
    action: 'status.updated',
    targetUserId: 'usr-hannah',
    targetUserName: 'Hannah Okafor',
    details: 'Set account status to inactive following team transfer.',
    createdAt: daysAgo(18),
  },
  {
    id: 'aud-3',
    actorId: 'usr-elena',
    actorName: 'Elena Vance',
    action: 'user.invited',
    targetUserId: 'usr-lucas',
    targetUserName: 'Lucas Meyer',
    details: 'Provisioned member seat for Solutions Architect.',
    createdAt: daysAgo(4),
  },
];

// Live token counters added as users chat during the session
export const sessionTokenUsageBySource: Record<string, number> = {
  'src-arch': 142_800,
  'src-sec': 98_450,
  'src-prod': 84_120,
  'src-repo': 61_340,
  'src-s3': 29_780,
};

export const roleQuotas: Record<UserRole, RoleQuota> = {
  member: { dailyTokenLimit: 25_000, dailyRequestLimit: 40 },
  analyst: { dailyTokenLimit: 75_000, dailyRequestLimit: 120 },
  admin: { dailyTokenLimit: 250_000, dailyRequestLimit: 500 },
};

export const userDailyUsage: Record<string, { date: string; tokensUsed: number; requestsUsed: number }> = {};

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getUserQuotaUsage(user: User): UserQuotaUsage {
  const today = todayUtc();
  const entry = userDailyUsage[user.id];
  const quota = roleQuotas[user.role] || roleQuotas.member;
  if (!entry || entry.date !== today) {
    return {
      date: today,
      tokensUsed: 0,
      requestsUsed: 0,
      dailyTokenLimit: quota.dailyTokenLimit,
      dailyRequestLimit: quota.dailyRequestLimit,
    };
  }
  return {
    date: today,
    tokensUsed: entry.tokensUsed,
    requestsUsed: entry.requestsUsed,
    dailyTokenLimit: quota.dailyTokenLimit,
    dailyRequestLimit: quota.dailyRequestLimit,
  };
}

export function checkUserQuota(user: User): { allowed: boolean; reason?: string } {
  const usage = getUserQuotaUsage(user);
  if (usage.requestsUsed >= usage.dailyRequestLimit) {
    return {
      allowed: false,
      reason: `Daily request limit reached (${usage.requestsUsed}/${usage.dailyRequestLimit} requests for ${user.role} role).`,
    };
  }
  if (usage.tokensUsed >= usage.dailyTokenLimit) {
    return {
      allowed: false,
      reason: `Daily token quota reached (${usage.tokensUsed.toLocaleString()}/${usage.dailyTokenLimit.toLocaleString()} tokens for ${user.role} role).`,
    };
  }
  return { allowed: true };
}

export function recordUserQueryUsage(userId: string, tokens: number) {
  const today = todayUtc();
  const prev = userDailyUsage[userId];
  if (!prev || prev.date !== today) {
    userDailyUsage[userId] = { date: today, tokensUsed: Math.max(0, tokens), requestsUsed: 1 };
  } else {
    prev.tokensUsed += Math.max(0, tokens);
    prev.requestsUsed += 1;
  }
}

export function recordTokenUsage(sourceIds: string[], tokens: number) {
  if (tokens <= 0) return;
  const targets = sourceIds.length > 0 ? sourceIds : ['src-arch'];
  const share = Math.round(tokens / targets.length);
  for (const id of targets) {
    sessionTokenUsageBySource[id] = (sessionTokenUsageBySource[id] ?? 0) + share;
  }
}

export function isUserEligibleForAudience(user: User, audience: NotificationAudience): boolean {
  if (audience === 'all') return true;
  if (audience === 'admins') return user.role === 'admin';
  if (audience === 'analysts') return user.role === 'admin' || user.role === 'analyst';
  return false;
}

function deriveDocFileMetadata(doc: DataSourceDocument): DataSourceDocument {
  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'document';
  const fileName = doc.fileName || `${slug}.md`;
  const extMatch = fileName.match(/\.([a-z0-9]+)$/i);
  const fileType = doc.fileType || (extMatch ? extMatch[1].toLowerCase() : 'md');
  const folderPath = doc.folderPath || 'root';
  const sizeBytes = doc.sizeBytes ?? Math.max(1024, doc.excerpt.length * 16);
  return {
    ...doc,
    folderPath,
    fileName,
    fileType,
    sizeBytes,
  };
}

export function sanitizeDataSource(src: DataSource): DataSource {
  const secretRec = apiConnectorSecrets.get(src.id);
  const safeApiConfig = src.apiConfig
    ? {
        baseUrl: src.apiConfig.baseUrl,
        endpointPath: src.apiConfig.endpointPath,
        method: src.apiConfig.method,
        queryTemplate: src.apiConfig.queryTemplate,
        bodyTemplate: src.apiConfig.bodyTemplate,
        responsePath: src.apiConfig.responsePath,
        authType: src.apiConfig.authType,
        authHeaderName: src.apiConfig.authHeaderName,
        hasAuthSecret: Boolean(secretRec?.authSecret && secretRec.authSecret.length > 0),
        customHeaderNames: secretRec?.customHeaders
          ? Object.keys(secretRec.customHeaders)
          : src.apiConfig.customHeaderNames || [],
        timeoutMs: src.apiConfig.timeoutMs,
        cacheTtlSeconds: src.apiConfig.cacheTtlSeconds,
        maxPayloadChars: src.apiConfig.maxPayloadChars,
        triggerMode: src.apiConfig.triggerMode,
        sampleKeywords: src.apiConfig.sampleKeywords || [],
        lastTestStatus: src.apiConfig.lastTestStatus ?? null,
        lastTestLatencyMs: src.apiConfig.lastTestLatencyMs ?? null,
        lastTestedAt: src.apiConfig.lastTestedAt ?? null,
      }
    : undefined;

  return {
    id: src.id,
    name: src.name,
    type: src.type,
    status: src.status,
    scope: src.scope,
    syncSchedule: src.syncSchedule,
    documentCount: src.documentCount,
    lastSyncAt: src.lastSyncAt,
    errorMessage: src.errorMessage,
    description: src.description,
    apiConfig: safeApiConfig,
    documents: src.documents.map((doc) => {
      const normalized = deriveDocFileMetadata(doc);
      return {
        id: normalized.id,
        title: normalized.title,
        section: normalized.section,
        folderPath: normalized.folderPath,
        fileName: normalized.fileName,
        fileType: normalized.fileType,
        sizeBytes: normalized.sizeBytes,
        updatedAt: normalized.updatedAt,
        excerpt: normalized.excerpt,
        url: normalized.url,
      };
    }),
  };
}

const RELATIONSHIP_TOPICS: Array<{ label: string; terms: string[] }> = [
  { label: 'RBAC & permissions', terms: ['rbac', 'permission', 'role', 'authorization', 'access'] },
  { label: 'Audit & compliance', terms: ['audit', 'immutable', 'retention', 'csv', 'export'] },
  { label: 'Secret & token security', terms: ['secret', 'vault', 'token', 'saml', 'sso', 'credential'] },
  { label: 'Real-time & notifications', terms: ['websocket', 'notification', 'toast', 'sse', 'event_id', 'backoff'] },
  { label: 'Quotas & rate limits', terms: ['quota', 'rate', 'limit', 'circuit', 'cooldown', 'budget'] },
  { label: 'Telemetry & feedback triage', terms: ['wau', 'mau', 'telemetry', 'feedback', 'triage', 'sla'] },
  { label: 'UI accessibility & drawers', terms: ['drawer', 'focus', 'aria', 'accessibility', 'citation', 'escape'] },
];

function computeVectorCosine(a: number[], b: number[]): number {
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

export function buildKnowledgeGraph(): KnowledgeGraphData {
  const nodes: KnowledgeGraphNode[] = [];
  const links: KnowledgeGraphLink[] = [];

  const flatDocs: Array<{ src: DataSource; doc: DataSourceDocument; text: string }> = [];

  for (const src of dataSources) {
    nodes.push({
      id: src.id,
      kind: 'source',
      label: src.name,
      sourceId: src.id,
      sourceName: src.name,
      sourceType: src.type,
      status: src.status,
      documentCount: src.documentCount,
      updatedAt: src.lastSyncAt,
    });

    for (const rawDoc of src.documents) {
      const doc = deriveDocFileMetadata(rawDoc);
      nodes.push({
        id: doc.id,
        kind: 'document',
        label: doc.fileName || doc.title,
        sourceId: src.id,
        sourceName: src.name,
        sourceType: src.type,
        folderPath: doc.folderPath,
        fileName: doc.fileName,
        section: doc.section,
        excerpt: doc.excerpt,
        updatedAt: doc.updatedAt,
      });

      links.push({
        id: `link-contains-${src.id}-${doc.id}`,
        source: src.id,
        target: doc.id,
        kind: 'contains',
        strength: 0.9,
        reason: `Indexed in ${src.name} (${doc.folderPath || 'root'})`,
      });

      flatDocs.push({
        src,
        doc: rawDoc,
        text: `${doc.title} ${doc.section} ${doc.folderPath || ''} ${doc.excerpt}`.toLowerCase(),
      });
    }
  }

  // Pairwise document interconnection links across topics & semantic embeddings
  for (let i = 0; i < flatDocs.length; i++) {
    for (let j = i + 1; j < flatDocs.length; j++) {
      const a = flatDocs[i];
      const b = flatDocs[j];

      const matchedTopics = RELATIONSHIP_TOPICS.filter(
        (topic) =>
          topic.terms.some((t) => a.text.includes(t)) &&
          topic.terms.some((t) => b.text.includes(t))
      );

      let cosine = 0;
      if (a.doc.embedding && b.doc.embedding) {
        cosine = Math.max(0, computeVectorCosine(a.doc.embedding, b.doc.embedding));
      }

      const crossSource = a.src.id !== b.src.id;
      if (matchedTopics.length > 0 || cosine >= 0.62) {
        const strength = Math.min(
          1,
          Math.max(
            0.35,
            matchedTopics.length * 0.28 + (crossSource ? 0.14 : 0.05) + cosine * 0.35
          )
        );
        const reason =
          matchedTopics.length > 0
            ? `Shared concept: ${matchedTopics.map((t) => t.label).slice(0, 2).join(' · ')}`
            : `Semantic similarity (${Math.round(cosine * 100)}%)`;

        links.push({
          id: `link-rel-${a.doc.id}-${b.doc.id}`,
          source: a.doc.id,
          target: b.doc.id,
          kind: 'related',
          strength: Number(strength.toFixed(2)),
          reason,
        });
      }
    }
  }

  return {
    nodes,
    links,
    generatedAt: new Date().toISOString(),
  };
}

export function buildAnalytics(range: DateRangePreset): AnalyticsSummary {
  const multiplier = range === '7d' ? 0.32 : range === '30d' ? 1 : 2.65;
  const dayCount = range === '7d' ? 7 : range === '30d' ? 14 : 18;
  const periodLabel =
    range === '7d'
      ? 'Last 7 days (UTC)'
      : range === '30d'
        ? 'Last 30 days (UTC)'
        : 'Last 90 days (UTC)';

  const tokensBySource = dataSources.map((src) => {
    const base = sessionTokenUsageBySource[src.id] ?? 18_000;
    const tokens = Math.round(base * multiplier);
    return {
      sourceId: src.id,
      sourceName: src.name,
      sourceType: src.type,
      tokens,
      queries: Math.max(12, Math.round(tokens / 640)),
    };
  });

  const totalTokens = tokensBySource.reduce((acc, item) => acc + item.tokens, 0);
  const totalQueries = tokensBySource.reduce((acc, item) => acc + item.queries, 0);

  const usageTimeline = Array.from({ length: dayCount }, (_, idx) => {
    const daysBack = dayCount - 1 - idx;
    const d = new Date(now - daysBack * 86400_000);
    const wave = 0.78 + 0.35 * Math.sin(idx * 0.75 + 0.4) + (idx === dayCount - 1 ? 0.14 : 0);
    const dayTokens = Math.round((totalTokens / dayCount) * wave);
    return {
      date: d.toISOString().slice(0, 10),
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      tokens: dayTokens,
      queries: Math.max(8, Math.round(dayTokens / 620)),
      activeUsers: Math.min(users.length, Math.max(2, Math.round(3 + (idx % 3)))),
    };
  });

  const helpful = feedbackRecords.filter((f) => f.rating === 'helpful').length;
  const notHelpful = feedbackRecords.filter((f) => f.rating === 'not_helpful').length;
  const pendingReview = feedbackRecords.filter((f) => f.reviewStatus === 'pending').length;
  const totalFeedbackCount = helpful + notHelpful;
  const helpfulRate = totalFeedbackCount > 0 ? Math.round((helpful / totalFeedbackCount) * 100) : 100;

  const activeUsersCount = users.filter((u) => u.status === 'active').length;

  return {
    range,
    periodLabel,
    dataFreshness: `Updated ${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })} UTC · Persistent store`,
    kpis: {
      totalUsers: users.length,
      monthlyActiveUsers: Math.max(activeUsersCount, users.filter((u) => u.status !== 'invited').length),
      weeklyActiveUsers: activeUsersCount,
      totalTokens,
      avgTokensPerAnswer: totalQueries > 0 ? Math.round(totalTokens / totalQueries) : 0,
      helpfulRate,
      totalFeedbackCount,
    },
    tokensBySource,
    usageTimeline,
    feedbackBreakdown: {
      helpful,
      notHelpful,
      pendingReview,
    },
    recentFeedback: feedbackRecords.slice(0, 6),
    roleQuotas: { ...roleQuotas },
  };
}

export function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

// --- Real Disk Persistence Layer (.data/kestrel-db.json) ---
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'kestrel-db.json');

interface PersistedSnapshot {
  users: User[];
  passwordHashes: Record<string, string>;
  apiConnectorSecrets?: Record<string, ApiConnectorSecretRecord>;
  dataSources: DataSource[];
  suggestedPrompts: SuggestedPrompt[];
  savedPrompts: SavedPrompt[];
  conversations: Conversation[];
  notifications: NotificationRecord[];
  feedbackRecords: FeedbackRecord[];
  auditLogs: AuditLogEntry[];
  sessionTokenUsageBySource: Record<string, number>;
  roleQuotas: Record<UserRole, RoleQuota>;
  userDailyUsage: Record<string, { date: string; tokensUsed: number; requestsUsed: number }>;
}

const DEFAULT_SEEDED_DOCS_BY_SOURCE = new Map<string, DataSourceDocument[]>(
  dataSources.map((s) => [s.id, s.documents.map((d) => ({ ...d }))])
);

function replaceArrayContents<T>(target: T[], next: T[]) {
  target.splice(0, target.length, ...next);
}

function loadPersistedState() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      flushPersistedState();
      return;
    }
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedSnapshot>;

    if (Array.isArray(parsed.users) && parsed.users.length > 0) {
      const migratedUsers = parsed.users.map((u) => ({
        ...u,
        avatarUrl: resolveUserAvatarUrl(u.id, u.avatarUrl),
      }));
      replaceArrayContents(users, migratedUsers);
    }
    if (parsed.passwordHashes && typeof parsed.passwordHashes === 'object') {
      userPasswordHashes.clear();
      for (const [uid, hash] of Object.entries(parsed.passwordHashes)) {
        userPasswordHashes.set(uid, hash);
      }
    }
    if (parsed.apiConnectorSecrets && typeof parsed.apiConnectorSecrets === 'object') {
      apiConnectorSecrets.clear();
      for (const [sid, rec] of Object.entries(parsed.apiConnectorSecrets)) {
        if (rec && typeof rec === 'object') {
          apiConnectorSecrets.set(sid, rec);
        }
      }
    }
    if (Array.isArray(parsed.dataSources) && parsed.dataSources.length > 0) {
      const hydrated = parsed.dataSources.map((src) => {
        const seededDocs = DEFAULT_SEEDED_DOCS_BY_SOURCE.get(src.id) || [];
        const seededById = new Map(seededDocs.map((d) => [d.id, d]));
        const existingIds = new Set(src.documents.map((d) => d.id));
        const mergedDocs = [
          ...src.documents.map((doc) => {
            const seedMatch = seededById.get(doc.id);
            return deriveDocFileMetadata({
              ...doc,
              folderPath: doc.folderPath || seedMatch?.folderPath,
              fileName: doc.fileName || seedMatch?.fileName,
              fileType: doc.fileType || seedMatch?.fileType,
              sizeBytes: doc.sizeBytes ?? seedMatch?.sizeBytes,
            });
          }),
          ...seededDocs.filter((sd) => !existingIds.has(sd.id)),
        ];
        return { ...src, documents: mergedDocs };
      });
      replaceArrayContents(dataSources, hydrated);
    }
    if (Array.isArray(parsed.suggestedPrompts)) {
      replaceArrayContents(suggestedPrompts, parsed.suggestedPrompts);
    }
    if (Array.isArray(parsed.savedPrompts) && parsed.savedPrompts.length > 0) {
      const normalized: SavedPrompt[] = parsed.savedPrompts.map((p) => {
        const isSystem = p.scope ? p.scope === 'system' : p.id.startsWith('lib-');
        const owner = users.find((u) => u.id === p.userId);
        const approvalStatus = p.approvalStatus
          ? p.approvalStatus
          : isSystem
            ? 'approved'
            : 'private';
        const favoritedByUserIds = Array.isArray(p.favoritedByUserIds)
          ? p.favoritedByUserIds
          : p.isFavorite && p.userId
            ? [p.userId]
            : [];
        return {
          ...p,
          category: p.category === 'Technical Analysis' ? ('Technical' as const) : p.category,
          scope: isSystem ? ('system' as const) : ('user' as const),
          approvalStatus,
          createdByName: p.createdByName || owner?.name || (isSystem ? 'System Admin' : 'Workspace User'),
          favoritedByUserIds,
        };
      });
      const hasResearch = normalized.some((p) => p.category === 'Research');
      const researchSeed = savedPrompts.find((p) => p.id === 'lib-6');
      if (!hasResearch && researchSeed) {
        normalized.push(researchSeed);
      }
      for (const seedId of ['lib-7', 'lib-8', 'pl-req-1']) {
        if (!normalized.some((p) => p.id === seedId)) {
          const seedItem = savedPrompts.find((p) => p.id === seedId);
          if (seedItem) normalized.push(seedItem);
        }
      }
      replaceArrayContents(savedPrompts, normalized);
    }
    if (Array.isArray(parsed.conversations)) {
      replaceArrayContents(conversations, parsed.conversations);
    }
    if (Array.isArray(parsed.notifications)) {
      replaceArrayContents(notifications, parsed.notifications);
    }
    if (Array.isArray(parsed.feedbackRecords)) {
      replaceArrayContents(feedbackRecords, parsed.feedbackRecords);
    }
    if (Array.isArray(parsed.auditLogs)) {
      replaceArrayContents(auditLogs, parsed.auditLogs);
    }
    if (parsed.sessionTokenUsageBySource && typeof parsed.sessionTokenUsageBySource === 'object') {
      Object.assign(sessionTokenUsageBySource, parsed.sessionTokenUsageBySource);
    }
    if (parsed.roleQuotas && typeof parsed.roleQuotas === 'object') {
      Object.assign(roleQuotas, parsed.roleQuotas);
    }
    if (parsed.userDailyUsage && typeof parsed.userDailyUsage === 'object') {
      Object.assign(userDailyUsage, parsed.userDailyUsage);
    }
  } catch (err) {
    console.error('Failed to load persisted state, using defaults:', err);
  }
}

export function flushPersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const snapshot: PersistedSnapshot = {
      users,
      passwordHashes: Object.fromEntries(userPasswordHashes.entries()),
      apiConnectorSecrets: Object.fromEntries(apiConnectorSecrets.entries()),
      dataSources,
      suggestedPrompts,
      savedPrompts,
      conversations,
      notifications,
      feedbackRecords,
      auditLogs,
      sessionTokenUsageBySource,
      roleQuotas,
      userDailyUsage,
    };
    const tempPath = `${DB_FILE}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tempPath, DB_FILE);
  } catch (err) {
    console.error('Failed to persist Kestrel DB snapshot:', err);
  }
}

let persistTimer: NodeJS.Timeout | null = null;
export function persistState() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushPersistedState();
  }, 120);
}

loadPersistedState();
