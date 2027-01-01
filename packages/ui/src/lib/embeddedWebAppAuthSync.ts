export type EmbeddedWebAppAuthSyncResult = {
  ok: boolean;
  profile?: string;
  matched: number;
  imported: number;
  skipped: number;
  failed: number;
  reason?: string;
  message?: string;
};

const AUTO_SYNC_STORAGE_KEY = 'openchamber:embedded-web-app-auth-sync:auto';

export const EMBEDDED_WEB_APP_AUTH_SYNCED_EVENT = 'openchamber:embedded-web-app-auth-synced';

export const isEmbeddedWebAppAutoAuthSyncEnabled = (): boolean => {
  try {
    return localStorage.getItem(AUTO_SYNC_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
};

export const setEmbeddedWebAppAutoAuthSyncEnabled = (enabled: boolean): void => {
  try {
    localStorage.setItem(AUTO_SYNC_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    return;
  }
};

export const notifyEmbeddedWebAppAuthSynced = (appId: string): void => {
  window.dispatchEvent(new CustomEvent(EMBEDDED_WEB_APP_AUTH_SYNCED_EVENT, { detail: { appId } }));
};
