import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useUIStore } from '@/stores/useUIStore';

const CHATGPT_URL = 'https://chatgpt.com/';
const CHATGPT_PARTITION = 'persist:openchamber-chatgpt';

export const ChatGptEmbed: React.FC = () => {
  const open = useUIStore((state) => state.isChatGptPageOpen);
  const armedRef = React.useRef(false);
  const webviewRef = React.useRef<WebviewElement | null>(null);

  if (open) armedRef.current = true;
  if (!armedRef.current) return null;

  return (
    <div
      className={open ? 'absolute inset-0 z-10 flex flex-col bg-background' : 'hidden'}
      data-chatgpt-embed="true"
      aria-hidden={!open}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <Icon name="chat-1" className="size-4 text-muted-foreground" />
        <span className="typography-ui-label text-foreground">ChatGPT</span>
        <div className="ms-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={() => webviewRef.current?.reload()}
            aria-label="Reload ChatGPT"
          >
            <Icon name="refresh" className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-muted-foreground"
            onClick={() => useUIStore.getState().setChatGptPageOpen(false)}
            aria-label="Close ChatGPT"
          >
            <Icon name="close" className="size-3.5" />
          </Button>
        </div>
      </div>
      <webview
        ref={webviewRef}
        src={CHATGPT_URL}
        partition={CHATGPT_PARTITION}
        // @ts-expect-error @types/react's WebViewHTMLAttributes requires boolean, which React omits from the DOM.
        allowpopups="true"
        style={{ flex: 1, width: '100%', minHeight: 0, border: 'none' }}
      />
    </div>
  );
};
