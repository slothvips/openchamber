import React from 'react';

type EmbeddedWebViewHistory = {
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly currentUrl: string;
};

const EMPTY_HISTORY: EmbeddedWebViewHistory = { canGoBack: false, canGoForward: false, currentUrl: '' };

export const useEmbeddedWebViewHistory = (webview: WebviewElement | null): EmbeddedWebViewHistory => {
  const [history, setHistory] = React.useState<EmbeddedWebViewHistory>(EMPTY_HISTORY);

  React.useEffect(() => {
    if (!webview) {
      setHistory(EMPTY_HISTORY);
      return;
    }
    const sync = () => {
      try {
        const next: EmbeddedWebViewHistory = {
          canGoBack: webview.canGoBack(),
          canGoForward: webview.canGoForward(),
          currentUrl: webview.getURL(),
        };
        setHistory((previous) => (
          previous.canGoBack === next.canGoBack
          && previous.canGoForward === next.canGoForward
          && previous.currentUrl === next.currentUrl
            ? previous
            : next
        ));
      } catch {
        return;
      }
    };
    const events = ['did-navigate', 'did-navigate-in-page', 'did-stop-loading', 'did-fail-load', 'dom-ready'];
    for (const name of events) webview.addEventListener(name, sync);
    sync();
    return () => {
      for (const name of events) webview.removeEventListener(name, sync);
    };
  }, [webview]);

  return history;
};
