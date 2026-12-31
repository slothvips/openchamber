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
          headers: { get: () => 'text/html; charset=utf-8' },
          text: async () => '<html><link rel="icon" href="/site-icon.svg"></html>',
        };
      }
      if (url === 'https://icon-test.example/site-icon.svg') {
        return {
          ok: true,
          headers: { get: () => 'image/svg+xml' },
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
