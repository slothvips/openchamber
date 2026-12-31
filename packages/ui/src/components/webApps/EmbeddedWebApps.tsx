import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { embeddedWebAppPartition, type EmbeddedWebApp } from '@/lib/embeddedWebApps';
import { useUIStore } from '@/stores/useUIStore';
import { WebAppIcon } from './WebAppIcon';
import { useReloadOnWebAppProxyChange, useSyncEmbeddedWebAppProxies } from '@/hooks/useEmbeddedWebAppProxy';

const EmbeddedWebAppView: React.FC<{ app: EmbeddedWebApp; open: boolean; onClose: () => void }> = ({ app, open, onClose }) => {
  const armedRef = React.useRef(false);
  const webviewRef = React.useRef<WebviewElement | null>(null);
  useReloadOnWebAppProxyChange(app, () => webviewRef.current?.reload());

  if (open) armedRef.current = true;
  if (!armedRef.current) return null;

  return (
    <div
      className={open ? 'absolute inset-0 z-20 flex flex-col bg-background' : 'hidden'}
      data-embedded-app={app.id}
      aria-hidden={!open}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <WebAppIcon app={app} className="size-4 text-muted-foreground" />
        <span className="typography-ui-label text-foreground">{app.label}</span>
        <div className="ms-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={() => webviewRef.current?.reload()}
            aria-label={`Reload ${app.label}`}
          >
            <Icon name="refresh" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={onClose}
            aria-label={`Close ${app.label}`}
          >
            <Icon name="close" className="size-3.5" />
          </Button>
        </div>
      </div>
      <webview
        ref={webviewRef}
        src={app.url}
        partition={embeddedWebAppPartition(app)}
        // @ts-expect-error @types/react's WebViewHTMLAttributes requires boolean, which React omits from the DOM.
        allowpopups="true"
        style={{ flex: 1, width: '100%', minHeight: 0, border: 'none' }}
      />
    </div>
  );
};

export const EmbeddedWebApps: React.FC = () => {
  const apps = useUIStore((state) => state.embeddedWebApps);
  const activeId = useUIStore((state) => state.activeEmbeddedWebAppId);

  useSyncEmbeddedWebAppProxies(apps);

  return (
    <>
      {apps.map((app) => (
        <EmbeddedWebAppView
          key={`${app.id}:${app.url}`}
          app={app}
          open={activeId === app.id}
          onClose={() => useUIStore.getState().setActiveEmbeddedWebApp(null)}
        />
      ))}
    </>
  );
};
