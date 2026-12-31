import React from 'react';
import { isDesktopShell, invokeDesktop } from '@/lib/desktop';
import { effectiveEmbeddedWebAppProxy, embeddedWebAppPartition, type EmbeddedWebApp } from '@/lib/embeddedWebApps';

const configureWebAppProxy = async (app: EmbeddedWebApp): Promise<void> => {
  if (!isDesktopShell()) return;
  await invokeDesktop('desktop_configure_web_app_proxy', {
    partition: embeddedWebAppPartition(app),
    proxy: effectiveEmbeddedWebAppProxy(app),
  });
};

export const useSyncEmbeddedWebAppProxies = (apps: readonly EmbeddedWebApp[]): void => {
  React.useEffect(() => {
    if (!isDesktopShell()) return;
    for (const app of apps) {
      void configureWebAppProxy(app).catch((error) => console.warn('[web-apps] failed to apply proxy', error));
    }
  }, [apps]);
};

export const useReloadOnWebAppProxyChange = (app: EmbeddedWebApp, onChanged: () => void): void => {
  const proxy = effectiveEmbeddedWebAppProxy(app);
  const proxyKey = `${proxy.mode}|${proxy.url ?? ''}`;
  const initialProxyKeyRef = React.useRef(proxyKey);

  React.useEffect(() => {
    if (initialProxyKeyRef.current === proxyKey) return;
    initialProxyKeyRef.current = proxyKey;
    void configureWebAppProxy(app)
      .then(onChanged)
      .catch((error) => console.warn('[web-apps] failed to update proxy', error));
  }, [app, onChanged, proxyKey]);
};
