import { z } from 'zod';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';

const MAX_ENTRIES = 12;
const MAX_PROXIES = 20;
const MAX_LABEL_LENGTH = 40;
const MAX_URL_LENGTH = 2048;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const normalizeUrl = (raw: string, protocols: readonly string[], fallbackScheme: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `${fallbackScheme}${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!protocols.includes(parsed.protocol) || !parsed.hostname) return null;
    const normalized = parsed.toString();
    return normalized.length <= MAX_URL_LENGTH ? normalized : null;
  } catch {
    return null;
  }
};

const proxyUrlSchema = z.string()
  .transform((raw) => normalizeUrl(raw, ['http:', 'https:', 'socks5:', 'socks5h:'], 'http://'))
  .pipe(z.string());

const proxySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('system') }),
  z.object({ mode: z.literal('direct') }),
  z.object({ mode: z.literal('custom'), url: proxyUrlSchema }),
]);

const entrySchema = z.object({
  id: z.string().trim().regex(ID_PATTERN),
  label: z.string().trim().min(1).max(MAX_LABEL_LENGTH),
  url: z.string().transform((raw) => normalizeUrl(raw, ['http:', 'https:'], 'https://')).pipe(z.string()),
  proxy: proxySchema.optional(),
});

const appsSchema = z.array(z.unknown()).transform((entries) => {
  const seen = new Set<string>();
  const apps: z.infer<typeof entrySchema>[] = [];
  for (const entry of entries) {
    const parsed = entrySchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    apps.push(parsed.data);
    if (apps.length >= MAX_ENTRIES) break;
  }
  return apps;
});

export const sanitizeEmbeddedWebApps = (candidate: SettingsDocument, result: SanitizedSettings) => {
  if (!Array.isArray(candidate.embeddedWebApps)) return;
  const parsed = appsSchema.safeParse(candidate.embeddedWebApps);
  if (parsed.success) result.embeddedWebApps = parsed.data;
};

const proxyProfileSchema = z.object({
  id: z.string().trim().regex(ID_PATTERN),
  label: z.string().trim().min(1).max(MAX_LABEL_LENGTH),
  url: proxyUrlSchema,
});

const proxyProfilesSchema = z.array(z.unknown()).transform((entries) => {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const profiles: z.infer<typeof proxyProfileSchema>[] = [];
  for (const entry of entries) {
    const parsed = proxyProfileSchema.safeParse(entry);
    if (!parsed.success || seenIds.has(parsed.data.id) || seenUrls.has(parsed.data.url)) continue;
    seenIds.add(parsed.data.id);
    seenUrls.add(parsed.data.url);
    profiles.push(parsed.data);
    if (profiles.length >= MAX_PROXIES) break;
  }
  return profiles;
});

export const sanitizeEmbeddedWebAppProxyProfiles = (candidate: SettingsDocument, result: SanitizedSettings) => {
  if (!Array.isArray(candidate.embeddedWebAppProxyProfiles)) return;
  const parsed = proxyProfilesSchema.safeParse(candidate.embeddedWebAppProxyProfiles);
  if (parsed.success) result.embeddedWebAppProxyProfiles = parsed.data;
};
