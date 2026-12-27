export type UserRole = 'admin' | 'analyst' | 'member';

export type UserStatus = 'active' | 'inactive' | 'invited';

export type Permission =
  | 'chat:use'
  | 'sources:read'
  | 'admin:dashboard'
  | 'admin:users'
  | 'admin:sources'
  | 'admin:prompts'
  | 'admin:notifications'
  | 'admin:feedback';

export type ResponseStyle = 'balanced' | 'concise' | 'technical';

export interface RoleQuota {
  dailyTokenLimit: number;
  dailyRequestLimit: number;
}

export interface UserQuotaUsage {
  date: string;
  tokensUsed: number;
  requestsUsed: number;
  dailyTokenLimit: number;
  dailyRequestLimit: number;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  title: string;
  avatarUrl: string;
  lastActiveAt: string;
  createdAt: string;
  permissions: Permission[];
}

export interface Workspace {
  id: string;
  name: string;
  region: string;
  description: string;
}

export type DataSourceType =
  | 'confluence'
  | 'gdrive'
  | 'github'
  | 'notion'
  | 's3'
  | 'postgres_docs'
  | 'api';

export type DataSourceStatus = 'synced' | 'syncing' | 'error' | 'paused';

export type ApiAuthType = 'none' | 'api_key_header' | 'api_key_query' | 'bearer' | 'basic';

export type ApiConnectorMethod = 'GET' | 'POST';

export type ApiConnectorTriggerMode = 'always' | 'auto';

export interface ApiConnectorPublicConfig {
  baseUrl: string;
  endpointPath: string;
  method: ApiConnectorMethod;
  queryTemplate: string;
  bodyTemplate: string;
  responsePath: string;
  authType: ApiAuthType;
  authHeaderName: string;
  hasAuthSecret: boolean;
  customHeaderNames: string[];
  timeoutMs: number;
  cacheTtlSeconds: number;
  maxPayloadChars: number;
  triggerMode: ApiConnectorTriggerMode;
  sampleKeywords: string[];
  lastTestStatus?: number | null;
  lastTestLatencyMs?: number | null;
  lastTestedAt?: string | null;
}

export type AgentStepKind = 'router' | 'rag' | 'api' | 'synthesis';

export type AgentStepStatus = 'pending' | 'running' | 'completed' | 'skipped' | 'error';

export interface AgentExecutionStep {
  id: string;
  kind: AgentStepKind;
  sourceId?: string;
  label: string;
  detail?: string;
  status: AgentStepStatus;
  latencyMs?: number;
  httpStatus?: number;
  resultCount?: number;
  cached?: boolean;
  error?: string;
}

export interface DataSourceDocument {
  id: string;
  title: string;
  section: string;
  folderPath?: string;
  fileName?: string;
  fileType?: string;
  sizeBytes?: number;
  updatedAt: string;
  excerpt: string;
  url: string;
  embedding?: number[];
}

export interface DataSource {
  id: string;
  name: string;
  type: DataSourceType;
  status: DataSourceStatus;
  scope: 'organization' | 'engineering' | 'product' | 'security';
  syncSchedule: string;
  documentCount: number;
  lastSyncAt: string;
  errorMessage?: string;
  description: string;
  documents: DataSourceDocument[];
  apiConfig?: ApiConnectorPublicConfig;
}

export interface Citation {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceType: DataSourceType;
  documentTitle: string;
  section: string;
  excerpt: string;
  url: string;
  citationType?: 'document' | 'api';
  httpStatus?: number;
  latencyMs?: number;
  fetchedAt?: string;
  endpointLabel?: string;
}

export type FeedbackRating = 'helpful' | 'not_helpful';

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  citations?: Citation[];
  agentTrace?: AgentExecutionStep[];
  followUpSuggestions?: string[];
  tokenCount?: number;
  feedback?: {
    rating: FeedbackRating;
    comment?: string;
    submittedAt: string;
  };
  error?: string;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
  selectedSourceIds: string[];
  messages: ChatMessage[];
}

export interface QueuedQuestion {
  id: string;
  prompt: string;
  attachedNote: string | null;
  conversationId?: string;
  selectedSourceIds: string[];
  selectedDocIds?: string[];
  responseStyle: ResponseStyle;
  createdAt: string;
}

export interface PinnedBriefItem {
  id: string;
  conversationId: string;
  title: string;
  content: string;
  citations?: Citation[];
  note: string;
  createdAt: string;
}

export interface ResearchPlaybook {
  id: string;
  title: string;
  description: string;
  category: 'Technical' | 'Research' | 'Security' | 'Operations';
  steps: string[];
}

export interface RecentSearchEntry {
  id: string;
  query: string;
  timestamp: string;
  conversationId?: string;
  sourceCount: number;
}

export interface GlobalSearchResult {
  files: Array<{
    docId: string;
    title: string;
    fileName: string;
    folderPath: string;
    section: string;
    excerpt: string;
    sourceId: string;
    sourceName: string;
    sourceType: DataSourceType;
  }>;
  conversations: Array<{
    id: string;
    title: string;
    updatedAt: string;
    messageCount: number;
  }>;
  prompts: Array<{
    id: string;
    title: string;
    category: string;
    promptText: string;
    kind: 'library' | 'suggested';
    scope?: PromptScope;
  }>;
}

export interface SuggestedPrompt {
  id: string;
  title: string;
  promptText: string;
  category: 'Architecture' | 'Security' | 'Product' | 'Analytics';
  visibility: 'all' | 'engineering' | 'analysts';
  enabled: boolean;
  displayOrder: number;
  updatedAt: string;
}

export type PromptLibraryCategory =
  | 'Technical'
  | 'Research'
  | 'Technical Analysis'
  | 'Data Summary'
  | 'Architecture'
  | 'Security & Compliance'
  | 'Operations'
  | 'General';

export type PromptScope = 'system' | 'user';

export type PromptApprovalStatus = 'private' | 'pending' | 'approved' | 'rejected';

export interface SavedPrompt {
  id: string;
  userId: string;
  createdByName?: string;
  scope: PromptScope;
  approvalStatus: PromptApprovalStatus;
  requestedAt?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
  favoritedByUserIds?: string[];
  title: string;
  promptText: string;
  category: PromptLibraryCategory;
  isFavorite?: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeGraphNode {
  id: string;
  kind: 'source' | 'document';
  label: string;
  sourceId: string;
  sourceName: string;
  sourceType: DataSourceType;
  status?: DataSourceStatus;
  folderPath?: string;
  fileName?: string;
  section?: string;
  excerpt?: string;
  documentCount?: number;
  updatedAt?: string;
}

export interface KnowledgeGraphLink {
  id: string;
  source: string;
  target: string;
  kind: 'contains' | 'related';
  strength: number;
  reason: string;
}

export interface KnowledgeGraphData {
  nodes: KnowledgeGraphNode[];
  links: KnowledgeGraphLink[];
  generatedAt: string;
}

export type NotificationAudience = 'all' | 'admins' | 'analysts';

export type NotificationStatus = 'draft' | 'scheduled' | 'sent' | 'failed';

export type NotificationSeverity = 'info' | 'success' | 'warning';

export interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  audience: NotificationAudience;
  severity: NotificationSeverity;
  status: NotificationStatus;
  createdAt: string;
  sentAt?: string;
  scheduledFor?: string;
  createdBy: string;
  readByUserIds: string[];
}

export interface ClientNotification {
  id: string;
  title: string;
  message: string;
  audience: NotificationAudience;
  severity: NotificationSeverity;
  createdAt: string;
  read: boolean;
}

export type FeedbackReviewStatus = 'pending' | 'reviewed' | 'resolved';

export interface FeedbackRecord {
  id: string;
  messageId: string;
  conversationId: string;
  conversationTitle: string;
  userId: string;
  userName: string;
  rating: FeedbackRating;
  comment: string;
  sourceNames: string[];
  answerExcerpt: string;
  questionExcerpt: string;
  reviewStatus: FeedbackReviewStatus;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetUserId: string;
  targetUserName: string;
  details: string;
  createdAt: string;
}

export type DateRangePreset = '7d' | '30d' | '90d';

export interface AnalyticsSummary {
  range: DateRangePreset;
  periodLabel: string;
  dataFreshness: string;
  kpis: {
    totalUsers: number;
    monthlyActiveUsers: number;
    weeklyActiveUsers: number;
    totalTokens: number;
    avgTokensPerAnswer: number;
    helpfulRate: number;
    totalFeedbackCount: number;
  };
  tokensBySource: Array<{
    sourceId: string;
    sourceName: string;
    sourceType: DataSourceType;
    tokens: number;
    queries: number;
  }>;
  usageTimeline: Array<{
    date: string;
    label: string;
    tokens: number;
    queries: number;
    activeUsers: number;
  }>;
  feedbackBreakdown: {
    helpful: number;
    notHelpful: number;
    pendingReview: number;
  };
  recentFeedback: FeedbackRecord[];
  roleQuotas: Record<UserRole, RoleQuota>;
}

export interface RealtimeTelemetryPoint {
  ts: string;
  label: string;
  tokens: number;
  wsInbound: number;
  wsOutbound: number;
  wsTotal: number;
  activeSockets: number;
}

export interface RealtimeTelemetrySnapshot {
  history: RealtimeTelemetryPoint[];
  activeSockets: number;
  cumulativeTokens: number;
  cumulativeWsMessages: number;
  sampleIntervalMs: number;
}
