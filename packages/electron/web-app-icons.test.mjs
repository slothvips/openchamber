import assert from 'node:assert/strict';
import test from 'node:test';
import { extractWebAppIconUrls, fetchEmbeddedWebAppIcon } from './web-app-icons.mjs';

test('extracts declared icon links before falling back to favicon.ico', () => {
  assert.deepEqual(extractWebAppIconUrls('<link rel="icon" href="/cdn/logo.svg"><link rel="apple-touch-icon" href="/touch.png">', 'https://example.com/'), [
    'https://example.com/cdn/logo.svg',
    'https://example.com/touch.png',
    'https://example.com/favicon.ico',
  ]);
  assert.deepEqual(extractWebAppIconUrls('<link rel="shortcut icon" href="/fav.ico">', 'https://example.com/app/'), [
    'https://example.com/fav.ico',
    'https://example.com/favicon.ico',
  ]);
});

test('fetches the page icon with the configured partition proxy and returns a data URL', async () => {
  const calls = [];
  const partitionSession = {
    setProxy: async (config) => { calls.push({ op: 'proxy', config }); },
    fetch: async (url) => {
      calls.push({ op: 'fetch', url });
      if (url === 'https://icon-test.example/') {
        return {
          ok: true,
          url,
          headers: { get: (name) => (name === 'content-type' ? 'text/html; charset=utf-8' : '0') },
          arrayBuffer: async () => Buffer.from('<html><link rel="icon" href="/site-icon.svg"></html>'),
        };
      }
      if (url === 'https://icon-test.example/site-icon.svg') {
        return {
          ok: true,
          headers: { get: (name) => (name === 'content-type' ? 'image/svg+xml' : '0') },
          arrayBuffer: async () => Buffer.from('<svg></svg>'),
        };
      }
      throw new Error(`unexpected url ${url}`);
    },
  };
  const session = { fromPartition: () => partitionSession };
  const result = await fetchEmbeddedWebAppIcon({
    session,
    args: {
      url: 'https://icon-test.example/',
      partition: 'persist:openchamber-webapp-icons',
      proxy: { mode: 'custom', url: 'http://127.0.0.1:7897' },
    },
  });
  assert.equal(result.dataUrl, `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`);
  assert.equal(calls[0].op, 'proxy');
  assert.equal(calls[0].config.proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.deepEqual(calls.filter((call) => call.op === 'fetch').map((call) => call.url), [
    'https://icon-test.example/',
    'https://icon-test.example/site-icon.svg',
  ]);
});

test('rejects an oversized icon without buffering its body', async () => {
  const partitionSession = {
    setProxy: async () => {},
    fetch: async (url) => {
      if (url === 'https://big-icon.example/') {
        return {
          ok: true,
          url,
          headers: { get: (name) => (name === 'content-type' ? 'text/html' : '0') },
          arrayBuffer: async () => Buffer.from('<link rel="icon" href="/huge.png">'),
        };
      }
      return {
        ok: true,
        headers: { get: (name) => (name === 'content-type' ? 'image/png' : name === 'content-length' ? String(1024 * 1024) : null) },
        arrayBuffer: async () => { throw new Error('body should not be read'); },
      };
    },
  };
  const result = await fetchEmbeddedWebAppIcon({
    session: { fromPartition: () => partitionSession },
    args: { url: 'https://big-icon.example/', partition: 'persist:openchamber-webapp-big', proxy: { mode: 'direct' } },
  });
  assert.equal(result.dataUrl, null);
});
