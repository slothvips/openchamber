import React from 'react';
import { isChatGptWebApp, isDeepSeekWebApp, type EmbeddedWebApp } from '@/lib/embeddedWebApps';
import { cn } from '@/lib/utils';
import { ChatGptBrandIcon, DeepSeekBrandIcon } from './AiChatIcons';

export const WebAppIcon: React.FC<{ app: Pick<EmbeddedWebApp, 'label' | 'url'>; className?: string }> = ({ app, className }) => {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);

  if (isChatGptWebApp(app)) return <ChatGptBrandIcon className={className} />;
  if (isDeepSeekWebApp(app)) return <DeepSeekBrandIcon className={className} />;

  const origin = (() => {
    try {
      return new URL(app.url).origin;
    } catch {
      return '';
    }
  })();

  if (origin && failedUrl !== app.url) {
    return (
      <img
        src={`${origin}/favicon.ico`}
        alt=""
        aria-hidden="true"
        className={cn('shrink-0 rounded-sm object-contain', className)}
        onError={() => setFailedUrl(app.url)}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center rounded bg-muted typography-micro font-medium uppercase text-muted-foreground', className)}
    >
      {(app.label.trim().slice(0, 1) || '?').toUpperCase()}
    </span>
  );
};
