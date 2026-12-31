import React from 'react';
import { type EmbeddedWebApp } from '@/lib/embeddedWebApps';
import { useEmbeddedWebAppIcon } from '@/hooks/useEmbeddedWebAppIcon';
import { cn } from '@/lib/utils';

export const WebAppIcon: React.FC<{ app: Pick<EmbeddedWebApp, 'id' | 'label' | 'url' | 'proxy'>; className?: string }> = ({ app, className }) => {
  const dataUrl = useEmbeddedWebAppIcon(app);

  if (dataUrl) {
    return <img src={dataUrl} alt="" aria-hidden="true" className={cn('shrink-0 rounded-sm object-contain', className)} />;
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
