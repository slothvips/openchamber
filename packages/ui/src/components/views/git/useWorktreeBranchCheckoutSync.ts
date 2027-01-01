import React from 'react';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { useGitStore } from '@/stores/useGitStore';
import { syncSessionWorktreeBranchAfterCheckout } from '@/lib/worktrees/worktreeBranchSync';

export function useWorktreeBranchCheckoutSync(
  sessionId: string | null,
  directory: string | null | undefined,
  nestedSelectionRoot: string | null | undefined,
) {
  const worktreeAttachment = useSessionWorktreeStore((state) => (
    sessionId ? state.getAttachment(sessionId) : undefined
  ));
  const nestedRepoSelected = useGitStore((state) => (
    nestedSelectionRoot ? state.nestedRepoSelection.has(nestedSelectionRoot) : false
  ));
  const syncCheckedOutBranch = React.useCallback((branch: string | null | undefined) => {
    if (!branch) return;
    syncSessionWorktreeBranchAfterCheckout({
      sessionId,
      directory,
      branch,
      worktreeRoot: worktreeAttachment?.worktreeRoot ?? null,
      nestedRepoSelected,
    });
  }, [directory, nestedRepoSelected, sessionId, worktreeAttachment?.worktreeRoot]);
  return [worktreeAttachment, syncCheckedOutBranch] as const;
}
