import React from 'react';
import { toast } from '@/components/ui';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { useGitStore } from '@/stores/useGitStore';
import { syncSessionWorktreeBranchAfterCheckout } from '@/lib/worktrees/worktreeBranchSync';
import { checkoutAndReport } from '@/components/views/git/switchBranch';
import { captureGitActionRuntime } from '@/components/views/git/gitActionRuntime';

type UseMobileChangesBranchSwitchInput = {
  currentDirectory: string | null;
  rootDirectory: string;
  currentSessionId: string | null;
  currentBranch: string | null;
  hasWorkingChanges: boolean;
  refreshStatusAndBranches: (showErrors?: boolean, isCurrentVisit?: () => boolean) => Promise<void>;
  setPendingDirtySwitchBranch: React.Dispatch<React.SetStateAction<string | null>>;
};

export function useMobileChangesBranchSwitch({
  currentDirectory,
  rootDirectory,
  currentSessionId,
  currentBranch,
  hasWorkingChanges,
  refreshStatusAndBranches,
  setPendingDirtySwitchBranch,
}: UseMobileChangesBranchSwitchInput) {
  const { git } = useRuntimeAPIs();
  const { t } = useI18n();
  const worktreeAttachment = useSessionWorktreeStore((state) => (
    currentSessionId ? state.getAttachment(currentSessionId) : undefined
  ));
  const nestedRepoSelected = useGitStore((state) => (
    rootDirectory ? state.nestedRepoSelection.has(rootDirectory) : false
  ));
  const syncCheckedOutWorktreeBranch = React.useCallback((branch: string | null | undefined) => {
    if (!branch) return;
    syncSessionWorktreeBranchAfterCheckout({
      sessionId: currentSessionId,
      directory: currentDirectory,
      branch,
      worktreeRoot: worktreeAttachment?.worktreeRoot ?? null,
      nestedRepoSelected,
    });
  }, [currentDirectory, currentSessionId, nestedRepoSelected, worktreeAttachment?.worktreeRoot]);

  const performCheckout = React.useCallback(async (branch: string, isCurrentVisit = captureRuntimeInstance()) => {
    if (!currentDirectory) return;
    const checkedOutBranch = await checkoutAndReport(currentDirectory, branch.replace(/^remotes\//, ''), {
      git,
      toast,
      t,
      isCurrentVisit,
      refresh: () => refreshStatusAndBranches(true, isCurrentVisit),
    });
    if (isCurrentVisit()) syncCheckedOutWorktreeBranch(checkedOutBranch);
  }, [currentDirectory, git, refreshStatusAndBranches, syncCheckedOutWorktreeBranch, t]);

  const handleCheckoutBranch = React.useCallback((branch: string) => {
    const normalized = branch.replace(/^remotes\//, '');
    if (hasWorkingChanges) {
      setPendingDirtySwitchBranch(normalized);
      return;
    }
    void performCheckout(normalized);
  }, [hasWorkingChanges, performCheckout, setPendingDirtySwitchBranch]);

  const handleCreateBranch = React.useCallback(async (branch: string) => {
    if (!currentDirectory) return;
    const { inVisit } = captureGitActionRuntime(currentDirectory, git);
    try {
      await inVisit(git.createBranch(currentDirectory, branch, currentBranch ?? 'HEAD'));
      if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
      const checkedOut = await inVisit(git.checkoutBranch(currentDirectory, branch));
      syncCheckedOutWorktreeBranch(checkedOut?.branch || branch);
      await refreshStatusAndBranches();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.toast.createBranchFailed'));
      throw error;
    }
  }, [currentBranch, currentDirectory, git, refreshStatusAndBranches, syncCheckedOutWorktreeBranch, t]);

  return { performCheckout, handleCheckoutBranch, handleCreateBranch };
}
