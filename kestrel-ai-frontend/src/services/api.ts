import type { UserQuotaUsage } from '../shared/types';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface AuthTokens {
  accessToken: string | null;
  refreshToken?: string | null;
}

export interface ApiRequestContext {
  url: string;
  method: HttpMethod;
  init: RequestInit;
  headers: Headers;
  requestId: string;
  timeoutMs: number;
  skipAuth?: boolean;
  skipErrorInterceptor?: boolean;
  metadata?: Record<string, unknown>;
}

export interface ApiResponseContext {
  request: ApiRequestContext;
  response: Response;
  durationMs: number;
}

export type RequestInterceptor = (
  ctx: ApiRequestContext
) => ApiRequestContext | Promise<ApiRequestContext>;

export type ResponseInterceptor = (
  ctx: ApiResponseContext
) => Response | void | Promise<Response | void>;

export type ErrorInterceptor = (
  error: ApiError,
  ctx: ApiRequestContext
) => void | Promise<void>;

export type UnauthorizedHandler = (error: ApiError, ctx: ApiRequestContext) => void;

export type TokenRefresher = (refreshToken: string) => Promise<AuthTokens | null>;

export interface ApiRequestOptions extends Omit<RequestInit, 'headers' | 'method'> {
  method?: HttpMethod;
  headers?: HeadersInit;
  params?: Record<string, string | number | boolean | null | undefined>;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  skipAuth?: boolean;
  skipAuthRefresh?: boolean;
  skipErrorInterceptor?: boolean;
  parseAs?: 'json' | 'text' | 'blob' | 'void';
  metadata?: Record<string, unknown>;
}

export interface ApiClientConfig {
  baseUrl?: string;
  defaultTimeoutMs?: number;
  clientVersion?: string;
  defaultRetries?: number;
  defaultRetryDelayMs?: number;
}

const STORAGE_KEYS = {
  userId: 'kestrel_user_id',
  accessToken: 'kestrel_access_token',
  refreshToken: 'kestrel_refresh_token',
} as const;

const isBrowser = typeof window !== 'undefined';

function readEnv(key: string): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.[key]?.trim() ?? '';
}

function normalizeBaseUrl(raw: string): string {
  return raw.replace(/\/+$/, '');
}

export const API_BASE_URL: string = normalizeBaseUrl(readEnv('VITE_API_BASE_URL'));
export const API_CLIENT_VERSION: string = readEnv('VITE_APP_VERSION') || '1.0.0';

let activeUserId: string = isBrowser
  ? window.localStorage.getItem(STORAGE_KEYS.userId) || 'usr-elena'
  : 'usr-elena';

let memoryAccessToken: string | null = isBrowser
  ? window.localStorage.getItem(STORAGE_KEYS.accessToken)
  : null;

let memoryRefreshToken: string | null = isBrowser
  ? window.localStorage.getItem(STORAGE_KEYS.refreshToken)
  : null;

export function getActiveUserId(): string {
  return activeUserId;
}

export function setActiveUserId(userId: string): void {
  activeUserId = userId;
  if (isBrowser) {
    window.localStorage.setItem(STORAGE_KEYS.userId, userId);
  }
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function getRefreshToken(): string | null {
  return memoryRefreshToken;
}

export function setAuthTokens(tokens: AuthTokens): void {
  memoryAccessToken = tokens.accessToken || null;
  if (tokens.refreshToken !== undefined) {
    memoryRefreshToken = tokens.refreshToken || null;
  }

  if (!isBrowser) return;

  if (memoryAccessToken) {
    window.localStorage.setItem(STORAGE_KEYS.accessToken, memoryAccessToken);
  } else {
    window.localStorage.removeItem(STORAGE_KEYS.accessToken);
  }

  if (tokens.refreshToken !== undefined) {
    if (memoryRefreshToken) {
      window.localStorage.setItem(STORAGE_KEYS.refreshToken, memoryRefreshToken);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.refreshToken);
    }
  }
}

export function clearAuthTokens(): void {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  if (!isBrowser) return;
  window.localStorage.removeItem(STORAGE_KEYS.accessToken);
  window.localStorage.removeItem(STORAGE_KEYS.refreshToken);
}

/**
 * Checks whether a stored JWT access token appears structurally unexpired.
 * Note: FastAPI always performs authoritative signature verification server-side.
 */
export function hasValidAccessToken(skewSeconds = 15): boolean {
  if (!memoryAccessToken) return false;
  const parts = memoryAccessToken.split('.');
  if (parts.length !== 3) {
    return true; // Opaque bearer token; let server validate
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp !== 'number') return true;
    const nowSeconds = Math.floor(Date.now() / 1000);
    return payload.exp > nowSeconds + skewSeconds;
  } catch {
    return false;
  }
}

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIdempotentMethod(method: HttpMethod): boolean {
  return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
}

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 15_000);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 15_000));
  }
  return null;
}

export interface ApiErrorOptions {
  status: number;
  code?: string;
  requestId?: string;
  details?: unknown;
  quotaUsage?: UserQuotaUsage;
  isNetworkError?: boolean;
  isTimeout?: boolean;
  isAborted?: boolean;
  retryable?: boolean;
  cause?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly details?: unknown;
  readonly quotaUsage?: UserQuotaUsage;
  readonly isNetworkError: boolean;
  readonly isTimeout: boolean;
  readonly isAborted: boolean;
  readonly retryable: boolean;

  constructor(message: string, statusOrOptions: number | ApiErrorOptions) {
    const opts: ApiErrorOptions =
      typeof statusOrOptions === 'number' ? { status: statusOrOptions } : statusOrOptions;

    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = 'ApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.requestId = opts.requestId;
    this.details = opts.details;
    this.quotaUsage = opts.quotaUsage;
    this.isNetworkError = Boolean(opts.isNetworkError);
    this.isTimeout = Boolean(opts.isTimeout);
    this.isAborted = Boolean(opts.isAborted);
    this.retryable = opts.retryable ?? isTransientStatus(opts.status);
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isValidationError(): boolean {
    return this.status === 400 || this.status === 422;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

interface FastApiValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
  type?: string;
}

interface NormalizedErrorBody {
  error?: string;
  message?: string;
  code?: string;
  detail?: string | FastApiValidationIssue[] | { message?: string; code?: string };
  quotaUsage?: UserQuotaUsage;
}

function extractErrorDetails(
  rawBody: unknown,
  status: number,
  requestId?: string
): {
  message: string;
  code?: string;
  details?: unknown;
  quotaUsage?: UserQuotaUsage;
} {
  let message = `Request failed (${status})`;
  let code: string | undefined;
  let details: unknown;
  let quotaUsage: UserQuotaUsage | undefined;

  if (rawBody && typeof rawBody === 'object') {
    const body = rawBody as NormalizedErrorBody;
    quotaUsage = body.quotaUsage;
    code = typeof body.code === 'string' ? body.code : undefined;

    if (typeof body.error === 'string' && body.error.trim()) {
      message = body.error;
    } else if (typeof body.message === 'string' && body.message.trim()) {
      message = body.message;
    } else if (typeof body.detail === 'string' && body.detail.trim()) {
      // Standard FastAPI HTTPException(detail="...")
      message = body.detail;
    } else if (Array.isArray(body.detail) && body.detail.length > 0) {
      // Standard FastAPI / Pydantic 422 validation error array
      details = body.detail;
      const first = body.detail[0];
      const fieldPath = Array.isArray(first?.loc)
        ? first.loc.filter((seg) => seg !== 'body').join('.')
        : '';
      const issueMsg = first?.msg || 'Invalid request payload';
      message = fieldPath ? `${fieldPath}: ${issueMsg}` : issueMsg;
      code = code || 'VALIDATION_ERROR';
    } else if (body.detail && typeof body.detail === 'object' && !Array.isArray(body.detail)) {
      details = body.detail;
      if (typeof body.detail.message === 'string' && body.detail.message.trim()) {
        message = body.detail.message;
      }
      if (typeof body.detail.code === 'string' && body.detail.code.trim()) {
        code = code || body.detail.code;
      }
    }
  } else if (typeof rawBody === 'string' && rawBody.trim()) {
    message = rawBody.trim().slice(0, 300);
  }

  if (requestId && status >= 500) {
    details = details ?? { requestId };
  }

  return { message, code, details, quotaUsage };
}

function appendQueryParams(
  url: string,
  params?: Record<string, string | number | boolean | null | undefined>
): string {
  if (!params) return url;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.append(key, String(value));
  }
  const qs = search.toString();
  if (!qs) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${qs}`;
}

export function resolveApiUrl(path: string, baseUrl: string = API_BASE_URL): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!baseUrl) {
    return normalizedPath;
  }
  return `${normalizeBaseUrl(baseUrl)}${normalizedPath}`;
}

function mergeAbortSignals(
  externalSignal: AbortSignal | null | undefined,
  timeoutMs: number
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort(new DOMException(`Request timed out after ${timeoutMs}ms`, 'TimeoutError'));
        }, timeoutMs)
      : null;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const cleanup = () => {
    if (timer !== null) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    cleanup,
    didTimeout: () => timedOut,
  };
}

export class EnterpriseApiClient {
  private readonly baseUrl: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultRetries: number;
  private readonly defaultRetryDelayMs: number;
  private readonly clientVersion: string;

  private readonly requestInterceptors: RequestInterceptor[] = [];
  private readonly responseInterceptors: ResponseInterceptor[] = [];
  private readonly errorInterceptors: ErrorInterceptor[] = [];

  private unauthorizedHandler: UnauthorizedHandler | null = null;
  private tokenRefresher: TokenRefresher | null = null;
  private inflightRefresh: Promise<AuthTokens | null> | null = null;

  constructor(config: ApiClientConfig = {}) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl ?? API_BASE_URL);
    this.defaultTimeoutMs = config.defaultTimeoutMs ?? 30_000;
    this.defaultRetries = config.defaultRetries ?? 1;
    this.defaultRetryDelayMs = config.defaultRetryDelayMs ?? 350;
    this.clientVersion = config.clientVersion ?? API_CLIENT_VERSION;
  }

  addRequestInterceptor(interceptor: RequestInterceptor): () => void {
    this.requestInterceptors.push(interceptor);
    return () => {
      const idx = this.requestInterceptors.indexOf(interceptor);
      if (idx !== -1) this.requestInterceptors.splice(idx, 1);
    };
  }

  addResponseInterceptor(interceptor: ResponseInterceptor): () => void {
    this.responseInterceptors.push(interceptor);
    return () => {
      const idx = this.responseInterceptors.indexOf(interceptor);
      if (idx !== -1) this.responseInterceptors.splice(idx, 1);
    };
  }

  addErrorInterceptor(interceptor: ErrorInterceptor): () => void {
    this.errorInterceptors.push(interceptor);
    return () => {
      const idx = this.errorInterceptors.indexOf(interceptor);
      if (idx !== -1) this.errorInterceptors.splice(idx, 1);
    };
  }

  setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
    this.unauthorizedHandler = handler;
  }

  setTokenRefresher(refresher: TokenRefresher | null): void {
    this.tokenRefresher = refresher;
  }

  buildUrl(path: string, params?: ApiRequestOptions['params']): string {
    return appendQueryParams(resolveApiUrl(path, this.baseUrl), params);
  }

  private async runTokenRefresh(): Promise<AuthTokens | null> {
    if (!this.tokenRefresher || !memoryRefreshToken) return null;
    if (this.inflightRefresh) return this.inflightRefresh;

    const currentRefreshToken = memoryRefreshToken;
    this.inflightRefresh = this.tokenRefresher(currentRefreshToken)
      .then((nextTokens) => {
        if (nextTokens?.accessToken) {
          setAuthTokens(nextTokens);
          return nextTokens;
        }
        clearAuthTokens();
        return null;
      })
      .catch(() => {
        clearAuthTokens();
        return null;
      })
      .finally(() => {
        this.inflightRefresh = null;
      });

    return this.inflightRefresh;
  }

  private async buildErrorFromResponse(
    response: Response,
    fallbackRequestId: string
  ): Promise<ApiError> {
    const requestId = response.headers.get('x-request-id') || fallbackRequestId;
    let rawBody: unknown = null;

    const contentType = response.headers.get('content-type') || '';
    try {
      if (contentType.includes('application/json')) {
        rawBody = await response.json();
      } else {
        const text = await response.text();
        rawBody = text ? tryParseJson(text) ?? text : null;
      }
    } catch {
      rawBody = null;
    }

    const extracted = extractErrorDetails(rawBody, response.status, requestId);
    return new ApiError(extracted.message, {
      status: response.status,
      code: extracted.code,
      requestId,
      details: extracted.details,
      quotaUsage: extracted.quotaUsage,
      retryable: isTransientStatus(response.status),
    });
  }

  private async notifyErrorInterceptors(error: ApiError, ctx: ApiRequestContext): Promise<void> {
    if (ctx.skipErrorInterceptor) return;
    for (const interceptor of this.errorInterceptors) {
      try {
        await interceptor(error, ctx);
      } catch {
        // Error interceptors must not swallow or corrupt the original ApiError
      }
    }
  }

  /**
   * Executes an HTTP request through the interceptor pipeline and returns the raw Response.
   * Useful for SSE streaming responses such as `/api/chat/stream`.
   */
  async raw(path: string, options: ApiRequestOptions = {}): Promise<Response> {
    const method: HttpMethod = options.method || 'GET';
    const requestId = generateRequestId();
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const url = this.buildUrl(path, options.params);

    const headers = new Headers(options.headers);
    if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('X-Request-ID')) {
      headers.set('X-Request-ID', requestId);
    }
    if (!headers.has('X-Client-Version')) {
      headers.set('X-Client-Version', this.clientVersion);
    }

    if (!options.skipAuth) {
      if (memoryAccessToken && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${memoryAccessToken}`);
      }
      if (activeUserId && !headers.has('x-user-id')) {
        headers.set('x-user-id', activeUserId);
      }
    }

    let ctx: ApiRequestContext = {
      url,
      method,
      init: {
        ...options,
        method,
        headers,
        credentials: options.credentials ?? 'include',
      },
      headers,
      requestId,
      timeoutMs,
      skipAuth: options.skipAuth,
      skipErrorInterceptor: options.skipErrorInterceptor,
      metadata: options.metadata,
    };

    for (const interceptor of this.requestInterceptors) {
      ctx = await interceptor(ctx);
      ctx.init.headers = ctx.headers;
    }

    const maxRetries = options.retries ?? (isIdempotentMethod(method) ? this.defaultRetries : 0);
    const baseRetryDelay = options.retryDelayMs ?? this.defaultRetryDelayMs;

    let attempt = 0;
    let refreshedOnce = false;

    while (true) {
      const startedAt = performance.now();
      const { signal, cleanup, didTimeout } = mergeAbortSignals(options.signal, ctx.timeoutMs);

      try {
        const rawResponse = await fetch(ctx.url, {
          ...ctx.init,
          headers: ctx.headers,
          signal,
        });
        cleanup();

        let response = rawResponse;
        const durationMs = Math.round(performance.now() - startedAt);
        for (const interceptor of this.responseInterceptors) {
          const replaced = await interceptor({ request: ctx, response, durationMs });
          if (replaced instanceof Response) {
            response = replaced;
          }
        }

        if (response.ok) {
          return response;
        }

        // Single-flight JWT refresh & replay on 401 for FastAPI auth backends
        if (
          response.status === 401 &&
          !ctx.skipAuth &&
          !options.skipAuthRefresh &&
          !refreshedOnce &&
          this.tokenRefresher &&
          memoryRefreshToken
        ) {
          refreshedOnce = true;
          const refreshed = await this.runTokenRefresh();
          if (refreshed?.accessToken) {
            ctx.headers.set('Authorization', `Bearer ${refreshed.accessToken}`);
            ctx.init.headers = ctx.headers;
            continue;
          }
        }

        // Retry idempotent requests on transient gateway/rate-limit errors
        if (attempt < maxRetries && isIdempotentMethod(method) && isTransientStatus(response.status)) {
          attempt += 1;
          const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
          const backoffMs =
            retryAfterMs ?? Math.min(8_000, baseRetryDelay * Math.pow(2, attempt - 1)) + Math.round(Math.random() * 150);
          await sleep(backoffMs);
          continue;
        }

        const apiError = await this.buildErrorFromResponse(response, ctx.requestId);
        await this.notifyErrorInterceptors(apiError, ctx);
        if (apiError.status === 401 && !ctx.skipAuth && this.unauthorizedHandler) {
          this.unauthorizedHandler(apiError, ctx);
        }
        throw apiError;
      } catch (err) {
        cleanup();

        if (err instanceof ApiError) {
          throw err;
        }

        const isTimedOut = didTimeout();
        const isAbortErr = err instanceof DOMException && err.name === 'AbortError' && !isTimedOut;

        if (!isAbortErr && attempt < maxRetries && isIdempotentMethod(method)) {
          attempt += 1;
          const backoffMs =
            Math.min(8_000, baseRetryDelay * Math.pow(2, attempt - 1)) + Math.round(Math.random() * 150);
          await sleep(backoffMs);
          continue;
        }

        const apiError = new ApiError(
          isTimedOut
            ? `Request timed out after ${ctx.timeoutMs}ms`
            : isAbortErr
              ? 'Request was cancelled'
              : 'Network error: unable to reach the server',
          {
            status: 0,
            code: isTimedOut ? 'TIMEOUT' : isAbortErr ? 'ABORTED' : 'NETWORK_ERROR',
            requestId: ctx.requestId,
            isTimeout: isTimedOut,
            isAborted: isAbortErr,
            isNetworkError: !isAbortErr && !isTimedOut,
            retryable: !isAbortErr,
            cause: err,
          }
        );

        if (!isAbortErr) {
          await this.notifyErrorInterceptors(apiError, ctx);
        }
        throw apiError;
      }
    }
  }

  async request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
    const response = await this.raw(path, options);
    const parseAs = options.parseAs ?? (response.status === 204 ? 'void' : 'json');

    if (parseAs === 'void') {
      return undefined as T;
    }
    if (parseAs === 'blob') {
      return (await response.blob()) as T;
    }
    if (parseAs === 'text') {
      return (await response.text()) as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  get<T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  post<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'POST',
      body: serializeBody(body),
    });
  }

  put<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'PUT',
      body: serializeBody(body),
    });
  }

  patch<T>(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'PATCH',
      body: serializeBody(body),
    });
  }

  delete<T>(path: string, options?: Omit<ApiRequestOptions, 'method'>): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }

  upload<T>(
    path: string,
    formData: FormData,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'POST',
      body: formData,
      timeoutMs: options?.timeoutMs ?? 120_000,
    });
  }

  /**
   * Opens a streaming POST request (SSE / NDJSON) with auth headers, interceptors,
   * correlation ID, and normalized error handling.
   */
  stream(
    path: string,
    body?: unknown,
    options?: Omit<ApiRequestOptions, 'method' | 'body'>
  ): Promise<Response> {
    const headers = new Headers(options?.headers);
    if (!headers.has('Accept')) {
      headers.set('Accept', 'text/event-stream');
    }
    return this.raw(path, {
      ...options,
      method: 'POST',
      headers,
      body: serializeBody(body),
      timeoutMs: options?.timeoutMs ?? 0, // Allow long-lived streaming responses
      retries: 0,
    });
  }
}

function serializeBody(body: unknown): BodyInit | undefined {
  if (body === undefined || body === null) return undefined;
  if (
    typeof body === 'string' ||
    body instanceof FormData ||
    body instanceof URLSearchParams ||
    body instanceof Blob ||
    body instanceof ArrayBuffer
  ) {
    return body;
  }
  return JSON.stringify(body);
}

function tryParseJson(text: string): unknown | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createApiClient(config?: ApiClientConfig): EnterpriseApiClient {
  return new EnterpriseApiClient(config);
}

/** Shared singleton API client configured for same-origin preview or FastAPI backend via VITE_API_BASE_URL. */
export const apiClient = new EnterpriseApiClient();

/**
 * Backward-compatible fetch wrapper routed through the enterprise interceptor pipeline.
 */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = ((init.method || 'GET').toUpperCase() as HttpMethod) || 'GET';
  return apiClient.request<T>(url, {
    ...init,
    method,
  });
}
