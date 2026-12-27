import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Globe,
  KeyRound,
  Loader2,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../../services/api';
import type {
  ApiAuthType,
  ApiConnectorMethod,
  ApiConnectorTriggerMode,
  DataSource,
} from '../../shared/types';

interface TestApiResponse {
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  contentType?: string;
  endpointLabel?: string;
  extractedCount?: number;
  payloadPreview?: string;
  error?: string;
}

const PRESETS: Array<{
  id: string;
  label: string;
  name: string;
  description: string;
  baseUrl: string;
  endpointPath: string;
  method: ApiConnectorMethod;
  queryTemplate: string;
  responsePath: string;
  triggerMode: ApiConnectorTriggerMode;
  sampleKeywords: string;
}> = [
  {
    id: 'jsonplaceholder',
    label: 'Public Posts API',
    name: 'Live Updates Feed',
    description: 'Fetches real-time sample posts directly over REST without creating embeddings.',
    baseUrl: 'https://jsonplaceholder.typicode.com',
    endpointPath: '/posts',
    method: 'GET',
    queryTemplate: '_limit=3',
    responsePath: '',
    triggerMode: 'always',
    sampleKeywords: 'posts, updates, feed, live',
  },
  {
    id: 'github-repo',
    label: 'GitHub Repo Stats',
    name: 'GitHub React Telemetry',
    description: 'Reads live repository metadata, open issues, and star counts from GitHub REST API.',
    baseUrl: 'https://api.github.com',
    endpointPath: '/repos/facebook/react',
    method: 'GET',
    queryTemplate: '',
    responsePath: '',
    triggerMode: 'auto',
    sampleKeywords: 'github, react, stars, repo, issues',
  },
  {
    id: 'custom',
    label: 'Custom REST',
    name: '',
    description: '',
    baseUrl: 'https://',
    endpointPath: '/v1/search',
    method: 'GET',
    queryTemplate: 'q={{query}}',
    responsePath: 'data',
    triggerMode: 'always',
    sampleKeywords: '',
  },
];

export function ApiConnectorModal({
  open,
  editingSource,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingSource: DataSource | null;
  onClose: () => void;
  onSaved: (source: DataSource, isNew: boolean) => void;
}) {
  const [name, setName] = useState('');
  const [scope, setScope] = useState<DataSource['scope']>('organization');
  const [description, setDescription] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://');
  const [endpointPath, setEndpointPath] = useState('');
  const [method, setMethod] = useState<ApiConnectorMethod>('GET');
  const [queryTemplate, setQueryTemplate] = useState('');
  const [bodyTemplate, setBodyTemplate] = useState('{\n  "query": "{{query}}",\n  "role": "{{user_role}}"\n}');
  const [responsePath, setResponsePath] = useState('');
  const [authType, setAuthType] = useState<ApiAuthType>('none');
  const [authHeaderName, setAuthHeaderName] = useState('X-API-Key');
  const [authSecret, setAuthSecret] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [timeoutMs, setTimeoutMs] = useState(5000);
  const [cacheTtlSeconds, setCacheTtlSeconds] = useState(60);
  const [maxPayloadChars, setMaxPayloadChars] = useState(6000);
  const [triggerMode, setTriggerMode] = useState<ApiConnectorTriggerMode>('always');
  const [sampleKeywords, setSampleKeywords] = useState('');
  const [sampleQuery, setSampleQuery] = useState('status');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestApiResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setFormError(null);
    setAuthSecret('');
    setClearSecret(false);

    if (editingSource?.apiConfig) {
      const cfg = editingSource.apiConfig;
      setName(editingSource.name);
      setScope(editingSource.scope);
      setDescription(editingSource.description);
      setBaseUrl(cfg.baseUrl);
      setEndpointPath(cfg.endpointPath);
      setMethod(cfg.method);
      setQueryTemplate(cfg.queryTemplate);
      setBodyTemplate(cfg.bodyTemplate || '{\n  "query": "{{query}}"\n}');
      setResponsePath(cfg.responsePath);
      setAuthType(cfg.authType);
      setAuthHeaderName(cfg.authHeaderName || (cfg.authType === 'api_key_query' ? 'api_key' : 'X-API-Key'));
      setTimeoutMs(cfg.timeoutMs || 5000);
      setCacheTtlSeconds(cfg.cacheTtlSeconds ?? 60);
      setMaxPayloadChars(cfg.maxPayloadChars || 6000);
      setTriggerMode(cfg.triggerMode || 'always');
      setSampleKeywords((cfg.sampleKeywords || []).join(', '));
    } else {
      setName('');
      setScope('organization');
      setDescription('');
      setBaseUrl('https://');
      setEndpointPath('');
      setMethod('GET');
      setQueryTemplate('');
      setBodyTemplate('{\n  "query": "{{query}}",\n  "role": "{{user_role}}"\n}');
      setResponsePath('');
      setAuthType('none');
      setAuthHeaderName('X-API-Key');
      setTimeoutMs(5000);
      setCacheTtlSeconds(60);
      setMaxPayloadChars(6000);
      setTriggerMode('always');
      setSampleKeywords('');
    }
  }, [open, editingSource]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    if (preset.name) setName(preset.name);
    if (preset.description) setDescription(preset.description);
    setBaseUrl(preset.baseUrl);
    setEndpointPath(preset.endpointPath);
    setMethod(preset.method);
    setQueryTemplate(preset.queryTemplate);
    setResponsePath(preset.responsePath);
    setTriggerMode(preset.triggerMode);
    setSampleKeywords(preset.sampleKeywords);
    setAuthType('none');
    setAuthSecret('');
    setTestResult(null);
    setFormError(null);
  };

  const buildPayload = () => ({
    name: name.trim(),
    scope,
    description: description.trim(),
    baseUrl: baseUrl.trim(),
    endpointPath: endpointPath.trim(),
    method,
    queryTemplate: queryTemplate.trim(),
    bodyTemplate: method === 'POST' ? bodyTemplate : '',
    responsePath: responsePath.trim(),
    authType,
    authHeaderName: authHeaderName.trim() || (authType === 'api_key_query' ? 'api_key' : 'X-API-Key'),
    authSecret: authSecret.trim() || undefined,
    clearSecret,
    timeoutMs: Number(timeoutMs) || 5000,
    cacheTtlSeconds: Number(cacheTtlSeconds) || 0,
    maxPayloadChars: Number(maxPayloadChars) || 6000,
    triggerMode,
    sampleKeywords: sampleKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    lastTestStatus: testResult?.httpStatus ?? undefined,
    lastTestLatencyMs: testResult?.latencyMs ?? undefined,
  });

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    setFormError(null);
    try {
      const res = await apiFetch<TestApiResponse>('/api/admin/sources/test-api', {
        method: 'POST',
        body: JSON.stringify({
          ...buildPayload(),
          sourceId: editingSource?.id,
          sampleQuery: sampleQuery.trim() || 'status',
        }),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'Unable to test endpoint.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('Connector name is required.');
      return;
    }
    if (!baseUrl.trim() || baseUrl.trim() === 'https://') {
      setFormError('Provide a valid public HTTPS endpoint URL.');
      return;
    }
    setSaving(true);
    try {
      if (editingSource) {
        const res = await apiFetch<{ source: DataSource }>(
          `/api/admin/sources/${editingSource.id}/api`,
          {
            method: 'PATCH',
            body: JSON.stringify(buildPayload()),
          }
        );
        onSaved(res.source, false);
      } else {
        const res = await apiFetch<{ source: DataSource }>('/api/admin/sources/api', {
          method: 'POST',
          body: JSON.stringify(buildPayload()),
        });
        onSaved(res.source, true);
      }
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save API connector.');
    } finally {
      setSaving(false);
    }
  };

  const hasExistingSecret = Boolean(editingSource?.apiConfig?.hasAuthSecret) && !clearSecret;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-connector-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 10 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/80 bg-white/95 shadow-2xl backdrop-blur-2xl dark:border-white/[0.12] dark:bg-[#0D1326]/95"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-slate-200/75 px-6 py-4 dark:border-white/[0.08]">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-cyan-500 text-white shadow-md shadow-emerald-600/25">
                  <Globe className="h-4.5 w-4.5" />
                </span>
                <div>
                  <h2
                    id="api-connector-modal-title"
                    className="font-display text-base font-semibold text-slate-900 dark:text-white"
                  >
                    {editingSource ? `Edit API Connector · ${editingSource.name}` : 'New Live API Connector'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Connect a REST endpoint queried in parallel during chat — no embeddings required.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/[0.08] dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
              {/* Quick-fill presets */}
              {!editingSource && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/75 bg-slate-50/75 px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <FlaskConical className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Quick preset:
                  </span>
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:border-emerald-400/60 dark:hover:text-emerald-300"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Identity */}
              <div className="grid gap-3.5 sm:grid-cols-[1.5fr_1fr]">
                <div>
                  <label htmlFor="api-name" className="block font-medium text-slate-700 dark:text-slate-300">
                    Connector name
                  </label>
                  <input
                    id="api-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Incident Status API"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="api-scope" className="block font-medium text-slate-700 dark:text-slate-300">
                    Access scope
                  </label>
                  <select
                    id="api-scope"
                    value={scope}
                    onChange={(e) => setScope(e.target.value as DataSource['scope'])}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  >
                    <option value="organization">Organization</option>
                    <option value="engineering">Engineering</option>
                    <option value="product">Product</option>
                    <option value="security">Security (admin &amp; analyst)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="api-desc" className="block font-medium text-slate-700 dark:text-slate-300">
                  Description &amp; data hint
                </label>
                <input
                  id="api-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what live data this API returns so users know when to select it…"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                />
              </div>

              {/* Endpoint Request Builder */}
              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/55 p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 dark:text-white">REST Endpoint</h3>
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                    Variables: {'{{query}}'}, {'{{user_role}}'}
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-[110px_1.6fr_1fr]">
                  <div>
                    <label htmlFor="api-method" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Method
                    </label>
                    <select
                      id="api-method"
                      value={method}
                      onChange={(e) => setMethod(e.target.value as ApiConnectorMethod)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="api-base-url" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Base URL (HTTPS)
                    </label>
                    <input
                      id="api-base-url"
                      type="url"
                      required
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://api.example.com"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="api-path" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Endpoint path
                    </label>
                    <input
                      id="api-path"
                      type="text"
                      value={endpointPath}
                      onChange={(e) => setEndpointPath(e.target.value)}
                      placeholder="/v1/posts"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="api-query" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Query params template
                    </label>
                    <input
                      id="api-query"
                      type="text"
                      value={queryTemplate}
                      onChange={(e) => setQueryTemplate(e.target.value)}
                      placeholder="q={{query}}&limit=5"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="api-response-path" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      JSON response path (optional)
                    </label>
                    <input
                      id="api-response-path"
                      type="text"
                      value={responsePath}
                      onChange={(e) => setResponsePath(e.target.value)}
                      placeholder="e.g. data.items (blank = full payload)"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                </div>

                {method === 'POST' && (
                  <div>
                    <label htmlFor="api-body" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      JSON request body template
                    </label>
                    <textarea
                      id="api-body"
                      rows={3}
                      value={bodyTemplate}
                      onChange={(e) => setBodyTemplate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                )}
              </div>

              {/* Auth & Server-side Secret */}
              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/55 p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                    <KeyRound className="h-3.5 w-3.5 text-indigo-600 dark:text-cyan-400" />
                    <span>Authentication</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Stored server-side only
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="api-auth-type" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      Auth method
                    </label>
                    <select
                      id="api-auth-type"
                      value={authType}
                      onChange={(e) => {
                        const next = e.target.value as ApiAuthType;
                        setAuthType(next);
                        if (next === 'api_key_query' && authHeaderName === 'X-API-Key') {
                          setAuthHeaderName('api_key');
                        } else if (next === 'api_key_header' && authHeaderName === 'api_key') {
                          setAuthHeaderName('X-API-Key');
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    >
                      <option value="none">None (public API)</option>
                      <option value="bearer">Bearer Token</option>
                      <option value="api_key_header">API Key (header)</option>
                      <option value="api_key_query">API Key (query param)</option>
                      <option value="basic">Basic Auth (user:pass)</option>
                    </select>
                  </div>

                  {(authType === 'api_key_header' || authType === 'api_key_query') && (
                    <div>
                      <label htmlFor="api-auth-header" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {authType === 'api_key_query' ? 'Query parameter name' : 'Header name'}
                      </label>
                      <input
                        id="api-auth-header"
                        type="text"
                        value={authHeaderName}
                        onChange={(e) => setAuthHeaderName(e.target.value)}
                        placeholder={authType === 'api_key_query' ? 'api_key' : 'X-API-Key'}
                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                      />
                    </div>
                  )}
                </div>

                {authType !== 'none' && (
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="api-secret" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {hasExistingSecret
                          ? 'Credential (configured · leave blank to keep existing)'
                          : authType === 'basic'
                            ? 'username:password'
                            : 'API token / key'}
                      </label>
                      {editingSource?.apiConfig?.hasAuthSecret && (
                        <button
                          type="button"
                          onClick={() => {
                            setClearSecret((prev) => !prev);
                            setAuthSecret('');
                          }}
                          className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
                        >
                          {clearSecret ? 'Undo clear' : 'Remove saved credential'}
                        </button>
                      )}
                    </div>
                    <input
                      id="api-secret"
                      type="password"
                      autoComplete="new-password"
                      disabled={clearSecret}
                      value={authSecret}
                      onChange={(e) => setAuthSecret(e.target.value)}
                      placeholder={hasExistingSecret ? '••••••••••••••••' : 'Paste secret value (never sent back to browser)'}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none disabled:opacity-50 dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                    />
                  </div>
                )}
              </div>

              {/* Execution Policy */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label htmlFor="api-trigger" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Trigger mode
                  </label>
                  <select
                    id="api-trigger"
                    value={triggerMode}
                    onChange={(e) => setTriggerMode(e.target.value as ApiConnectorTriggerMode)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  >
                    <option value="always">Always run</option>
                    <option value="auto">Auto-match keywords</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="api-timeout" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Timeout (ms)
                  </label>
                  <input
                    id="api-timeout"
                    type="number"
                    min={1500}
                    max={12000}
                    step={500}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="api-cache" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Cache TTL (sec)
                  </label>
                  <input
                    id="api-cache"
                    type="number"
                    min={0}
                    max={3600}
                    value={cacheTtlSeconds}
                    onChange={(e) => setCacheTtlSeconds(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="api-max-chars" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Max chars
                  </label>
                  <input
                    id="api-max-chars"
                    type="number"
                    min={400}
                    max={16000}
                    step={200}
                    value={maxPayloadChars}
                    onChange={(e) => setMaxPayloadChars(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  />
                </div>
              </div>

              {triggerMode === 'auto' && (
                <div>
                  <label htmlFor="api-keywords" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Trigger keywords (comma-separated)
                  </label>
                  <input
                    id="api-keywords"
                    type="text"
                    value={sampleKeywords}
                    onChange={(e) => setSampleKeywords(e.target.value)}
                    placeholder="orders, shipment, inventory, status"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-white"
                  />
                </div>
              )}

              {/* Live Test Connection Dry-Run */}
              <div className="space-y-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/45 p-4 dark:border-emerald-500/25 dark:bg-emerald-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-white">Test Connection</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Runs a live server-side fetch to verify reachability, status code, and JSON preview.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={sampleQuery}
                      onChange={(e) => setSampleQuery(e.target.value)}
                      placeholder="Sample query"
                      aria-label="Sample test query"
                      className="w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-white/10 dark:bg-[#10162B] dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleTest()}
                      disabled={testing || !baseUrl.trim() || baseUrl.trim() === 'https://'}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {testing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {testing ? 'Testing…' : 'Test endpoint'}
                    </button>
                  </div>
                </div>

                {testResult && (
                  <div
                    className={`rounded-xl border p-3 text-xs ${
                      testResult.ok
                        ? 'border-emerald-300/80 bg-white/90 dark:border-emerald-500/30 dark:bg-[#0B1221]'
                        : 'border-rose-300/80 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-950/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          testResult.ok
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {testResult.ok ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <AlertCircle className="h-4 w-4" />
                        )}
                        {testResult.ok
                          ? `HTTP ${testResult.httpStatus ?? 200} OK`
                          : testResult.httpStatus
                            ? `HTTP ${testResult.httpStatus} Failed`
                            : 'Connection failed'}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {testResult.latencyMs} ms
                        {typeof testResult.extractedCount === 'number'
                          ? ` · ${testResult.extractedCount} items`
                          : ''}
                      </span>
                    </div>
                    {testResult.error && (
                      <p className="mt-1.5 text-rose-700 dark:text-rose-300">{testResult.error}</p>
                    )}
                    {testResult.payloadPreview && (
                      <pre className="mt-2 max-h-44 overflow-auto rounded-lg border border-slate-200/80 bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-200 dark:border-white/10">
                        {testResult.payloadPreview}
                      </pre>
                    )}
                  </div>
                )}
              </div>

              {/* Footer buttons */}
              <div className="flex items-center justify-end gap-2 border-t border-slate-200/75 pt-4 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-600/20 hover:brightness-110 disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editingSource ? 'Save connector' : 'Register API Connector'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
