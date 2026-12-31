import { applyBrowserPanelUserAgent, browserPanelUserAgentOptions } from './browser-panel-security.mjs';

export const CHATGPT_PARTITION = 'persist:openchamber-chatgpt';
export const DEEPSEEK_PARTITION = 'persist:openchamber-deepseek';
const DEFAULT_CHATGPT_PROXY_URL = 'http://127.0.0.1:7897';
const CUSTOM_WEB_APP_PARTITION_PATTERN = /^persist:openchamber-webapp-[A-Za-z0-9_-]{1,64}$/;

export const chatGptProxyConfig = (env = {}) => {
  const raw = env.OPENCHAMBER_CHATGPT_PROXY || env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY || env.all_proxy || env.ALL_PROXY || DEFAULT_CHATGPT_PROXY_URL;
  try {
    const url = new URL(raw);
    const socks = url.protocol === 'socks5:' || url.protocol === 'socks5h:' || url.protocol === 'socks4:' || url.protocol === 'socks4a:';
    if (!socks && url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.includes(':') ? `[${url.hostname}]` : url.hostname;
    const port = url.port || (socks ? '1080' : '80');
    return {
      proxyRules: socks ? `socks5=${host}:${port}` : `http=${host}:${port};https=${host}:${port}`,
      proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
    };
  } catch {
    return null;
  }
};

const hardenEmbeddedSession = ({ app, partitionSession, preferChinese = false }) => {
  const options = browserPanelUserAgentOptions(app);
  applyBrowserPanelUserAgent(partitionSession, process.versions.electron, preferChinese ? { ...options, acceptLanguages: ['zh-CN', 'zh'] } : options);
  partitionSession.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
  partitionSession.setPermissionCheckHandler((_contents, permission) => permission === 'clipboard-sanitized-write');
  partitionSession.setDevicePermissionHandler(() => false);
};

export const isEmbeddedWebAppPartition = (partition) => (
  partition === CHATGPT_PARTITION || partition === DEEPSEEK_PARTITION || CUSTOM_WEB_APP_PARTITION_PATTERN.test(partition)
);

export const configureEmbeddedWebAppSession = ({ app, session, partition }) => {
  if (!isEmbeddedWebAppPartition(partition)) return false;
  hardenEmbeddedSession({ app, partitionSession: session.fromPartition(partition), preferChinese: partition === DEEPSEEK_PARTITION });
  return true;
};

export const configureAiChatEmbeds = async ({ app, session, env = process.env, log }) => {
  configureEmbeddedWebAppSession({ app, session, partition: CHATGPT_PARTITION });
  configureEmbeddedWebAppSession({ app, session, partition: DEEPSEEK_PARTITION });
  const chatGptSession = session.fromPartition(CHATGPT_PARTITION);
  const proxy = chatGptProxyConfig(env);
  if (!proxy) return false;
  try {
    await chatGptSession.setProxy(proxy);
    return true;
  } catch (error) {
    log?.warn?.('[ai-chat-embeds] failed to apply proxy', error);
    return false;
  }
};
