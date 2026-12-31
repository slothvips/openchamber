import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { ChatGptBrandIcon, DeepSeekBrandIcon } from './AiChatIcons';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/useUIStore';

type EmbeddedApp = { id: string; title: string; url: string; partition: string; icon: React.ComponentType<{ className?: string }> };

const CHATGPT_APP: EmbeddedApp = { id: 'chatgpt', title: 'ChatGPT', url: 'https://chatgpt.com/', partition: 'persist:openchamber-chatgpt', icon: ChatGptBrandIcon };
const DEEPSEEK_APP: EmbeddedApp = { id: 'deepseek', title: 'DeepSeek', url: 'https://chat.deepseek.com/', partition: 'persist:openchamber-deepseek', icon: DeepSeekBrandIcon };

const EmbeddedWebApp: React.FC<{ app: EmbeddedApp; open: boolean; onClose: () => void }> = ({ app, open, onClose }) => {
  const armedRef = React.useRef(false);
  const webviewRef = React.useRef<WebviewElement | null>(null);

  if (open) armedRef.current = true;
  if (!armedRef.current) return null;

  return (
    <div
      className={open ? 'absolute inset-0 z-20 flex flex-col bg-background' : 'hidden'}
      data-embedded-app={app.id}
      aria-hidden={!open}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <app.icon className="size-4 text-muted-foreground" />
        <span className="typography-ui-label text-foreground">{app.title}</span>
        <div className="ms-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={() => webviewRef.current?.reload()}
            aria-label={`Reload ${app.title}`}
          >
            <Icon name="refresh" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={onClose}
            aria-label={`Close ${app.title}`}
          >
            <Icon name="close" className="size-3.5" />
          </Button>
        </div>
      </div>
      <webview
        ref={webviewRef}
        src={app.url}
        partition={app.partition}
        // @ts-expect-error @types/react's WebViewHTMLAttributes requires boolean, which React omits from the DOM.
        allowpopups="true"
        style={{ flex: 1, width: '100%', minHeight: 0, border: 'none' }}
      />
    </div>
  );
};

export const EmbeddedWebApps: React.FC = () => {
  const chatGptOpen = useUIStore((state) => state.isChatGptPageOpen);
  const deepSeekOpen = useUIStore((state) => state.isDeepSeekPageOpen);

  return (
    <>
      <EmbeddedWebApp app={CHATGPT_APP} open={chatGptOpen} onClose={() => useUIStore.getState().setChatGptPageOpen(false)} />
      <EmbeddedWebApp app={DEEPSEEK_APP} open={deepSeekOpen} onClose={() => useUIStore.getState().setDeepSeekPageOpen(false)} />
    </>
  );
};
