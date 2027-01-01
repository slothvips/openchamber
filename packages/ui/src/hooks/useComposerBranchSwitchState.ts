import React from 'react';

export function useComposerBranchSwitchState(sessionKey: string) {
  const [switching, setSwitching] = React.useState(false);
  const switchTokenRef = React.useRef(0);
  const previousSessionKeyRef = React.useRef(sessionKey);

  React.useEffect(() => {
    if (previousSessionKeyRef.current === sessionKey) return;
    previousSessionKeyRef.current = sessionKey;
    switchTokenRef.current += 1;
    setSwitching(false);
  }, [sessionKey]);

  return { switching, setSwitching, switchTokenRef };
}
