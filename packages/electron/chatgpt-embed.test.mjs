import assert from 'node:assert/strict';
import test from 'node:test';
import { CHATGPT_PARTITION, chatGptProxyConfig, configureChatGptEmbed } from './chatgpt-embed.mjs';

test('resolves env proxies and falls back to the local mixed port', () => {
  assert.equal(chatGptProxyConfig({ https_proxy: 'http://127.0.0.1:7897' }).proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ HTTPS_PROXY: 'http://proxy.test:8080' }).proxyRules, 'http=proxy.test:8080;https=proxy.test:8080');
  assert.equal(chatGptProxyConfig({ all_proxy: 'socks5h://127.0.0.1:7897' }).proxyRules, 'socks5=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ OPENCHAMBER_CHATGPT_PROXY: 'socks5://127.0.0.1:1080' }).proxyRules, 'socks5=127.0.0.1:1080');
  assert.equal(chatGptProxyConfig({}).proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ https_proxy: 'not a url' }), null);
});

test('configures the dedicated ChatGPT partition without touching the browser panel session', async () => {
  const calls = [];
  const session = {
    fromPartition: (partition) => ({
      setProxy: async (config) => { calls.push({ partition, config }); },
      setPermissionRequestHandler: (handler) => { calls.push({ partition, permissionRequest: handler }); },
      setPermissionCheckHandler: (handler) => { calls.push({ partition, permissionCheck: handler }); },
      setDevicePermissionHandler: (handler) => { calls.push({ partition, devicePermission: handler }); },
      getUserAgent: () => 'Mozilla/5.0 Electron/45.8.1 Chrome/140.0.0.0 Safari/537.36',
      setUserAgent: (ua) => { calls.push({ partition, ua }); },
      webRequest: { onBeforeSendHeaders: () => {} },
    }),
  };
  const applied = await configureChatGptEmbed({ app: { getName: () => 'OpenChamber' }, session, env: { https_proxy: 'http://127.0.0.1:7897' } });
  assert.equal(applied, true);
  assert.equal(CHATGPT_PARTITION, 'persist:openchamber-chatgpt');
  const proxyCall = calls.find((call) => call.config);
  assert.equal(proxyCall.partition, CHATGPT_PARTITION);
  assert.equal(proxyCall.config.proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(proxyCall.config.proxyBypassRules, '<local>;localhost;127.0.0.1;::1');
  assert.ok(calls.every((call) => call.partition === CHATGPT_PARTITION));
  const requestHandler = calls.find((call) => call.permissionRequest).permissionRequest;
  let allowed = null;
  requestHandler({}, 'clipboard-sanitized-write', (value) => { allowed = value; });
  assert.equal(allowed, true);
  requestHandler({}, 'media', (value) => { allowed = value; });
  assert.equal(allowed, false);
});

test('logs proxy failures without throwing', async () => {
  const warnings = [];
  const session = {
    fromPartition: () => ({
      setProxy: async () => { throw new Error('bad proxy'); },
      setPermissionRequestHandler: () => {},
      setPermissionCheckHandler: () => {},
      setDevicePermissionHandler: () => {},
      getUserAgent: () => 'Mozilla/5.0 Electron/45.8.1 Chrome/140.0.0.0 Safari/537.36',
      setUserAgent: () => {},
      webRequest: { onBeforeSendHeaders: () => {} },
    }),
  };
  const applied = await configureChatGptEmbed({ app: { getName: () => 'OpenChamber' }, session, env: {}, log: { warn: (...args) => warnings.push(args) } });
  assert.equal(applied, false);
  assert.equal(warnings.length, 1);
});
