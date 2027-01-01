import assert from 'node:assert/strict';
import test from 'node:test';
import { CHATGPT_PARTITION, DEEPSEEK_PARTITION, chatGptProxyConfig, configureAiChatEmbeds, configureEmbeddedWebAppSession, configureWebAppProxyForPartition, isEmbeddedWebAppPartition, isEmbeddedWebAppSession, webAppProxyConfig } from './ai-chat-embeds.mjs';

test('resolves env proxies and falls back to the local mixed port', () => {
  assert.equal(chatGptProxyConfig({ https_proxy: 'http://127.0.0.1:7897' }).proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ HTTPS_PROXY: 'http://proxy.test:8080' }).proxyRules, 'http=proxy.test:8080;https=proxy.test:8080');
  assert.equal(chatGptProxyConfig({ all_proxy: 'socks5h://127.0.0.1:7897' }).proxyRules, 'socks5=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ OPENCHAMBER_CHATGPT_PROXY: 'socks5://127.0.0.1:1080' }).proxyRules, 'socks5=127.0.0.1:1080');
  assert.equal(chatGptProxyConfig({}).proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(chatGptProxyConfig({ https_proxy: 'not a url' }), null);
});

const createSessionHarness = ({ failProxy = false } = {}) => {
  const calls = [];
  const sessions = new Map();
  const session = {
    fromPartition: (partition) => {
      if (!sessions.has(partition)) {
        sessions.set(partition, {
          getUserAgent: () => 'Mozilla/5.0 Electron/45.8.1 Chrome/140.0.0.0 Safari/537.36',
          setUserAgent: (...args) => calls.push({ partition, op: 'userAgent', args }),
          webRequest: { onBeforeSendHeaders: (...args) => calls.push({ partition, op: 'headers', args }) },
          setProxy: async (config) => {
            if (failProxy) throw new Error('bad proxy');
            calls.push({ partition, op: 'proxy', config });
          },
          setPermissionRequestHandler: (handler) => calls.push({ partition, op: 'permissionRequest', handler }),
          setPermissionCheckHandler: (handler) => calls.push({ partition, op: 'permissionCheck', handler }),
          setDevicePermissionHandler: (handler) => calls.push({ partition, op: 'devicePermission', handler }),
        });
      }
      return sessions.get(partition);
    },
  };
  return { calls, session };
};

test('configures both dedicated AI chat partitions and proxies only ChatGPT', async () => {
  const { calls, session } = createSessionHarness();
  const applied = await configureAiChatEmbeds({ app: { getName: () => 'OpenChamber' }, session, env: { https_proxy: 'http://127.0.0.1:7897' } });
  assert.equal(applied, true);
  assert.equal(CHATGPT_PARTITION, 'persist:openchamber-chatgpt');
  assert.equal(DEEPSEEK_PARTITION, 'persist:openchamber-deepseek');
  const proxyCalls = calls.filter((call) => call.op === 'proxy');
  assert.equal(proxyCalls.length, 1);
  assert.equal(proxyCalls[0].partition, CHATGPT_PARTITION);
  assert.equal(proxyCalls[0].config.proxyRules, 'http=127.0.0.1:7897;https=127.0.0.1:7897');
  assert.equal(proxyCalls[0].config.proxyBypassRules, '<local>;localhost;127.0.0.1;::1');
  for (const partition of [CHATGPT_PARTITION, DEEPSEEK_PARTITION]) {
    assert.ok(calls.some((call) => call.partition === partition && call.op === 'userAgent'));
    assert.ok(calls.some((call) => call.partition === partition && call.op === 'permissionRequest'));
    assert.ok(calls.some((call) => call.partition === partition && call.op === 'permissionCheck'));
    assert.ok(calls.some((call) => call.partition === partition && call.op === 'devicePermission'));
  }
  const requestHandler = calls.find((call) => call.partition === DEEPSEEK_PARTITION && call.op === 'permissionRequest').handler;
  let allowed = null;
  requestHandler({}, 'clipboard-sanitized-write', (value) => { allowed = value; });
  assert.equal(allowed, true);
  requestHandler({}, 'media', (value) => { allowed = value; });
  assert.equal(allowed, false);
});

test('logs proxy failures without throwing', async () => {
  const warnings = [];
  const { session } = createSessionHarness({ failProxy: true });
  const applied = await configureAiChatEmbeds({ app: { getName: () => 'OpenChamber' }, session, env: {}, log: { warn: (...args) => warnings.push(args) } });
  assert.equal(applied, false);
  assert.equal(warnings.length, 1);
});

test('accepts only embedded web app partitions and hardens custom ones on demand', () => {
  assert.equal(isEmbeddedWebAppPartition('persist:openchamber-webapp-kimi'), true);
  assert.equal(isEmbeddedWebAppPartition('persist:openchamber-browser'), false);
  assert.equal(isEmbeddedWebAppPartition('persist:openchamber-webapp-bad id'), false);
  const { calls, session } = createSessionHarness();
  expectConfig(calls, session);
});

function expectConfig(calls, session) {
  const configured = configureEmbeddedWebAppSession({ app: { getName: () => 'OpenChamber' }, session, partition: 'persist:openchamber-webapp-kimi' });
  assert.equal(configured, true);
  assert.ok(calls.some((call) => call.partition === 'persist:openchamber-webapp-kimi' && call.op === 'userAgent'));
  assert.equal(calls.some((call) => call.op === 'proxy'), false);
}

test('builds system, direct and custom proxy configs for user entries', async () => {
  assert.deepEqual(webAppProxyConfig({ mode: 'system' }), { mode: 'system' });
  assert.deepEqual(webAppProxyConfig({ mode: 'direct' }), { mode: 'direct' });
  assert.deepEqual(webAppProxyConfig({ mode: 'custom', url: 'socks5://127.0.0.1:1080' }), {
    proxyRules: 'socks5=127.0.0.1:1080',
    proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
  });
  const { calls, session } = createSessionHarness();
  const result = await configureWebAppProxyForPartition({ session, args: { partition: 'persist:openchamber-webapp-kimi', proxy: { mode: 'direct' } }, log: { info: () => {} } });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.find((call) => call.op === 'proxy').config.mode, 'direct');
  await assert.rejects(() => configureWebAppProxyForPartition({ session, args: { partition: 'persist:other', proxy: { mode: 'direct' } } }));
  await assert.rejects(() => configureWebAppProxyForPartition({ session, args: { partition: 'persist:openchamber-webapp-kimi', proxy: { mode: 'custom', url: 'not a url' } } }));
});
