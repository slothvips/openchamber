import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DEFAULT_EMBEDDED_WEB_APPS,
  EMBEDDED_WEB_APPS_MAX,
  EMBEDDED_WEB_APP_LABEL_MAX,
  EMBEDDED_WEB_APP_PROXY_LABEL_MAX,
  EMBEDDED_WEB_APP_PROXY_PROFILES_MAX,
  createEmbeddedWebAppId,
  createEmbeddedWebAppProxyId,
  effectiveEmbeddedWebAppProxy,
  embeddedWebAppPartition,
  embeddedWebAppProxyLabel,
  findEmbeddedWebAppProxyProfile,
  hasEmbeddedWebAppUrl,
  normalizeEmbeddedWebAppProxyUrl,
  normalizeEmbeddedWebAppUrl,
  type EmbeddedWebApp,
  type EmbeddedWebAppProxy,
  type EmbeddedWebAppProxyProfile,
} from '@/lib/embeddedWebApps';
import { useUIStore } from '@/stores/useUIStore';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';
import {
  isEmbeddedWebAppAutoAuthSyncEnabled,
  notifyEmbeddedWebAppAuthSynced,
  setEmbeddedWebAppAutoAuthSyncEnabled,
  type EmbeddedWebAppAuthSyncResult,
} from '@/lib/embeddedWebAppAuthSync';
import { WebAppIcon } from './WebAppIcon';

const PRESETS: readonly EmbeddedWebApp[] = DEFAULT_EMBEDDED_WEB_APPS;

const inputClassName = 'h-8 rounded-md border border-border/60 bg-[var(--surface-elevated)] px-2.5 typography-ui-label text-foreground outline-none oc-control-focus';
const proxySelectionFor = (proxy: EmbeddedWebAppProxy, profiles: readonly EmbeddedWebAppProxyProfile[]): string => {
  if (proxy.mode !== 'custom') return proxy.mode;
  const profile = findEmbeddedWebAppProxyProfile(profiles, proxy.url ?? '');
  return profile ? `profile:${profile.id}` : 'custom';
};

const appUsesProxyUrl = (app: EmbeddedWebApp, targetUrl: string): boolean => {
  const proxy = effectiveEmbeddedWebAppProxy(app);
  return proxy.mode === 'custom' && normalizeEmbeddedWebAppProxyUrl(proxy.url ?? '') === targetUrl;
};

const syncErrorMessage = (result: EmbeddedWebAppAuthSyncResult): string => {
  if (result.reason === 'keychain-unavailable') return result.message ?? '需要授权访问钥匙串中的 ego lite 密钥';
  if (result.reason === 'unsupported-platform') return '当前系统暂不支持从 ego lite 同步登录态';
  return result.message ?? '同步失败，请重试';
};

export const WebAppManagerDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange }) => {
  const apps = useUIStore((state) => state.embeddedWebApps);
  const profiles = useUIStore((state) => state.embeddedWebAppProxyProfiles);
  const setApps = useUIStore((state) => state.setEmbeddedWebApps);
  const setProfiles = useUIStore((state) => state.setEmbeddedWebAppProxyProfiles);

  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [label, setLabel] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [proxySelection, setProxySelection] = React.useState('system');
  const [proxyUrl, setProxyUrl] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const [proxyEditingId, setProxyEditingId] = React.useState<string | null>(null);
  const [proxyFormOpen, setProxyFormOpen] = React.useState(false);
  const [proxyLabel, setProxyLabel] = React.useState('');
  const [proxyFormUrl, setProxyFormUrl] = React.useState('');
  const [proxyError, setProxyError] = React.useState<string | null>(null);
  const [autoAuthSync, setAutoAuthSync] = React.useState(() => isEmbeddedWebAppAutoAuthSyncEnabled());
  const [syncingId, setSyncingId] = React.useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = React.useState<{ text: string; error: boolean } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setLabel('');
    setUrl('');
    setProxySelection('system');
    setProxyUrl('');
    setError(null);
  };

  const resetProxyForm = () => {
    setProxyFormOpen(false);
    setProxyEditingId(null);
    setProxyLabel('');
    setProxyFormUrl('');
    setProxyError(null);
  };

  const addPreset = (preset: EmbeddedWebApp) => {
    const current = useUIStore.getState().embeddedWebApps;
    if (current.length >= EMBEDDED_WEB_APPS_MAX) {
      setError(`最多添加 ${EMBEDDED_WEB_APPS_MAX} 个入口`);
      return;
    }
    if (hasEmbeddedWebAppUrl(current, preset.url)) {
      setError('该网址已添加');
      return;
    }
    const id = !current.some((app) => app.id === preset.id) ? preset.id : createEmbeddedWebAppId();
    setApps([...current, { ...preset, id, proxy: effectiveEmbeddedWebAppProxy(preset) }]);
    setError(null);
  };

  const readProxyFromForm = (): EmbeddedWebAppProxy | null => {
    if (proxySelection === 'system' || proxySelection === 'direct') return { mode: proxySelection };
    if (proxySelection.startsWith('profile:')) {
      const profileId = proxySelection.slice('profile:'.length);
      const profile = profiles.find((entry) => entry.id === profileId);
      if (!profile) {
        setError('请选择有效的代理');
        return null;
      }
      return { mode: 'custom', url: profile.url };
    }
    const normalized = normalizeEmbeddedWebAppProxyUrl(proxyUrl);
    if (!normalized) {
      setError('请输入有效的 HTTP / HTTPS / SOCKS5 代理地址');
      return null;
    }
    return { mode: 'custom', url: normalized };
  };

  const submitForm = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedLabel = label.trim().slice(0, EMBEDDED_WEB_APP_LABEL_MAX);
    const normalizedUrl = normalizeEmbeddedWebAppUrl(url);
    if (!trimmedLabel) {
      setError('请输入入口名称');
      return;
    }
    if (!normalizedUrl) {
      setError('请输入有效的 http(s) 网址');
      return;
    }
    const current = useUIStore.getState().embeddedWebApps;
    if (current.some((app) => app.id !== editingId && normalizeEmbeddedWebAppUrl(app.url) === normalizedUrl)) {
      setError('该网址已添加');
      return;
    }
    const proxy = readProxyFromForm();
    if (!proxy) return;

    if (editingId) {
      setApps(current.map((app) => (app.id === editingId ? { ...app, label: trimmedLabel, url: normalizedUrl, proxy } : app)));
      resetForm();
      return;
    }
    if (current.length >= EMBEDDED_WEB_APPS_MAX) {
      setError(`最多添加 ${EMBEDDED_WEB_APPS_MAX} 个入口`);
      return;
    }
    setApps([...current, { id: createEmbeddedWebAppId(), label: trimmedLabel, url: normalizedUrl, proxy }]);
    resetForm();
  };

  const startEditing = (app: EmbeddedWebApp) => {
    const proxy = effectiveEmbeddedWebAppProxy(app);
    setEditingId(app.id);
    setLabel(app.label);
    setUrl(app.url);
    setProxySelection(proxySelectionFor(proxy, profiles));
    setProxyUrl(proxy.mode === 'custom' ? proxy.url ?? '' : '');
    setError(null);
  };

  const removeApp = (id: string) => {
    if (editingId === id) resetForm();
    setApps(useUIStore.getState().embeddedWebApps.filter((app) => app.id !== id));
  };

  const syncAppAuth = async (app: EmbeddedWebApp) => {
    if (!isDesktopShell()) {
      setSyncFeedback({ text: syncErrorMessage({ ok: false, matched: 0, imported: 0, skipped: 0, failed: 0, reason: 'unsupported-platform' }), error: true });
      return;
    }
    setSyncingId(app.id);
    setSyncFeedback(null);
    try {
      const result = await invokeDesktop<EmbeddedWebAppAuthSyncResult>('desktop_sync_web_app_cookies', {
        url: app.url,
        partition: embeddedWebAppPartition(app),
        mode: 'force',
      });
      if (!result?.ok) {
        setSyncFeedback({ text: syncErrorMessage(result ?? { ok: false, matched: 0, imported: 0, skipped: 0, failed: 0 }), error: true });
        return;
      }
      if (result.matched === 0) {
        setSyncFeedback({ text: `ego lite 中没有找到 ${app.label} 的登录态`, error: true });
        return;
      }
      if (result.imported === 0 && result.failed > 0) {
        setSyncFeedback({ text: `同步失败（${result.failed} 个 Cookie 无法写入）`, error: true });
        return;
      }
      setSyncFeedback({ text: `已从 ego lite 同步 ${result.imported} 个 Cookie${result.failed > 0 ? `，${result.failed} 个失败` : ''}`, error: false });
      if (result.imported > 0) notifyEmbeddedWebAppAuthSynced(app.id);
    } catch {
      setSyncFeedback({ text: '同步失败，请重试', error: true });
    } finally {
      setSyncingId(null);
    }
  };

  const startAddingProxy = () => {
    setProxyEditingId(null);
    setProxyFormOpen(true);
    setProxyLabel('');
    setProxyFormUrl('');
    setProxyError(null);
  };

  const startEditingProxy = (profile: EmbeddedWebAppProxyProfile) => {
    setProxyEditingId(profile.id);
    setProxyFormOpen(true);
    setProxyLabel(profile.label);
    setProxyFormUrl(profile.url);
    setProxyError(null);
  };

  const submitProxyForm = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedLabel = proxyLabel.trim().slice(0, EMBEDDED_WEB_APP_PROXY_LABEL_MAX);
    const normalizedUrl = normalizeEmbeddedWebAppProxyUrl(proxyFormUrl);
    if (!trimmedLabel) {
      setProxyError('请输入代理名称');
      return;
    }
    if (!normalizedUrl) {
      setProxyError('请输入有效的 HTTP / HTTPS / SOCKS5 代理地址');
      return;
    }
    const currentProfiles = useUIStore.getState().embeddedWebAppProxyProfiles;
    if (currentProfiles.some((profile) => profile.id !== proxyEditingId && normalizeEmbeddedWebAppProxyUrl(profile.url) === normalizedUrl)) {
      setProxyError('该代理地址已在列表中');
      return;
    }
    if (proxyEditingId) {
      const existing = currentProfiles.find((profile) => profile.id === proxyEditingId);
      if (!existing) {
        resetProxyForm();
        return;
      }
      const oldUrl = normalizeEmbeddedWebAppProxyUrl(existing.url) ?? existing.url;
      const currentApps = useUIStore.getState().embeddedWebApps;
      if (oldUrl !== normalizedUrl && currentApps.some((app) => appUsesProxyUrl(app, oldUrl))) {
        setApps(currentApps.map((app) => (
          appUsesProxyUrl(app, oldUrl) ? { ...app, proxy: { mode: 'custom', url: normalizedUrl } } : app
        )));
      }
      setProfiles(currentProfiles.map((profile) => (profile.id === proxyEditingId ? { ...profile, label: trimmedLabel, url: normalizedUrl } : profile)));
      if (proxySelection === 'custom' && normalizeEmbeddedWebAppProxyUrl(proxyUrl) === oldUrl) setProxyUrl(normalizedUrl);
      resetProxyForm();
      return;
    }
    if (currentProfiles.length >= EMBEDDED_WEB_APP_PROXY_PROFILES_MAX) {
      setProxyError(`最多保存 ${EMBEDDED_WEB_APP_PROXY_PROFILES_MAX} 个代理`);
      return;
    }
    setProfiles([...currentProfiles, { id: createEmbeddedWebAppProxyId(), label: trimmedLabel, url: normalizedUrl }]);
    resetProxyForm();
  };

  const removeProxyProfile = (profile: EmbeddedWebAppProxyProfile) => {
    const targetUrl = normalizeEmbeddedWebAppProxyUrl(profile.url) ?? profile.url;
    const usedBy = useUIStore.getState().embeddedWebApps.filter((app) => appUsesProxyUrl(app, targetUrl));
    if (usedBy.length > 0) {
      setProxyError(`该代理正被 ${usedBy.length} 个入口使用，请先修改这些入口的代理`);
      return;
    }
    setProfiles(useUIStore.getState().embeddedWebAppProxyProfiles.filter((entry) => entry.id !== profile.id));
    if (proxyEditingId === profile.id) resetProxyForm();
    if (proxySelection === `profile:${profile.id}`) setProxySelection('system');
  };

  const selectedProfile = proxySelection.startsWith('profile:')
    ? profiles.find((profile) => profile.id === proxySelection.slice('profile:'.length)) ?? null
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>管理网页入口</DialogTitle>
          <DialogDescription>添加入口后可点击左侧栏图标打开内嵌网页；每个入口保留自己的登录状态，可随时编辑名称、网址和代理。</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => {
            const added = hasEmbeddedWebAppUrl(apps, preset.url);
            return (
              <Button
                key={preset.id}
                type="button"
                variant="outline"
                size="xs"
                disabled={added}
                onClick={() => addPreset(preset)}
              >
                <WebAppIcon app={preset} className="size-3.5" />
                {preset.label}
                {added ? '（已添加）' : ''}
              </Button>
            );
          })}
        </div>

        <label className="flex items-center gap-2 typography-ui-label text-muted-foreground">
          <Checkbox
            checked={autoAuthSync}
            onChange={(checked) => {
              setAutoAuthSync(checked);
              setEmbeddedWebAppAutoAuthSyncEnabled(checked);
            }}
            ariaLabel="自动从 ego lite 同步登录态"
          />
          <span>自动从 ego lite 补充登录态（新入口首次打开时）</span>
        </label>

        <form onSubmit={submitForm} className="flex flex-col gap-2">
          <div className="typography-ui-label font-medium text-foreground">{editingId ? '编辑入口' : '添加入口'}</div>
          <div className="flex flex-col gap-1">
            <label htmlFor="web-app-label" className="typography-ui-label text-foreground">名称</label>
            <Input
              id="web-app-label"
              value={label}
              maxLength={EMBEDDED_WEB_APP_LABEL_MAX}
              placeholder="例如 Kimi"
              onChange={(event) => { setLabel(event.target.value); setError(null); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="web-app-url" className="typography-ui-label text-foreground">网址</label>
            <Input
              id="web-app-url"
              value={url}
              inputMode="url"
              placeholder="https://example.com"
              onChange={(event) => { setUrl(event.target.value); setError(null); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="web-app-proxy-select" className="typography-ui-label text-foreground">网络代理</label>
            <select
              id="web-app-proxy-select"
              value={proxySelection}
              onChange={(event) => { setProxySelection(event.target.value); setError(null); }}
              className={inputClassName}
            >
              <option value="system">跟随系统</option>
              <option value="direct">直连</option>
              {profiles.length > 0 ? (
                <optgroup label="已保存的代理">
                  {profiles.map((profile) => (
                    <option key={profile.id} value={`profile:${profile.id}`}>{profile.label}</option>
                  ))}
                </optgroup>
              ) : null}
              <option value="custom">手动输入代理地址…</option>
            </select>
            {selectedProfile ? (
              <span className="truncate typography-micro text-muted-foreground">{selectedProfile.url}</span>
            ) : null}
          </div>
          {proxySelection === 'custom' ? (
            <div className="flex flex-col gap-1">
              <label htmlFor="web-app-proxy-url" className="typography-ui-label text-foreground">代理地址</label>
              <Input
                id="web-app-proxy-url"
                value={proxyUrl}
                inputMode="url"
                placeholder="http://127.0.0.1:7897"
                onChange={(event) => { setProxyUrl(event.target.value); setError(null); }}
              />
              <span className="typography-micro text-muted-foreground">支持 HTTP、HTTPS、SOCKS5；要反复使用可先在下方“代理列表”中保存</span>
            </div>
          ) : null}
          {error ? <p role="alert" className="typography-ui-label text-[var(--status-error)]">{error}</p> : null}
          <div className="flex justify-end gap-1.5">
            {editingId ? <Button type="button" variant="ghost" size="sm" onClick={resetForm}>取消</Button> : null}
            <Button type="submit" variant="secondary" size="sm">
              <Icon name={editingId ? 'check' : 'add'} className="size-4" />
              {editingId ? '保存修改' : '添加'}
            </Button>
          </div>
        </form>

        <div className="flex flex-col gap-1">
          <div className="typography-ui-label text-muted-foreground">已添加</div>
          {apps.length === 0 ? (
            <div className="rounded-md border border-border/60 px-3 py-4 text-center typography-ui-label text-muted-foreground">还没有入口</div>
          ) : (
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pe-1">
              {apps.map((app) => {
                const proxy = effectiveEmbeddedWebAppProxy(app);
                return (
                  <div key={app.id} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5">
                    <WebAppIcon app={app} className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate typography-ui-label text-foreground">{app.label}</div>
                      <div className="truncate typography-micro text-muted-foreground">{app.url}</div>
                      <div className="truncate typography-micro text-muted-foreground">代理：{embeddedWebAppProxyLabel(proxy)}</div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-7 p-0 text-muted-foreground"
                      disabled={syncingId === app.id || !isDesktopShell()}
                      onClick={() => void syncAppAuth(app)}
                      aria-label={`从 ego lite 同步 ${app.label} 的登录态`}
                    >
                      <Icon name={syncingId === app.id ? 'loader-4' : 'refresh'} className={syncingId === app.id ? 'size-4 motion-safe:animate-spin' : 'size-4'} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-7 p-0 text-muted-foreground"
                      onClick={() => startEditing(app)}
                      aria-label={`编辑 ${app.label}`}
                    >
                      <Icon name="edit" className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-[var(--status-error)]"
                      onClick={() => removeApp(app.id)}
                      aria-label={`删除 ${app.label}`}
                    >
                      <Icon name="delete-bin-2" className="size-4" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
          {syncFeedback ? (
            <p role={syncFeedback.error ? 'alert' : 'status'} className={syncFeedback.error ? 'typography-ui-label text-[var(--status-error)]' : 'typography-ui-label text-muted-foreground'}>
              {syncFeedback.text}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <div className="typography-ui-label text-muted-foreground">代理列表</div>
            <Button type="button" variant="ghost" size="xs" className="h-7 px-2" onClick={startAddingProxy}>
              <Icon name="add" className="size-3.5" />
              添加代理
            </Button>
          </div>
          {profiles.length === 0 ? (
            <div className="rounded-md border border-border/60 px-3 py-3 text-center typography-ui-label text-muted-foreground">还没有保存的代理</div>
          ) : (
            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto pe-1">
              {profiles.map((profile) => (
                <div key={profile.id} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate typography-ui-label text-foreground">{profile.label}</div>
                    <div className="truncate typography-micro text-muted-foreground">{profile.url}</div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 w-7 p-0 text-muted-foreground"
                    onClick={() => startEditingProxy(profile)}
                    aria-label={`编辑代理 ${profile.label}`}
                  >
                    <Icon name="edit" className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-[var(--status-error)]"
                    onClick={() => removeProxyProfile(profile)}
                    aria-label={`删除代理 ${profile.label}`}
                  >
                    <Icon name="delete-bin-2" className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          {proxyError ? <p role="alert" className="typography-ui-label text-[var(--status-error)]">{proxyError}</p> : null}
          {proxyFormOpen ? (
            <form onSubmit={submitProxyForm} className="flex flex-col gap-2 rounded-md border border-border/60 p-2">
              <div className="typography-ui-label font-medium text-foreground">{proxyEditingId ? '编辑代理' : '添加代理'}</div>
              <Input
                value={proxyLabel}
                maxLength={EMBEDDED_WEB_APP_PROXY_LABEL_MAX}
                placeholder="名称，例如 Clash"
                aria-label="代理名称"
                onChange={(event) => { setProxyLabel(event.target.value); setProxyError(null); }}
              />
              <Input
                value={proxyFormUrl}
                inputMode="url"
                placeholder="http://127.0.0.1:7897"
                aria-label="代理地址"
                onChange={(event) => { setProxyFormUrl(event.target.value); setProxyError(null); }}
              />
              <div className="flex justify-end gap-1.5">
                <Button type="button" variant="ghost" size="sm" onClick={resetProxyForm}>取消</Button>
                <Button type="submit" variant="secondary" size="sm">
                  <Icon name="check" className="size-4" />
                  {proxyEditingId ? '保存代理' : '保存'}
                </Button>
              </div>
            </form>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>完成</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
