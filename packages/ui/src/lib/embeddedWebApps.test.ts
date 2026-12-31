import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_EMBEDDED_WEB_APPS,
  EMBEDDED_WEB_APPS_MAX,
  createEmbeddedWebAppId,
  effectiveEmbeddedWebAppProxy,
  embeddedWebAppPartition,
  embeddedWebAppProxyLabel,
  embeddedWebAppsSchema,
  hasEmbeddedWebAppUrl,
  normalizeEmbeddedWebAppUrl,
} from './embeddedWebApps';

describe('embedded web apps', () => {
  test('normalizes http(s) urls and rejects other schemes', () => {
    expect(normalizeEmbeddedWebAppUrl('chat.deepseek.com')).toBe('https://chat.deepseek.com/');
    expect(normalizeEmbeddedWebAppUrl('https://example.com/path')).toBe('https://example.com/path');
    expect(normalizeEmbeddedWebAppUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeEmbeddedWebAppUrl('   ')).toBeNull();
  });

  test('keeps valid entries, drops invalid ones and caps the list', () => {
    const parsed = embeddedWebAppsSchema.parse([
      { id: 'chatgpt', label: ' ChatGPT ', url: 'https://chatgpt.com/' },
      { id: 'bad id', label: 'Bad', url: 'https://example.com/' },
      { id: 'bad-url', label: 'Bad', url: 'ftp://example.com/' },
      { id: 'chatgpt', label: 'Duplicate', url: 'https://example.org/' },
      ...Array.from({ length: 20 }, (_, index) => ({ id: `app-${index}`, label: `App ${index}`, url: `https://example.com/${index}` })),
    ]);
    expect(parsed[0]).toEqual({ id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' });
    expect(parsed).toHaveLength(EMBEDDED_WEB_APPS_MAX);
    expect(embeddedWebAppsSchema.parse([])).toEqual([]);
  });

  test('assigns dedicated partitions for known sites and per-app partitions for custom ones', () => {
    expect(embeddedWebAppPartition(DEFAULT_EMBEDDED_WEB_APPS[0])).toBe('persist:openchamber-chatgpt');
    expect(embeddedWebAppPartition(DEFAULT_EMBEDDED_WEB_APPS[1])).toBe('persist:openchamber-deepseek');
    expect(embeddedWebAppPartition({ id: 'kimi', url: 'https://www.kimi.com/' })).toBe('persist:openchamber-webapp-kimi');
    expect(embeddedWebAppPartition({ id: 'custom', url: 'https://chatgpt.com/' })).toBe('persist:openchamber-chatgpt');
  });

  test('parses proxy settings and applies defaults by site', () => {
    const parsed = embeddedWebAppsSchema.parse([
      { id: 'a', label: 'A', url: 'https://example.com/', proxy: { mode: 'custom', url: '127.0.0.1:7897' } },
      { id: 'b', label: 'B', url: 'https://example.org/', proxy: { mode: 'direct' } },
      { id: 'c', label: 'C', url: 'https://example.net/', proxy: { mode: 'custom', url: 'ftp://bad' } },
    ]);
    expect(parsed).toEqual([
      { id: 'a', label: 'A', url: 'https://example.com/', proxy: { mode: 'custom', url: 'http://127.0.0.1:7897/' } },
      { id: 'b', label: 'B', url: 'https://example.org/', proxy: { mode: 'direct' } },
    ]);
    expect(effectiveEmbeddedWebAppProxy({ url: 'https://chatgpt.com/' })).toEqual({ mode: 'custom', url: 'http://127.0.0.1:7897' });
    expect(effectiveEmbeddedWebAppProxy({ url: 'https://example.com/' })).toEqual({ mode: 'system' });
    expect(embeddedWebAppProxyLabel({ mode: 'direct' })).toBe('直连');
  });

  test('creates compact ids and detects duplicate urls', () => {
    expect(/^app-[a-f0-9]{16}$/.test(createEmbeddedWebAppId())).toBe(true);
    expect(hasEmbeddedWebAppUrl([...DEFAULT_EMBEDDED_WEB_APPS], 'https://chatgpt.com')).toBe(true);
    expect(hasEmbeddedWebAppUrl([...DEFAULT_EMBEDDED_WEB_APPS], 'https://example.com')).toBe(false);
  });
});
