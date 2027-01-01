import { z } from 'zod';
import { isEmbeddedWebAppPartition, webAppProxyConfig, webAppProxySchema } from './ai-chat-embeds.mjs';

const MAX_ICON_BYTES = 512 * 1024;
const MAX_HTML_CHARS = 1024 * 1024;
const MAX_CANDIDATES = 5;
const MAX_CACHE_ENTRIES = 100;
const iconCache = new Map();

const iconRequestSchema = z.object({
  url: z.string().min(1),
  partition: z.string().min(1),
  proxy: webAppProxySchema,
});

const extractAttribute = (tag, name) => {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\x60]+))`, 'i'));
  if (!match) return '';
  return match[1] ?? match[2] ?? match[3] ?? '';
};

const resolveIconUrl = (href, pageUrl) => {
  try {
    const resolved = new URL(href, pageUrl);
    return resolved.protocol === 'http:' || resolved.protocol === 'https:' ? resolved.toString() : null;
  } catch {
    return null;
  }
};

export const extractWebAppIconUrls = (html, pageUrl) => {
  const icons = [];
  const appleIcons = [];
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    const rel = extractAttribute(tag, 'rel').toLowerCase().trim();
    if (!rel) continue;
    const href = extractAttribute(tag, 'href');
    if (!href) continue;
    const resolved = resolveIconUrl(href, pageUrl);
    if (!resolved) continue;
    const tokens = rel.split(/\s+/);
    if (tokens.includes('icon')) icons.push(resolved);
    else if (tokens.some((token) => token.startsWith('apple-touch-icon'))) appleIcons.push(resolved);
  }
  const fallback = resolveIconUrl('/favicon.ico', pageUrl);
  return [...new Set([...icons, ...appleIcons, ...(fallback ? [fallback] : [])])].slice(0, MAX_CANDIDATES);
};

const readBodyBytes = async (response, maxBytes, truncate = false) => {
  const declaredLength = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes && !truncate) return null;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength <= maxBytes) return bytes;
    return truncate ? bytes.slice(0, maxBytes) : null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        if (!truncate) {
          await reader.cancel();
          return null;
        }
        chunks.push(value.slice(0, remaining));
        total = maxBytes;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

const dataUrlForIcon = async (partitionSession, iconUrl) => {
  const response = await partitionSession.fetch(iconUrl, {
    headers: { Accept: 'image/avif,image/webp,image/svg+xml,image/*,*/*;q=0.8' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return null;
  const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const isImage = contentType.startsWith('image/');
  const isBinary = contentType === 'application/octet-stream' || contentType === 'binary/octet-stream';
  if (!isImage && !isBinary) return null;
  const bytes = await readBodyBytes(response, MAX_ICON_BYTES);
  if (!bytes || bytes.byteLength === 0) return null;
  const mime = isImage ? contentType : 'image/x-icon';
  return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
};

const fetchIconUncached = async ({ session, url, partition, proxy }) => {
  const pageUrl = new URL(url);
  if (pageUrl.protocol !== 'http:' && pageUrl.protocol !== 'https:') throw new Error('Invalid web app URL');
  const proxyConfig = webAppProxyConfig(proxy);
  if (!proxyConfig) throw new Error('Invalid proxy configuration');
  const partitionSession = session.fromPartition(partition);
  await partitionSession.setProxy(proxyConfig);
  const pageResponse = await partitionSession.fetch(pageUrl.toString(), {
    headers: { Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(8000),
  });
  if (!pageResponse.ok) return { dataUrl: null };
  const contentType = (pageResponse.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('text/html')) return { dataUrl: null };
  const htmlBytes = await readBodyBytes(pageResponse, MAX_HTML_CHARS, true);
  if (!htmlBytes) return { dataUrl: null };
  const html = new TextDecoder().decode(htmlBytes).slice(0, MAX_HTML_CHARS);
  const iconUrls = extractWebAppIconUrls(html, pageResponse.url || pageUrl.toString());
  for (const iconUrl of iconUrls) {
    try {
      const dataUrl = await dataUrlForIcon(partitionSession, iconUrl);
      if (dataUrl) return { dataUrl };
    } catch {
      continue;
    }
  }
  return { dataUrl: null };
};

export const fetchEmbeddedWebAppIcon = async ({ session, args }) => {
  const parsed = iconRequestSchema.safeParse(args);
  if (!parsed.success) throw new Error('Invalid icon request');
  const { url, partition, proxy } = parsed.data;
  if (!isEmbeddedWebAppPartition(partition)) throw new Error('Invalid web app partition');
  const cacheKey = `${url}|${partition}|${proxy.mode}|${proxy.mode === 'custom' ? proxy.url : ''}`;
  const cached = iconCache.get(cacheKey);
  if (cached) return cached;
  const request = fetchIconUncached({ session, url, partition, proxy })
    .catch(() => ({ dataUrl: null }))
    .then((result) => {
      if (!result.dataUrl) {
        iconCache.delete(cacheKey);
        return result;
      }
      if (iconCache.size > MAX_CACHE_ENTRIES) {
        const oldest = iconCache.keys().next().value;
        if (oldest) iconCache.delete(oldest);
      }
      return result;
    });
  iconCache.set(cacheKey, request);
  return request;
};
