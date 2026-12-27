import type {
  Citation,
  DataSource,
  DataSourceDocument,
  ResponseStyle,
} from '../src/shared/types';

interface CuratedDemoEntry {
  id: string;
  keywords: string[];
  minScore: number;
  preferredDocIds: string[];
  answer: Record<ResponseStyle, string>;
  followUps: string[];
}

const DEMO_QA_BANK: CuratedDemoEntry[] = [
  {
    id: 'ws-lifecycle',
    keywords: [
      'websocket',
      'notification',
      'delivery',
      'lifecycle',
      'reconnect',
      'reconnection',
      'backoff',
      'duplicate',
      'event_id',
      'jitter',
      'port 3000',
    ],
    minScore: 2,
    preferredDocIds: ['doc-arch-1', 'doc-arch-3', 'doc-repo-1'],
    answer: {
      balanced: `Our real-time notification pipeline follows a strict edge-gateway lifecycle to guarantee reliable delivery without duplicate UI alerts:

1. **Connection Termination & Auth**: All client WebSocket connections terminate at the edge gateway on **port 3000**, authenticating via the active session token during the HTTP upgrade handshake [1].
2. **Envelope & Event Deduplication**: Broadcast events conform to the event-bus contract (carrying \`schemaVersion\`, a stable \`event_id\`, audience scope, and severity) [2]. Clients track processed \`event_id\` keys so replayed payloads after transient reconnects are safely ignored [1].
3. **Bounded Exponential Backoff**: On unexpected socket drops, clients reconnect using exponential backoff bounded between **1 second and 30 seconds** with randomized jitter to prevent thundering-herd spikes [1].
4. **Accessible UI Presentation**: Incoming notification toasts render inside an \`aria-live="polite"\` region so announcements never steal keyboard focus from the active chat composer [3].`,
      concise: `**WebSocket Delivery Lifecycle Summary**
- **Termination & Auth**: Edge gateway terminates sockets on **port 3000** using session-token upgrade auth [1].
- **Deduplication**: Clients deduplicate incoming payloads via stable \`event_id\` keys [1][2].
- **Reconnection Backoff**: Exponential backoff from **1s to 30s** with jitter on disconnect [1].
- **Toast Behavior**: Alerts use \`aria-live="polite"\` so composer focus is never disrupted [3].`,
      technical: `### Edge WebSocket Lifecycle & Deduplication Spec

- **Ingress & Upgrade (\`edge-gateway/realtime/websocket-lifecycle.md\`)**:
  - Listener port: \`3000\` (edge termination) [1].
  - Auth: Session token validated at WebSocket \`Upgrade\` handshake before subscribing the socket to user/role channels [1].
- **Payload Contract (\`service-mesh/contracts/event-bus-slos.yaml\`)**:
  - Required fields: \`schemaVersion\`, \`event_id\`, \`audience\`, \`severity\` [2].
  - Deduplication key: clients maintain an idempotency set keyed by \`event_id\` to discard duplicate deliveries across reconnects [1].
- **Reconnect State Machine**:
  - Delay formula: \`min(30_000ms, 1000ms * 2^attempt) + jitter\` [1].
- **UI Accessibility Contract**:
  - Rendered via \`aria-live="polite"\` without shifting \`document.activeElement\` [3].`,
    },
    followUps: [
      'What latency SLOs apply to SSE streaming and event fan-out?',
      'How does the API gateway handle circuit breaking on upstream failures?',
      'What accessibility rules apply to modal dialogs and drawers?',
    ],
  },
  {
    id: 'rbac-audit',
    keywords: [
      'rbac',
      'authorization',
      'authorize',
      'permission',
      'permissions',
      'role',
      'audit',
      'admin route',
      'administrative',
      'secret',
      'vault',
      'credential',
      'isolation',
    ],
    minScore: 2,
    preferredDocIds: ['doc-sec-1', 'doc-sec-2', 'doc-sec-3'],
    answer: {
      balanced: `Administrative access and secret governance follow a defense-in-depth enforcement model:

- **Server-Side Authorization Boundaries**: Client-side route guards and hidden navigation links are strictly UX conveniences. Every administrative read and mutation API endpoint independently verifies the caller's authenticated session and required permission claim (such as \`admin:users\`, \`admin:sources\`, or \`admin:dashboard\`) on the server [1].
- **Immutable Audit Trail**: Every RBAC role change, user status transition, quota modification, or password reset writes an immutable \`AuditLogEntry\` recording \`actorId\`, \`action\`, \`targetUserId\`, timestamp, and change diff summary [1][3].
- **Zero Browser Secret Exposure**: Data-source OAuth tokens, service account keys, and DSNs remain inside server-side vaults; administrative inspection views display sync status, cadence, and masked identifiers only [2].`,
      concise: `**RBAC & Secret Isolation Rules**
- **Server-Side Enforcement**: UI route guards are UX-only; every admin read/write endpoint validates session + permission claims server-side [1].
- **Immutable Audits**: Role, status, quota, and password changes emit an \`AuditLogEntry\` (\`actorId\`, \`action\`, \`targetUserId\`, \`timestamp\`, \`diff\`) [1][3].
- **Vault Isolation**: OAuth tokens and DSNs never leave server-side vaults; browsers only see masked metadata [2].`,
      technical: `### Authorization & Audit Schema Specification

1. **Middleware Gate (\`policies/access-control/rbac-policy-v4.md\`)**:
   - \`requireAuth\` resolves session identity; \`requirePermission(claim)\` rejects unauthorized callers with HTTP \`403\` regardless of frontend routing state [1].
2. **Audit Event Payload (\`audit/schemas/audit-event-schema.json\`)**:
   - Required fields: \`actorId\`, \`action\`, \`targetUserId\`, \`createdAt\` (ISO-8601), and \`details\` diff summary [3].
3. **Credential Vault (\`vault/secrets/secret-isolation-standard.md\`)**:
   - Connector secrets stay server-side; \`/api/admin/sources\` returns \`status\`, \`syncSchedule\`, \`scope\`, and \`documents\` without credential fields [2].`,
    },
    followUps: [
      'What fields are required in every AuditLogEntry record?',
      'How are data source credentials protected in the admin inspector?',
      'Which customer support tickets relate to SAML and workspace permissions?',
    ],
  },
  {
    id: 'wau-token-kpi',
    keywords: [
      'wau',
      'mau',
      'weekly active',
      'monthly active',
      'token',
      'accounting',
      'quota',
      'quotas',
      'reporting window',
      'telemetry',
      'kpi',
      'satisfaction',
      'q4',
    ],
    minScore: 2,
    preferredDocIds: ['doc-prod-1', 'doc-prod-3', 'doc-prod-2'],
    answer: {
      balanced: `Here is how Kestrel calculates active engagement, token accounting, and role quotas across reporting windows:

- **Weekly Active Users (WAU) & MAU**: WAU counts distinct authenticated accounts that submit at least one chat prompt within the trailing **7-day UTC window** (and MAU applies the corresponding 30-day UTC window) [1].
- **Total Token Accounting**: Reported token totals combine both **prompt context tokens** (system prompt, retrieved RAG excerpts, and conversation history) and **generated output tokens** across the selected preset window (\`7d\`, \`30d\`, or \`90d\`) [1].
- **Role-Based Daily Quotas**: Daily request and token ceilings are enforced per role across \`member\`, \`analyst\`, and \`admin\` tiers to balance interactive responsiveness with predictable budget controls [2].`,
      concise: `**Telemetry & Quota Definitions**
- **WAU**: Distinct authenticated users submitting \`>= 1\` prompt in the trailing **7-day UTC window** [1].
- **Token Totals**: Sum of prompt context tokens + generated output tokens over the selected window [1].
- **Role Quotas**: Daily token and request ceilings enforced per \`member\`, \`analyst\`, and \`admin\` tier [2].`,
      technical: `### Telemetry KPI & Quota Matrix

- **Metric Calculation (\`telemetry/kpis/token-accounting-spec.md\`)**:
  - \`WAU = count(distinct userId where promptCount >= 1 in [now - 7d UTC, now])\` [1].
  - \`totalTokens = promptContextTokens + completionOutputTokens\` aggregated per source and timeline bucket [1].
- **Quota Enforcement (\`telemetry/reports/q4-role-quotas.csv\`)**:
  - Pre-flight quota checks run before chat execution on \`member\`, \`analyst\`, and \`admin\` tiers, returning updated \`UserQuotaUsage\` counters in the \`done\` payload [2].`,
    },
    followUps: [
      'How does the 48-hour negative feedback triage workflow operate?',
      'How are prompt and completion tokens attributed per data source?',
      'What triggers circuit breaking when upstream limits are reached?',
    ],
  },
  {
    id: 'circuit-breaker',
    keywords: [
      'circuit',
      'breaker',
      'circuit-breaker',
      'rate limit',
      'rate-limit',
      'failure mode',
      'upstream',
      'cooldown',
      '60 requests',
      '15-second',
      'slo',
      'latency',
      '950ms',
    ],
    minScore: 2,
    preferredDocIds: ['doc-arch-2', 'doc-arch-3', 'doc-arch-1'],
    answer: {
      balanced: `Our edge gateway combines per-user rate limiting with upstream circuit-breaker protection:

- **Interactive Rate Limit**: Chat endpoints enforce a sliding-window limit of **60 requests per minute** per authenticated user [1].
- **Circuit Breaker & Backoff**: When upstream AI model endpoints fail or return transient errors, the gateway applies exponential retry followed by a **15-second circuit cooldown**, surfacing explicit recovery options rather than hanging the UI [1].
- **Latency Budget**: Primary SSE streams target a **p95 time-to-first-token under 950ms**, keeping interactive chat responsive even under burst load [2].`,
      concise: `**Rate Limiting & Circuit Breaker Policy**
- **User Limit**: Sliding window of **60 req/min** per authenticated user [1].
- **Failure Handling**: Exponential retry with a **15-second circuit cooldown** and explicit recovery prompts [1].
- **Latency SLO**: SSE time-to-first-token p95 **< 950ms** [2].`,
      technical: `### Edge Gateway Traffic & Fault-Tolerance Contract

- **Rate Limiter (\`edge-gateway/traffic/rate-limiting-circuit-breaker.md\`)**:
  - Sliding window: \`60 RPM / userId\` [1].
  - Upstream fault policy: exponential backoff retry + \`15s\` open-circuit cooldown before failing fast with actionable recovery guidance [1].
- **Streaming SLO (\`service-mesh/contracts/event-bus-slos.yaml\`)**:
  - SSE TTFT p95 target: \`< 950ms\` [2].`,
    },
    followUps: [
      'How do WebSocket clients handle reconnection after a gateway drop?',
      'What daily token quotas protect against runaway usage?',
      'How are SSE streaming chunks structured?',
    ],
  },
  {
    id: 'accessibility-ui',
    keywords: [
      'accessibility',
      'accessible',
      'toast',
      'drawer',
      'focus',
      'aria-live',
      'escape',
      'keyboard',
      'citation',
      'quick peek',
      'design system',
    ],
    minScore: 2,
    preferredDocIds: ['doc-repo-1', 'doc-repo-2'],
    answer: {
      balanced: `The Frontend Design System defines strict keyboard and screen-reader rules so overlays and live updates never disrupt the user's workflow:

- **Non-Intrusive Live Toasts**: Notification toasts must announce updates via \`aria-live="polite"\` and **never steal focus** from an active chat textarea or form input [1].
- **Slide-Over Drawers & Modals**: Every modal and drawer must trap keyboard focus while open, support **Escape** key dismissal, and cleanly restore focus to the triggering element on close [1].
- **Citation Quick Peek**: Hovering or focusing an inline citation chip opens a non-blocking **Quick Peek** snippet card (dismissible via Escape), while clicking opens the full left-anchored \`SourceDrawer\` with repository context [2].`,
      concise: `**Frontend Accessibility Requirements**
- **Toasts**: Use \`aria-live="polite"\`; never steal focus from the active composer [1].
- **Drawers & Modals**: Trap focus, support \`Escape\` dismissal, and restore trigger focus on close [1].
- **Citations**: Hover/focus triggers non-blocking Quick Peek; click opens \`SourceDrawer\` [2].`,
      technical: `### UI Focus & Interaction Contracts

- **Toast & Overlay Contract (\`docs/accessibility/drawer-toast-focus.md\`)**:
  - Toasts: \`aria-live="polite"\`, zero programmatic \`.focus()\` steals [1].
  - Dialogs/Drawers: \`role="dialog" aria-modal="true"\`, \`Escape\` listener, and focus restoration [1].
- **Citation Component (\`components/chat/citation-card-contract.tsx\`)**:
  - Hover / \`onFocus\` reveals floating Quick Peek snippet; \`onClick\` opens \`SourceDrawer\` for full document inspection [2].`,
    },
    followUps: [
      'How are real-time WebSocket notifications delivered to the toast system?',
      'What features are included in the Source Explorer inside the drawer?',
      'Can users navigate citation chips with keyboard only?',
    ],
  },
  {
    id: 'feedback-triage-s3',
    keywords: [
      'feedback',
      'triage',
      '48',
      '48-hour',
      'not helpful',
      'negative',
      'sla',
      'escalation',
      'support transcript',
      'saml',
      'digest',
      'pending review',
    ],
    minScore: 2,
    preferredDocIds: ['doc-prod-2', 'doc-s3-1', 'doc-s3-2'],
    answer: {
      balanced: `Kestrel closes the loop between user feedback, support escalations, and repository indexing quality:

- **48-Hour Triage SLA**: Whenever a user submits a **"Not helpful"** rating with commentary, the entry moves into the **Pending Review** queue. Analysts inspect the original prompt, active data sources, and generated excerpt to refine indexing or suggested prompts within **48 hours** [1].
- **Recurring Support Themes**: Recent Q4 support escalation digests highlight three primary enterprise pain points: **SSO SAML metadata rotation**, **workspace-level source permissions**, and **exporting monthly token audit reports to CSV** [2][3].`,
      concise: `**Feedback Triage & Escalation Summary**
- **Review SLA**: Negative ratings with comments enter \`Pending Review\` and are triaged within **48 hours** [1].
- **Top Support Themes**: SSO SAML rotation, workspace source permissions, and CSV token audit exports [2][3].`,
      technical: `### Feedback SLA & Support Escalation Signals

- **Triage Workflow (\`operations/triage/feedback-triage-sla.md\`)**:
  - Status lifecycle: \`pending\` → \`reviewed\` → \`resolved\` within a **48-hour SLA** [1].
- **Escalation Clusters (\`partitions/2026-11/digest-2026-11.md\` & \`saml-permission-tickets.csv\`)**:
  - High-frequency tickets: SAML metadata rotation, RBAC/workspace source scoping, and CSV export formatting [2][3].`,
    },
    followUps: [
      'What RBAC controls govern workspace source permissions?',
      'How are monthly token reports calculated in telemetry?',
      'Which S3 partition caused the recent sync timeout?',
    ],
  },
  {
    id: 'cross-source-research',
    keywords: [
      'overlapping',
      'synthesize',
      'synthesis',
      'cross-source',
      'compare',
      'research',
      'dependencies',
      'architecture',
      'handbook',
      'all sources',
    ],
    minScore: 2,
    preferredDocIds: ['doc-arch-1', 'doc-sec-1', 'doc-repo-1', 'doc-prod-1'],
    answer: {
      balanced: `Cross-referencing the **Platform Architecture Wiki**, **Security & RBAC Handbook**, **Product Telemetry Spec**, and **Frontend Design System** reveals four core architectural dependencies:

1. **Authenticated Real-Time Delivery**: The WebSocket edge gateway on port 3000 requires valid session tokens during upgrade and uses \`event_id\` deduplication [1], while frontend toasts must announce those events with \`aria-live="polite"\` so composer focus stays intact [3].
2. **Server-Authoritative RBAC & Telemetry**: Administrative views enforce permission claims server-side and log immutable diffs [2], directly governing who can configure data sources and role-based token quotas [4].
3. **End-to-End Observability**: Streaming latency SLOs (<950ms TTFT) and sliding-window limits ensure consistent delivery across all grounded citations and user feedback loops [1][4].`,
      concise: `**Cross-Source Synthesis**
- **Realtime → UI**: Port-3000 WebSocket events (\`event_id\` deduped) [1] render via non-focus-stealing \`aria-live="polite"\` toasts [3].
- **Security → Telemetry**: Server-side RBAC + immutable audit logs [2] protect source vaults and govern daily token/WAU quota enforcement [4].`,
      technical: `### Cross-Repository Dependency Matrix

| Layer | Primary Contract | Cross-Source Dependency |
|---|---|---|
| **Edge Realtime** | Port 3000 WS + \`event_id\` dedup [1] | Drives non-blocking \`aria-live="polite"\` UI toasts [3] |
| **Security & RBAC** | Server-side claims + \`AuditLogEntry\` [2] | Gates admin endpoints & isolates vault secrets [2] |
| **Telemetry & Quotas** | 7-day UTC WAU + prompt/output tokens [4] | Enforces per-tier limits before SSE stream execution [4] |`,
    },
    followUps: [
      'Show me the RBAC audit schema details.',
      'How are WebSocket reconnection delays bounded?',
      'What is the review SLA for negative answer feedback?',
    ],
  },
];

function scoreDocument(
  src: DataSource,
  doc: DataSourceDocument,
  terms: string[],
  rawLower: string
): number {
  const pathText = `${doc.folderPath || ''}/${doc.fileName || ''}`.toLowerCase();
  const haystack =
    `${src.name} ${src.type} ${doc.title} ${doc.section} ${pathText} ${doc.excerpt}`.toLowerCase();

  let score = 0;
  if (doc.fileName && rawLower.includes(doc.fileName.toLowerCase())) {
    score += 6;
  }
  if (doc.folderPath && rawLower.includes(doc.folderPath.toLowerCase())) {
    score += 4;
  }
  if (rawLower.includes(doc.title.toLowerCase())) {
    score += 5;
  }
  if (rawLower.includes(src.name.toLowerCase())) {
    score += 2.5;
  }

  for (const term of terms) {
    if (haystack.includes(term)) {
      score += 1;
    }
  }
  return score;
}

export function buildDemoGroundedResponse(params: {
  prompt: string;
  activeSources: DataSource[];
  allSources: DataSource[];
  selectedDocIds?: string[];
  responseStyle: ResponseStyle;
}): {
  answerText: string;
  matchedDocs: Array<{ src: DataSource; doc: DataSourceDocument }>;
  followUpSuggestions: string[];
} {
  const { prompt, activeSources, allSources, selectedDocIds, responseStyle } = params;
  const rawLower = prompt.toLowerCase();
  const terms = rawLower
    .split(/[^a-z0-9_-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 2);

  const hasDocScope = Array.isArray(selectedDocIds) && selectedDocIds.length > 0;
  const docIdSet = new Set(selectedDocIds || []);

  const rawPool = activeSources.length > 0 ? activeSources : allSources;
  const searchPool: DataSource[] = hasDocScope
    ? rawPool
        .map((src) => ({
          ...src,
          documents: src.documents.filter((d) => docIdSet.has(d.id)),
        }))
        .filter((src) => src.documents.length > 0)
    : rawPool;

  // Fallback to allSources filtered by docIdSet if user scoped specific docs before toggling their parent source
  const scopedPool: DataSource[] =
    hasDocScope && searchPool.length === 0
      ? allSources
          .map((src) => ({
            ...src,
            documents: src.documents.filter((d) => docIdSet.has(d.id)),
          }))
          .filter((src) => src.documents.length > 0)
      : searchPool;

  // 1. Check curated hardcoded Q&A matches first (respecting doc-level scoping when active)
  let bestCurated: CuratedDemoEntry | null = null;
  let bestCuratedScore = 0;

  for (const entry of DEMO_QA_BANK) {
    let hits = 0;
    for (const kw of entry.keywords) {
      if (rawLower.includes(kw)) {
        hits += kw.includes(' ') ? 2 : 1;
      }
    }
    if (hits >= entry.minScore && hits > bestCuratedScore) {
      if (hasDocScope) {
        const overlapsScope = entry.preferredDocIds.some((id) => docIdSet.has(id));
        if (!overlapsScope) continue;
      }
      bestCuratedScore = hits;
      bestCurated = entry;
    }
  }

  if (bestCurated) {
    const docPool = scopedPool;
    const resolvedDocs: Array<{ src: DataSource; doc: DataSourceDocument }> = [];

    for (const docId of bestCurated.preferredDocIds) {
      for (const src of docPool) {
        const found = src.documents.find((d) => d.id === docId);
        if (found) {
          resolvedDocs.push({ src, doc: found });
          break;
        }
      }
    }

    // Also include from allSources if user had a narrower non-doc-scoped selection so citations stay valid
    if (resolvedDocs.length === 0 && !hasDocScope) {
      for (const docId of bestCurated.preferredDocIds) {
        for (const src of allSources) {
          const found = src.documents.find((d) => d.id === docId);
          if (found) {
            resolvedDocs.push({ src, doc: found });
            break;
          }
        }
      }
    }

    return {
      answerText: bestCurated.answer[responseStyle] || bestCurated.answer.balanced,
      matchedDocs: resolvedDocs,
      followUpSuggestions: bestCurated.followUps,
    };
  }

  // 2. Score all candidate documents in active sources / scoped docs
  const scored = scopedPool
    .flatMap((src) =>
      src.documents.map((doc) => ({
        src,
        doc,
        score: scoreDocument(src, doc, terms, rawLower) + (hasDocScope ? 0.5 : 0),
      }))
    )
    .sort((a, b) => b.score - a.score);

  const topMatches = scored.filter((item) => item.score > 0).slice(0, 3);

  // If active sources had no keyword match, check if user asked a general greeting or general query
  if (topMatches.length === 0) {
    const activeNames = activeSources.map((s) => s.name);
    const generalReply =
      activeSources.length > 0
        ? `Based on your active workspace repositories (**${activeNames.join('**, **')}**), I can help you explore architecture specs, RBAC security policies, telemetry KPIs, UI accessibility contracts, and support transcripts.\n\nHere are a few specific topics indexed in your selected sources:\n- **WebSocket & Edge Gateway**: Port 3000 termination, \`event_id\` deduplication, 1s–30s jittered backoff, and 15s circuit-breaker cooldown.\n- **Security & RBAC**: Server-side permission enforcement, immutable \`AuditLogEntry\` diffs, and vault secret isolation.\n- **Telemetry & Design System**: WAU/token accounting, 48-hour feedback triage, and \`aria-live="polite"\` UI contracts.\n\nTry asking a specific question about any of these areas or select a document from **Source Explorer**!`
        : `No enterprise data sources are currently selected. Enable one or more repositories in the **Data Sources** sidebar on the left to ground answers in your internal documentation, or ask about:\n- WebSocket notification delivery & exponential backoff\n- Server-side RBAC enforcement & vault secret isolation\n- Weekly Active Users (WAU) & token accounting specs\n- Frontend accessibility & Citation Quick Peek rules`;

    return {
      answerText: generalReply,
      matchedDocs: [],
      followUpSuggestions: [
        'Summarize our WebSocket notification delivery lifecycle and backoff.',
        'What are the server-side authorization and audit rules for admin routes?',
        'Explain how WAU and total token usage are calculated.',
      ],
    };
  }

  // 3. Dynamically synthesize a grounded response directly from the top matched documents
  const matchedPairs = topMatches.map(({ src, doc }) => ({ src, doc }));
  const primary = topMatches[0];
  const primaryPath = primary.doc.folderPath
    ? `${primary.doc.folderPath}/${primary.doc.fileName || primary.doc.title}`
    : primary.doc.fileName || primary.doc.title;

  let answerText = '';
  if (responseStyle === 'concise') {
    const bullets = topMatches
      .map(
        ({ src, doc }, idx) =>
          `- **${doc.title}** (*${src.name}*): ${doc.excerpt} [${idx + 1}]`
      )
      .join('\n');
    answerText = `**Grounded Summary**\n${bullets}`;
  } else if (responseStyle === 'technical') {
    const sections = topMatches
      .map(
        ({ src, doc }, idx) =>
          `### ${idx + 1}. ${doc.title} [${idx + 1}]\n- **Repository**: ${src.name} (\`${src.type}\`)\n- **Path / Section**: \`${doc.folderPath ? `${doc.folderPath}/${doc.fileName || doc.title}` : doc.section}\` (${doc.section})\n- **Specification**: ${doc.excerpt}`
      )
      .join('\n\n');
    answerText = `${sections}`;
  } else {
    const lead = `Here is what our indexed documentation specifies for **${primary.doc.title}** (\`${primaryPath}\`) [1]:\n\n> ${primary.doc.excerpt}\n`;
    const additional =
      topMatches.length > 1
        ? '\n**Related Context Across Indexed Sources:**\n' +
          topMatches
            .slice(1)
            .map(
              ({ src, doc }, idx) =>
                `- **${doc.title}** (*${src.name} · ${doc.section}*): ${doc.excerpt} [${idx + 2}]`
            )
            .join('\n')
        : '';
    answerText = `${lead}${additional}`.trim();
  }

  return {
    answerText,
    matchedDocs: matchedPairs,
    followUpSuggestions: [
      `What security or RBAC rules interact with ${primary.doc.title}?`,
      `Are there any SLOs or edge cases related to ${primary.src.name}?`,
      `Summarize key action items from ${primary.doc.fileName || primary.doc.title}.`,
    ],
  };
}
