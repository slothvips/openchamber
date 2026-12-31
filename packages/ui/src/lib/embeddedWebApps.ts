import { z } from 'zod';

export type EmbeddedWebAppProxyMode = 'system' | 'direct' | 'custom';

export const isEmbeddedWebAppProxyMode = (value: string): value is EmbeddedWebAppProxyMode => value === 'system' || value === 'direct' || value === 'custom';

export type EmbeddedWebAppProxy = {
  mode: EmbeddedWebAppProxyMode;
  url?: string;
};

export type EmbeddedWebApp = {
  id: string;
  label: string;
  url: string;
  proxy?: EmbeddedWebAppProxy;
};

export const EMBEDDED_WEB_APPS_MAX = 12;
export const EMBEDDED_WEB_APP_LABEL_MAX = 40;
const EMBEDDED_WEB_APP_URL_MAX = 2048;
const EMBEDDED_WEB_APP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const DEFAULT_CHATGPT_PROXY_URL = 'http://127.0.0.1:7897';

export const normalizeEmbeddedWebAppProxyUrl = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol) || !parsed.hostname) return null;
    const normalized = parsed.toString();
    return normalized.length <= EMBEDDED_WEB_APP_URL_MAX ? normalized : null;
  } catch {
    return null;
  }
};

export const DEFAULT_EMBEDDED_WEB_APPS: readonly EmbeddedWebApp[] = [
  { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
  { id: 'deepseek', label: 'DeepSeek', url: 'https://chat.deepseek.com/' },
];

export const normalizeEmbeddedWebAppUrl = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    const normalized = parsed.toString();
    return normalized.length <= EMBEDDED_WEB_APP_URL_MAX ? normalized : null;
  } catch {
    return null;
  }
};

const proxyUrlSchema = z.string().transform((raw) => normalizeEmbeddedWebAppProxyUrl(raw)).pipe(z.string());

const embeddedWebAppProxySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('system') }),
  z.object({ mode: z.literal('direct') }),
  z.object({ mode: z.literal('custom'), url: proxyUrlSchema }),
]);

const embeddedWebAppEntrySchema = z.object({
  id: z.string().trim().regex(EMBEDDED_WEB_APP_ID_PATTERN),
  label: z.string().trim().min(1).max(EMBEDDED_WEB_APP_LABEL_MAX),
  url: z.string().transform((raw) => normalizeEmbeddedWebAppUrl(raw)).pipe(z.string()),
  proxy: embeddedWebAppProxySchema.optional(),
});

export const embeddedWebAppsSchema = z.array(z.unknown()).transform((entries) => {
  const seen = new Set<string>();
  const result: EmbeddedWebApp[] = [];
  for (const entry of entries) {
    const parsed = embeddedWebAppEntrySchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    result.push(parsed.data);
    if (result.length >= EMBEDDED_WEB_APPS_MAX) break;
  }
  return result;
});

export const createEmbeddedWebAppId = (): string => `app-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

const hostnameOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

const isHost = (hostname: string, domain: string): boolean => hostname === domain || hostname.endsWith(`.${domain}`);

export const isChatGptWebApp = (app: Pick<EmbeddedWebApp, 'url'>): boolean => {
  const hostname = hostnameOf(app.url);
  return isHost(hostname, 'chatgpt.com') || isHost(hostname, 'chat.openai.com');
};

export const isDeepSeekWebApp = (app: Pick<EmbeddedWebApp, 'url'>): boolean => isHost(hostnameOf(app.url), 'deepseek.com');

export const effectiveEmbeddedWebAppProxy = (app: Pick<EmbeddedWebApp, 'url' | 'proxy'>): EmbeddedWebAppProxy => {
  if (app.proxy) return app.proxy;
  if (isChatGptWebApp(app)) return { mode: 'custom', url: DEFAULT_CHATGPT_PROXY_URL };
  return { mode: 'system' };
};

export const embeddedWebAppProxyLabel = (proxy: EmbeddedWebAppProxy): string => {
  if (proxy.mode === 'system') return '跟随系统';
  if (proxy.mode === 'direct') return '直连';
  return proxy.url ?? '自定义代理';
};

export const embeddedWebAppPartition = (app: Pick<EmbeddedWebApp, 'id' | 'url'>): string => {
  if (isChatGptWebApp(app)) return 'persist:openchamber-chatgpt';
  if (isDeepSeekWebApp(app)) return 'persist:openchamber-deepseek';
  return `persist:openchamber-webapp-${app.id}`;
};

export const hasEmbeddedWebAppUrl = (apps: readonly EmbeddedWebApp[], url: string): boolean => {
  const target = normalizeEmbeddedWebAppUrl(url);
  if (!target) return false;
  return apps.some((app) => normalizeEmbeddedWebAppUrl(app.url) === target);
};
