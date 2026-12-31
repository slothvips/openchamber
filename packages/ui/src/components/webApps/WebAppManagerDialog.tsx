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
import {
  DEFAULT_EMBEDDED_WEB_APPS,
  EMBEDDED_WEB_APPS_MAX,
  EMBEDDED_WEB_APP_LABEL_MAX,
  createEmbeddedWebAppId,
  hasEmbeddedWebAppUrl,
  normalizeEmbeddedWebAppUrl,
  type EmbeddedWebApp,
} from '@/lib/embeddedWebApps';
import { useUIStore } from '@/stores/useUIStore';
import { WebAppIcon } from './WebAppIcon';

const PRESETS: readonly EmbeddedWebApp[] = DEFAULT_EMBEDDED_WEB_APPS;

export const WebAppManagerDialog: React.FC<{ open: boolean; onOpenChange: (open: boolean) => void }> = ({ open, onOpenChange }) => {
  const apps = useUIStore((state) => state.embeddedWebApps);
  const setApps = useUIStore((state) => state.setEmbeddedWebApps);
  const [label, setLabel] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const addApp = (entry: Omit<EmbeddedWebApp, 'id'>, preferredId?: string) => {
    if (apps.length >= EMBEDDED_WEB_APPS_MAX) {
      setError(`最多添加 ${EMBEDDED_WEB_APPS_MAX} 个入口`);
      return false;
    }
    if (hasEmbeddedWebAppUrl(apps, entry.url)) {
      setError('该网址已添加');
      return false;
    }
    const id = preferredId && !apps.some((app) => app.id === preferredId) ? preferredId : createEmbeddedWebAppId();
    setApps([...apps, { ...entry, id }]);
    setError(null);
    return true;
  };

  const addCustomApp = (event: React.FormEvent) => {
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
    if (addApp({ label: trimmedLabel, url: normalizedUrl })) {
      setLabel('');
      setUrl('');
    }
  };

  const removeApp = (id: string) => {
    setApps(apps.filter((app) => app.id !== id));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>管理网页入口</DialogTitle>
          <DialogDescription>添加上方入口后可点击左侧栏图标打开内嵌网页，每个网址保留自己的登录状态。</DialogDescription>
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
                onClick={() => addApp({ label: preset.label, url: preset.url }, preset.id)}
              >
                <WebAppIcon app={preset} className="size-3.5" />
                {preset.label}
                {added ? '（已添加）' : ''}
              </Button>
            );
          })}
        </div>

        <form onSubmit={addCustomApp} className="flex flex-col gap-2">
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
          {error ? <p role="alert" className="typography-ui-label text-[var(--status-error)]">{error}</p> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" size="sm">
              <Icon name="add" className="size-4" />
              添加
            </Button>
          </div>
        </form>

        <div className="flex flex-col gap-1">
          <div className="typography-ui-label text-muted-foreground">已添加</div>
          {apps.length === 0 ? (
            <div className="rounded-md border border-border/60 px-3 py-4 text-center typography-ui-label text-muted-foreground">还没有入口</div>
          ) : (
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pe-1">
              {apps.map((app) => (
                <div key={app.id} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1.5">
                  <WebAppIcon app={app} className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate typography-ui-label text-foreground">{app.label}</div>
                    <div className="truncate typography-micro text-muted-foreground">{app.url}</div>
                  </div>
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
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>完成</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
