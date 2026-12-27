import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  ApiAuthType,
  ApiConnectorMethod,
  ApiConnectorPublicConfig,
  DataSource,
  User,
} from '../src/shared/types.ts';
import type { ApiConnectorSecretRecord } from './store.ts';

interface CachedApiResponse {
  expiresAt: number;
  status: number;
  contentType: string;
  fetchedAt: string;
  payloadText: string;
  payloadPreview: string;
  excerpt: string;
  endpointLabel: string;
  extractedCount?: number;
}

export interface ApiExecutionResult {
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  fetchedAt: string;
  cached: boolean;
  contentType?: string;
  payloadText?: string;
  payloadPreview?: string;
  excerpt?: string;
  endpointLabel: string;
  extractedCount?: number;
  error?: string;
}

export interface ApiExecutionConfig {
  sourceId?: string;
  baseUrl: string;
  endpointPath: string;
  method: ApiConnectorMethod;
  queryTemplate: string;
  bodyTemplate: string;
  responsePath: string;
  authType: ApiAuthType;
  authHeaderName: string;
  timeoutMs: number;
  cacheTtlSeconds: number;
  maxPayloadChars: number;
}

const responseCache = new Map<string, CachedApiResponse>();
const MAX_CACHE_ENTRIES = 120;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
  if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrBlockedIpv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (ip.startsWith('ff')) return true; // Multicast
  // IPv4-mapped IPv6 ::ffff:a.b.c.d
  const mappedPrefix = '::ffff:';
  if (ip.startsWith(mappedPrefix)) {
    const v4Part = ip.slice(mappedPrefix.length);
    if (net.isIPv4(v4Part)) {
      return isPrivateOrBlockedIpv4(v4Part);
    }
  }
  return false;
}

function isBlockedIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrBlockedIpv4(ip);
  if (version === 6) return isPrivateOrBlockedIpv6(ip);
  return true;
}

export async function validateSafeOutboundUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL format. Provide a full https:// endpoint.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only HTTPS (or public HTTP) URLs are allowed.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded credentials in URLs are not permitted. Use the Auth settings instead.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, reason: 'URL hostname is missing.' };
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return { ok: false, reason: 'Connections to local or internal hostnames are blocked.' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      return { ok: false, reason: 'Connections to private, loopback, or metadata IP addresses are blocked.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(hostname, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      return { ok: false, reason: `Unable to resolve host "${hostname}".` };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return {
          ok: false,
          reason: 'This hostname resolves to a restricted private or internal network address.',
        };
      }
    }
  } catch {
    return { ok: false, reason: `Unable to resolve hostname "${hostname}".` };
  }

  return { ok: true, url: parsed };
}

export function sanitizeHeaderName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) return null;
  if (!/^[A-Za-z0-9-]+$/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  // Prevent overriding transport-critical headers
  if (lower === 'host' || lower === 'content-length' || lower === 'transfer-encoding' || lower === 'connection') {
    return null;
  }
  return trimmed;
}

export function sanitizeHeaderValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  if (/[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}

function interpolateTemplate(
  template: string,
  vars: { query: string; userRole: string; userId: string },
  mode: 'query' | 'json' | 'path'
): string {
  if (!template) return '';
  const encodeVal = (val: string) => {
    if (mode === 'query' || mode === 'path') return encodeURIComponent(val);
    // Strip surrounding quotes produced by JSON.stringify so template stays valid inside "{{query}}"
    const jsonEscaped = JSON.stringify(val);
    return jsonEscaped.slice(1, -1);
  };
  return template
    .replace(/\{\{\s*query\s*\}\}/gi, encodeVal(vars.query))
    .replace(/\{\{\s*user_role\s*\}\}/gi, encodeVal(vars.userRole))
    .replace(/\{\{\s*user_id\s*\}\}/gi, encodeVal(vars.userId));
}

export function buildEndpointUrl(
  config: Pick<ApiExecutionConfig, 'baseUrl' | 'endpointPath' | 'queryTemplate' | 'authType' | 'authHeaderName'>,
  vars: { query: string; userRole: string; userId: string },
  secretConfig?: ApiConnectorSecretRecord
): { rawUrl: string; displayLabel: string } {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const rawPath = (config.endpointPath || '').trim();
  const interpolatedPath = rawPath ? interpolateTemplate(rawPath, vars, 'path') : '';
  const pathPart = interpolatedPath
    ? interpolatedPath.startsWith('/') || interpolatedPath.startsWith('?')
      ? interpolatedPath
      : `/${interpolatedPath}`
    : '';

  const combined = new URL(`${base}${pathPart}`);

  if (config.queryTemplate?.trim()) {
    const interpolatedQuery = interpolateTemplate(config.queryTemplate.trim(), vars, 'query');
    const cleanQuery = interpolatedQuery.replace(/^\?/, '');
    const params = new URLSearchParams(cleanQuery);
    for (const [k, v] of params.entries()) {
      combined.searchParams.set(k, v);
    }
  }

  const displayLabel = `${combined.hostname}${combined.pathname}`;

  if (config.authType === 'api_key_query' && secretConfig?.authSecret) {
    const paramName = (config.authHeaderName || 'api_key').trim().replace(/[^A-Za-z0-9_-]/g, '');
    if (paramName) {
      combined.searchParams.set(paramName, secretConfig.authSecret);
    }
  }

  return { rawUrl: combined.toString(), displayLabel };
}

export function extractByDotPath(data: unknown, dotPath: string): unknown {
  const clean = dotPath.trim();
  if (!clean) return data;
  const parts = clean
    .replace(/^\$\.?/, '')
    .split('.')
    .filter(Boolean);

  let current: unknown = data;
  for (const rawPart of parts) {
    if (current === null || current === undefined) return undefined;
    // Support simple numeric bracket notation like items[0]
    const bracketMatch = rawPart.match(/^([A-Za-z0-9_-]+)\[(\d+)\]$/);
    if (bracketMatch) {
      const [, key, idxStr] = bracketMatch;
      if (typeof current === 'object' && key in (current as Record<string, unknown>)) {
        const arr = (current as Record<string, unknown>)[key];
        const idx = Number.parseInt(idxStr, 10);
        current = Array.isArray(arr) ? arr[idx] : undefined;
      } else {
        return undefined;
      }
      continue;
    }

    if (Array.isArray(current)) {
      const idx = Number.parseInt(rawPart, 10);
      if (Number.isFinite(idx) && String(idx) === rawPart) {
        current = current[idx];
      } else {
        // Project field across array of objects
        current = current
          .map((item) =>
            item && typeof item === 'object' ? (item as Record<string, unknown>)[rawPart] : undefined
          )
          .filter((v) => v !== undefined);
      }
      continue;
    }

    if (typeof current === 'object' && rawPart in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[rawPart];
    } else {
      return undefined;
    }
  }
  return current;
}

function summarizePayloadText(extracted: unknown, maxChars: number): {
  payloadText: string;
  payloadPreview: string;
  excerpt: string;
  extractedCount?: number;
} {
  let extractedCount: number | undefined;
  if (Array.isArray(extracted)) {
    extractedCount = extracted.length;
  } else if (extracted && typeof extracted === 'object') {
    extractedCount = Object.keys(extracted as Record<string, unknown>).length;
  }

  let formatted: string;
  if (typeof extracted === 'string') {
    formatted = extracted;
  } else {
    try {
      formatted = JSON.stringify(extracted, null, 2);
    } catch {
      formatted = String(extracted);
    }
  }

  const boundedMax = Math.min(16_000, Math.max(400, maxChars || 6000));
  const truncated = formatted.length > boundedMax;
  const payloadText = truncated
    ? `${formatted.slice(0, boundedMax)}\n… [truncated ${formatted.length - boundedMax} chars]`
    : formatted;

  const previewLimit = Math.min(2400, boundedMax);
  const payloadPreview =
    formatted.length > previewLimit
      ? `${formatted.slice(0, previewLimit)}\n… [preview truncated]`
      : formatted;

  const excerptLimit = 1200;
  const excerpt =
    formatted.length > excerptLimit ? `${formatted.slice(0, excerptLimit)}\n…` : formatted;

  return { payloadText, payloadPreview, excerpt, extractedCount };
}

function buildCacheKey(
  sourceId: string | undefined,
  method: string,
  displayUrl: string,
  bodyStr: string,
  userRole: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${sourceId || 'draft'}|${method}|${displayUrl}|${bodyStr}|${userRole}`)
    .digest('hex')
    .slice(0, 24);
  return hash;
}

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of responseCache.entries()) {
    if (v.expiresAt <= now) {
      responseCache.delete(k);
    }
  }
  while (responseCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (!oldestKey) break;
    responseCache.delete(oldestKey);
  }
}

export function clearApiConnectorCache(sourceId?: string) {
  if (!sourceId) {
    responseCache.clear();
    return;
  }
  // Cache keys are hashed, so clearing the small bounded cache ensures freshness on config edit
  responseCache.clear();
}

export function shouldTriggerApiConnector(source: DataSource, query: string): boolean {
  const cfg = source.apiConfig;
  if (!cfg) return false;
  if (cfg.triggerMode === 'always') return true;

  const normalizedQuery = query.toLowerCase();
  const haystackTerms = new Set<string>();

  for (const kw of cfg.sampleKeywords || []) {
    const clean = kw.trim().toLowerCase();
    if (clean.length >= 2) haystackTerms.add(clean);
  }

  for (const token of `${source.name} ${source.description}`.toLowerCase().split(/[^a-z0-9]+/)) {
    if (token.length >= 4) haystackTerms.add(token);
  }

  if (haystackTerms.size === 0) return true;

  for (const term of haystackTerms) {
    if (normalizedQuery.includes(term)) return true;
  }
  return false;
}

export function hasSourceAccess(user: User, source: DataSource): boolean {
  if (user.role === 'admin') return true;
  if (source.scope === 'security') return user.role === 'analyst';
  return true;
}

export async function runApiRequest(options: {
  config: ApiExecutionConfig;
  query: string;
  user: User;
  secretConfig?: ApiConnectorSecretRecord;
  signal?: AbortSignal;
  bypassCache?: boolean;
}): Promise<ApiExecutionResult> {
  const { config, query, user, secretConfig, signal, bypassCache } = options;
  const startedAt = Date.now();
  const fetchedAt = new Date(startedAt).toISOString();

  let built: { rawUrl: string; displayLabel: string };
  try {
    built = buildEndpointUrl(
      config,
      { query: query.trim(), userRole: user.role, userId: user.id },
      secretConfig
    );
  } catch {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      fetchedAt,
      cached: false,
      endpointLabel: config.baseUrl || 'invalid-endpoint',
      error: 'Invalid base URL or endpoint path.',
    };
  }

  const validation = await validateSafeOutboundUrl(built.rawUrl);
  if (!validation.ok) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      fetchedAt,
      cached: false,
      endpointLabel: built.displayLabel,
      error: validation.reason,
    };
  }

  const method: ApiConnectorMethod = config.method === 'POST' ? 'POST' : 'GET';
  const bodyStr =
    method === 'POST' && config.bodyTemplate?.trim()
      ? interpolateTemplate(
          config.bodyTemplate.trim(),
          { query: query.trim(), userRole: user.role, userId: user.id },
          'json'
        )
      : '';

  // Strip secret query param from cache key label
  const safeCacheUrl = `${validation.url.origin}${validation.url.pathname}?${[
    ...validation.url.searchParams.entries(),
  ]
    .filter(([k]) => k.toLowerCase() !== (config.authHeaderName || '').toLowerCase())
    .map(([k, v]) => `${k}=${v}`)
    .join('&')}`;

  const cacheKey = buildCacheKey(config.sourceId, method, safeCacheUrl, bodyStr, user.role);
  const ttlSec = Math.min(3600, Math.max(0, Number(config.cacheTtlSeconds) || 0));

  if (!bypassCache && ttlSec > 0) {
    const cached = responseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ok: true,
        httpStatus: cached.status,
        latencyMs: Math.max(1, Date.now() - startedAt),
        fetchedAt: cached.fetchedAt,
        cached: true,
        contentType: cached.contentType,
        payloadText: cached.payloadText,
        payloadPreview: cached.payloadPreview,
        excerpt: cached.excerpt,
        endpointLabel: cached.endpointLabel,
        extractedCount: cached.extractedCount,
      };
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain;q=0.9',
    'User-Agent': 'Kestrel-API-Agent/1.0',
  };

  if (secretConfig?.customHeaders) {
    for (const [k, v] of Object.entries(secretConfig.customHeaders)) {
      const safeName = sanitizeHeaderName(k);
      const safeVal = sanitizeHeaderValue(v);
      if (safeName && safeVal) {
        headers[safeName] = safeVal;
      }
    }
  }

  if (secretConfig?.authSecret) {
    if (config.authType === 'bearer') {
      const safeVal = sanitizeHeaderValue(`Bearer ${secretConfig.authSecret}`);
      if (safeVal) headers.Authorization = safeVal;
    } else if (config.authType === 'basic') {
      const encoded = Buffer.from(secretConfig.authSecret, 'utf8').toString('base64');
      headers.Authorization = `Basic ${encoded}`;
    } else if (config.authType === 'api_key_header') {
      const safeName = sanitizeHeaderName(config.authHeaderName || 'X-API-Key');
      const safeVal = sanitizeHeaderValue(secretConfig.authSecret);
      if (safeName && safeVal) headers[safeName] = safeVal;
    }
  }

  if (method === 'POST' && bodyStr) {
    headers['Content-Type'] = 'application/json';
  }

  const timeoutMs = Math.min(12_000, Math.max(1500, Number(config.timeoutMs) || 5000));
  const localController = new AbortController();
  const timeoutHandle = setTimeout(() => localController.abort(), timeoutMs);

  const onParentAbort = () => localController.abort();
  if (signal) {
    if (signal.aborted) localController.abort();
    else signal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    const response = await fetch(validation.url.toString(), {
      method,
      headers,
      body: method === 'POST' && bodyStr ? bodyStr : undefined,
      redirect: 'manual',
      signal: localController.signal,
    });

    const latencyMs = Date.now() - startedAt;
    const contentType = response.headers.get('content-type') || 'text/plain';

    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        httpStatus: response.status,
        latencyMs,
        fetchedAt,
        cached: false,
        contentType,
        endpointLabel: built.displayLabel,
        error: `Endpoint returned a redirect (${response.status}). Configure the final destination URL directly.`,
      };
    }

    const rawText = await response.text();
    const hardCap = 200_000;
    const cappedRaw = rawText.length > hardCap ? rawText.slice(0, hardCap) : rawText;

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        latencyMs,
        fetchedAt,
        cached: false,
        contentType,
        endpointLabel: built.displayLabel,
        payloadPreview: cappedRaw.slice(0, 600),
        error: `Upstream API returned HTTP ${response.status} ${response.statusText || ''}`.trim(),
      };
    }

    let parsed: unknown = cappedRaw;
    if (contentType.includes('json') || cappedRaw.trim().startsWith('{') || cappedRaw.trim().startsWith('[')) {
      try {
        parsed = JSON.parse(cappedRaw);
      } catch {
        parsed = cappedRaw;
      }
    }

    const extracted = config.responsePath?.trim()
      ? extractByDotPath(parsed, config.responsePath.trim())
      : parsed;

    if (extracted === undefined) {
      return {
        ok: false,
        httpStatus: response.status,
        latencyMs,
        fetchedAt,
        cached: false,
        contentType,
        endpointLabel: built.displayLabel,
        payloadPreview: JSON.stringify(parsed, null, 2).slice(0, 800),
        error: `JSON path "${config.responsePath}" was not found in the response payload.`,
      };
    }

    const summarized = summarizePayloadText(extracted, config.maxPayloadChars);

    if (!bypassCache && ttlSec > 0) {
      pruneCache();
      responseCache.set(cacheKey, {
        expiresAt: Date.now() + ttlSec * 1000,
        status: response.status,
        contentType,
        fetchedAt,
        payloadText: summarized.payloadText,
        payloadPreview: summarized.payloadPreview,
        excerpt: summarized.excerpt,
        endpointLabel: built.displayLabel,
        extractedCount: summarized.extractedCount,
      });
    }

    return {
      ok: true,
      httpStatus: response.status,
      latencyMs,
      fetchedAt,
      cached: false,
      contentType,
      payloadText: summarized.payloadText,
      payloadPreview: summarized.payloadPreview,
      excerpt: summarized.excerpt,
      endpointLabel: built.displayLabel,
      extractedCount: summarized.extractedCount,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = (err as Error)?.name === 'AbortError';
    return {
      ok: false,
      latencyMs,
      fetchedAt,
      cached: false,
      endpointLabel: built.displayLabel,
      error: isAbort
        ? `Request timed out after ${timeoutMs} ms.`
        : `Network error contacting API endpoint: ${(err as Error)?.message || 'Request failed.'}`,
    };
  } finally {
    clearTimeout(timeoutHandle);
    if (signal) {
      signal.removeEventListener('abort', onParentAbort);
    }
  }
}

export function normalizeApiConfigInput(raw: Record<string, unknown>, existing?: ApiConnectorPublicConfig): {
  ok: true;
  config: ApiConnectorPublicConfig;
} | { ok: false; error: string } {
  const baseUrl = String(raw.baseUrl ?? existing?.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!baseUrl) {
    return { ok: false, error: 'Base URL is required.' };
  }
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Base URL must start with https:// or http://.' };
    }
  } catch {
    return { ok: false, error: 'Base URL must be a valid URL (e.g. https://api.example.com).' };
  }

  const endpointPath = String(raw.endpointPath ?? existing?.endpointPath ?? '').trim();
  const methodRaw = String(raw.method ?? existing?.method ?? 'GET').toUpperCase();
  const method: ApiConnectorMethod = methodRaw === 'POST' ? 'POST' : 'GET';
  const queryTemplate = String(raw.queryTemplate ?? existing?.queryTemplate ?? '').trim().slice(0, 500);
  const bodyTemplate = String(raw.bodyTemplate ?? existing?.bodyTemplate ?? '').trim().slice(0, 2000);
  const responsePath = String(raw.responsePath ?? existing?.responsePath ?? '').trim().slice(0, 200);

  const authTypeRaw = String(raw.authType ?? existing?.authType ?? 'none');
  const validAuthTypes: ApiAuthType[] = ['none', 'api_key_header', 'api_key_query', 'bearer', 'basic'];
  const authType: ApiAuthType = validAuthTypes.includes(authTypeRaw as ApiAuthType)
    ? (authTypeRaw as ApiAuthType)
    : 'none';

  const authHeaderName = String(raw.authHeaderName ?? existing?.authHeaderName ?? (authType === 'api_key_query' ? 'api_key' : 'X-API-Key'))
    .trim()
    .slice(0, 80);

  const timeoutMs = Math.min(12_000, Math.max(1500, Number(raw.timeoutMs ?? existing?.timeoutMs ?? 5000) || 5000));
  const cacheTtlSeconds = Math.min(3600, Math.max(0, Number(raw.cacheTtlSeconds ?? existing?.cacheTtlSeconds ?? 60) || 0));
  const maxPayloadChars = Math.min(16_000, Math.max(400, Number(raw.maxPayloadChars ?? existing?.maxPayloadChars ?? 6000) || 6000));

  const triggerModeRaw = String(raw.triggerMode ?? existing?.triggerMode ?? 'always');
  const triggerMode = triggerModeRaw === 'auto' ? 'auto' : 'always';

  const rawKeywords = raw.sampleKeywords ?? existing?.sampleKeywords ?? [];
  const sampleKeywords = Array.isArray(rawKeywords)
    ? rawKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 20)
    : String(rawKeywords)
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 20);

  return {
    ok: true,
    config: {
      baseUrl,
      endpointPath,
      method,
      queryTemplate,
      bodyTemplate,
      responsePath,
      authType,
      authHeaderName,
      hasAuthSecret: existing?.hasAuthSecret ?? false,
      customHeaderNames: existing?.customHeaderNames ?? [],
      timeoutMs,
      cacheTtlSeconds,
      maxPayloadChars,
      triggerMode,
      sampleKeywords,
      lastTestStatus: existing?.lastTestStatus ?? null,
      lastTestLatencyMs: existing?.lastTestLatencyMs ?? null,
      lastTestedAt: existing?.lastTestedAt ?? null,
    },
  };
}
