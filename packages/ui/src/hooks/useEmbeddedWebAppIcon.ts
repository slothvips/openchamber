import React from 'react';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';
import { effectiveEmbeddedWebAppProxy, embeddedWebAppPartition, type EmbeddedWebApp } from '@/lib/embeddedWebApps';

type IconState = { key: string; dataUrl: string | null };

export const useEmbeddedWebAppIcon = (app: Pick<EmbeddedWebApp, 'id' | 'url' | 'proxy'>): string | null => {
  const proxy = effectiveEmbeddedWebAppProxy(app);
  const proxyMode = proxy.mode;
  const proxyUrl = proxy.mode === 'custom' ? proxy.url ?? '' : '';
  const partition = embeddedWebAppPartition(app);
  const appUrl = app.url;
  const cacheKey = `${app.id}|${appUrl}|${proxyMode}|${proxyUrl}`;
  const [state, setState] = React.useState<IconState>({ key: '', dataUrl: null });

  React.useEffect(() => {
    if (!isDesktopShell()) {
      setState({ key: cacheKey, dataUrl: null });
      return;
    }
    let cancelled = false;
    void invokeDesktop<{ dataUrl: string | null }>('desktop_fetch_web_app_icon', {
      url: appUrl,
      partition,
      proxy: proxyMode === 'custom' ? { mode: 'custom', url: proxyUrl } : { mode: proxyMode },
    }).then((result) => {
      if (!cancelled) setState({ key: cacheKey, dataUrl: result?.dataUrl ?? null });
    }).catch(() => {
      if (!cancelled) setState({ key: cacheKey, dataUrl: null });
    });
    return () => {
      cancelled = true;
    };
  }, [appUrl, cacheKey, partition, proxyMode, proxyUrl]);

  return state.key === cacheKey ? state.dataUrl : null;
};
