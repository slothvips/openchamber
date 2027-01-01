import React from 'react';
import { z } from 'zod';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';
import { embeddedWebAppPartition, type EmbeddedWebApp } from '@/lib/embeddedWebApps';
import {
  EMBEDDED_WEB_APP_AUTH_SYNCED_EVENT,
  isEmbeddedWebAppAutoAuthSyncEnabled,
  type EmbeddedWebAppAuthSyncResult,
} from '@/lib/embeddedWebAppAuthSync';

const authSyncedEventSchema = z.object({ appId: z.string() });

export const useEmbeddedWebAppAuthSync = (
  app: Pick<EmbeddedWebApp, 'id' | 'url'>,
  open: boolean,
  onReload: () => void,
): boolean => {
  const key = `${app.id}|${app.url}`;
  const [readyKey, setReadyKey] = React.useState<string | null>(null);
  const readyKeyRef = React.useRef<string | null>(null);
  const reloadRef = React.useRef(onReload);
  reloadRef.current = onReload;
  const markReady = React.useCallback((nextKey: string) => {
    readyKeyRef.current = nextKey;
    setReadyKey(nextKey);
  }, []);

  React.useEffect(() => {
    if (!open || !isDesktopShell()) return;
    const alreadyReady = readyKeyRef.current === key;
    if (!isEmbeddedWebAppAutoAuthSyncEnabled()) {
      if (!alreadyReady) markReady(key);
      return;
    }
    let cancelled = false;
    const partition = embeddedWebAppPartition({ id: app.id, url: app.url });
    void invokeDesktop<EmbeddedWebAppAuthSyncResult>('desktop_sync_web_app_cookies', {
      url: app.url,
      partition,
      mode: 'auto',
    }).then((result) => {
      if (cancelled) return;
      if (!alreadyReady) markReady(key);
      else if (result?.ok && result.imported > 0) reloadRef.current();
    }).catch(() => {
      if (!cancelled && !alreadyReady) markReady(key);
    });
    return () => {
      cancelled = true;
    };
  }, [app.id, app.url, key, markReady, open]);

  React.useEffect(() => {
    const onSynced = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const parsed = authSyncedEventSchema.safeParse(event.detail);
      if (parsed.success && parsed.data.appId === app.id) reloadRef.current();
    };
    window.addEventListener(EMBEDDED_WEB_APP_AUTH_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(EMBEDDED_WEB_APP_AUTH_SYNCED_EVENT, onSynced);
  }, [app.id]);

  return !isDesktopShell() || readyKey === key;
};
