import React from 'react';

import { toast } from '@/components/ui';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useEnsureNestedGitStatus, useNestedGitDirectory } from '@/hooks/useNestedGitDirectory';
import { useI18n } from '@/lib/i18n';
import { traitsOf } from '@/lib/locations/traits';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { syncSessionWorktreeBranchAfterCheckout } from '@/lib/worktrees/worktreeBranchSync';
import { useGitStore, useGitStatus, useGitBranches, useIsGitRepo } from '@/stores/useGitStore';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { useComposerBranchSwitchState } from '@/hooks/useComposerBranchSwitchState';
import { getMutationBlockingReasons } from '@/sync/session-worktree-contract';
import { formatGitMutationBlockingReason } from '@/components/views/git/gitRequestErrorMessage';
import { BranchSelector } from '@/components/views/git/BranchSelector';
import { checkoutAndReport } from '@/components/views/git/switchBranch';
import { captureGitActionRuntime } from '@/components/views/git/gitActionRuntime';
import { useChatSurfaceMode } from '@/components/chat/useChatSurfaceMode';
import { cn } from '@/lib/utils';
import {
  normalizeComposerBranchName,
  requestComposerBranchCheckout,
  shouldShowComposerBranchControl,
} from './composerBranch';

interface ComposerBranchControlProps {
  sessionId: string | null;
  directory?: string;
  draftOpen: boolean;
  draftBranchSwitchAllowed: boolean;
  isBtw: boolean;
  isVSCode: boolean;
  sessionBusy: boolean;
  waitingForForm?: boolean;
  footerIconButtonClass: string;
  iconSizeClass: string;
}

const ComposerBranchControlBody: React.FC<ComposerBranchControlProps> = React.memo(({
  sessionId,
  directory,
  draftOpen,
  draftBranchSwitchAllowed,
  isBtw,
  isVSCode,
  sessionBusy,
  waitingForForm = false,
  footerIconButtonClass,
  iconSizeClass,
}) => {
  const { t } = useI18n();
  const { git } = useRuntimeAPIs();
  const chatSurfaceMode = useChatSurfaceMode();
  const isolated = traitsOf(directory).isolated;

  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const { gitDirectory } = useNestedGitDirectory(directory ?? null);
  const isGitRepo = useIsGitRepo(gitDirectory ?? null);
  const status = useGitStatus(gitDirectory ?? null);
  const branches = useGitBranches(gitDirectory ?? null);
  const worktreeAttachment = useSessionWorktreeStore((state) => (
    sessionId ? state.getAttachment(sessionId) : undefined
  ));

  const fetchStatus = useGitStore((state) => state.fetchStatus);
  const fetchBranches = useGitStore((state) => state.fetchBranches);
  const fetchLog = useGitStore((state) => state.fetchLog);
  const nestedRepoSelected = useGitStore((state) => (
    directory ? state.nestedRepoSelection.has(directory) : false
  ));

  useEnsureNestedGitStatus(directory, gitDirectory, git);

  const sessionKey = `${runtimeKey}|${sessionId ?? ''}|${directory ?? ''}|${gitDirectory ?? ''}`;
  const {
    switching: isSwitching,
    setSwitching: setIsSwitching,
    switchTokenRef,
  } = useComposerBranchSwitchState(sessionKey);

  const blockingReasons = React.useMemo(
    () => getMutationBlockingReasons(worktreeAttachment),
    [worktreeAttachment],
  );
  const worktreePending = worktreeAttachment?.worktreeStatus === 'pending';
  const blockedReason = worktreePending
    ? t('gitView.empty.worktreeSetupInProgress')
    : blockingReasons.length > 0
      ? formatGitMutationBlockingReason(blockingReasons[0])
      : null;
  const blocked = Boolean(blockedReason);
  const busyReason = sessionBusy
    ? t('chat.chatInput.branchSwitch.running')
    : waitingForForm
      ? t('chat.chatInput.branchSwitch.waitingForForm')
      : null;

  const busyRef = React.useRef(Boolean(busyReason));
  busyRef.current = Boolean(busyReason);
  const busyReasonRef = React.useRef<string | null>(busyReason);
  busyReasonRef.current = busyReason;
  const switchingRef = React.useRef(isSwitching);
  switchingRef.current = isSwitching;
  const blockedRef = React.useRef(blocked);
  blockedRef.current = blocked;
  const blockedReasonRef = React.useRef(blockedReason);
  blockedReasonRef.current = blockedReason;
  const sessionKeyRef = React.useRef(sessionKey);
  sessionKeyRef.current = sessionKey;
  const sessionIdRef = React.useRef(sessionId);
  sessionIdRef.current = sessionId;
  const worktreeRootRef = React.useRef(worktreeAttachment?.worktreeRoot ?? null);
  worktreeRootRef.current = worktreeAttachment?.worktreeRoot ?? null;
  const nestedRepoSelectedRef = React.useRef(nestedRepoSelected);
  nestedRepoSelectedRef.current = nestedRepoSelected;
  const requestInFlightRef = React.useRef<string | null>(null);

  const visible = shouldShowComposerBranchControl({
    sessionId,
    directory: directory ?? null,
    draftOpen,
    draftBranchSwitchAllowed,
    isBtw,
    isVSCode,
    surfaceMode: chatSurfaceMode,
    isolated,
    isGitRepo,
    hasStatus: status !== null,
    worktreeBlocked: blocked,
    checkoutAvailable: Boolean(git.checkoutBranch),
  });

  const localBranches = React.useMemo(() => (
    (branches?.all ?? []).filter((branch) => !branch.startsWith('remotes/')).sort()
  ), [branches]);
  const remoteBranches = React.useMemo(() => (
    (branches?.all ?? [])
      .filter((branch) => branch.startsWith('remotes/'))
      .map((branch) => branch.replace(/^remotes\//, ''))
      .sort()
  ), [branches]);

  const refreshGitState = React.useCallback(async (checkedOut: boolean) => {
    if (!gitDirectory) return;
    if (!checkedOut) {
      await Promise.allSettled([
        fetchStatus(gitDirectory, git, { force: true, silent: true }),
        fetchBranches(gitDirectory, git),
      ]);
      return;
    }
    await Promise.allSettled([
      fetchStatus(gitDirectory, git, { force: true, silent: true }),
      fetchBranches(gitDirectory, git),
      fetchLog(gitDirectory, git),
    ]);
  }, [fetchBranches, fetchLog, fetchStatus, git, gitDirectory]);

  const syncCheckedOutWorktreeBranch = React.useCallback((branch: string | null | undefined) => {
    if (!branch) return;
    syncSessionWorktreeBranchAfterCheckout({
      sessionId: sessionIdRef.current,
      directory: gitDirectory,
      branch,
      worktreeRoot: worktreeRootRef.current,
      nestedRepoSelected: nestedRepoSelectedRef.current,
    });
  }, [gitDirectory]);

  const performCheckout = React.useCallback(async (
    branch: string,
    isCurrentVisit = captureRuntimeInstance(),
  ) => {
    if (!gitDirectory) return;
    const checkedOutBranch = await checkoutAndReport(gitDirectory, branch, {
      git,
      toast,
      t,
      isCurrentVisit,
      refresh: (checkedOut) => refreshGitState(checkedOut),
    });
    if (isCurrentVisit()) syncCheckedOutWorktreeBranch(checkedOutBranch);
  }, [git, gitDirectory, refreshGitState, syncCheckedOutWorktreeBranch, t]);

  const handleCheckoutBranch = React.useCallback((rawBranch: string) => {
    if (!gitDirectory) return;
    const targetBranch = normalizeComposerBranchName(rawBranch);
    if (!targetBranch) return;
    const capturedSessionKey = sessionKeyRef.current;
    if (requestInFlightRef.current === capturedSessionKey) return;
    requestInFlightRef.current = capturedSessionKey;
    const isRuntimeCurrent = captureRuntimeInstance();
    const isCurrentVisit = () => isRuntimeCurrent() && sessionKeyRef.current === capturedSessionKey;
    void (async () => {
      try {
        await requestComposerBranchCheckout({
          targetBranch,
          isCurrent: isCurrentVisit,
          isBusy: () => busyRef.current,
          isSwitching: () => switchingRef.current,
          blockedReason: () => (blockedRef.current ? blockedReasonRef.current ?? '' : null),
          readFreshStatus: async () => {
            await fetchStatus(gitDirectory, git, { force: true, silent: true, throwOnError: true });
            const freshStatus = useGitStore.getState().directories.get(gitDirectory)?.status ?? null;
            if (!freshStatus) return null;
            return { current: freshStatus.current ?? null, fileCount: freshStatus.files?.length ?? 0 };
          },
          onError: (error) => {
            if (!isCurrentVisit()) return;
            toast.error(error ? error.message : t('gitView.toast.refreshRepositoryFailed'));
          },
          onBusy: () => {
            if (isCurrentVisit()) toast.error(busyReasonRef.current ?? t('chat.chatInput.branchSwitch.running'));
          },
          onBlocked: (reason) => {
            if (isCurrentVisit()) toast.error(t('gitView.toast.cannotCheckout', { reason }));
          },
          onDirty: () => {
            if (!isCurrentVisit()) return;
            toast.error(t('chat.chatInput.branchSwitch.uncommittedChanges'));
          },
          onCheckout: async (branch, isCurrent) => {
            const token = ++switchTokenRef.current;
            switchingRef.current = true;
            setIsSwitching(true);
            try {
              await performCheckout(branch, isCurrent);
            } finally {
              if (switchTokenRef.current === token) {
                switchingRef.current = false;
                setIsSwitching(false);
              }
            }
          },
        });
      } finally {
        if (requestInFlightRef.current === capturedSessionKey) requestInFlightRef.current = null;
      }
    })();
  }, [fetchStatus, git, gitDirectory, performCheckout, setIsSwitching, switchTokenRef, t]);

  const handleCreateBranch = React.useCallback(async (branchName: string) => {
    if (!gitDirectory) return;
    if (busyRef.current) {
      const error = new Error(busyReasonRef.current ?? t('chat.chatInput.branchSwitch.running'));
      toast.error(error.message);
      throw error;
    }
    if (switchingRef.current) {
      const error = new Error(t('gitView.common.processing'));
      toast.error(error.message);
      throw error;
    }
    if (blockedRef.current) {
      const error = new Error(t('gitView.toast.cannotCreateBranch', { reason: blockedReasonRef.current ?? '' }));
      toast.error(error.message);
      throw error;
    }
    const capturedSessionKey = sessionKeyRef.current;
    const actionRuntime = captureGitActionRuntime(gitDirectory, git);
    const isCurrentVisit = () => actionRuntime.isCurrentVisit() && sessionKeyRef.current === capturedSessionKey;
    const token = ++switchTokenRef.current;
    const startRef = useGitStore.getState().directories.get(gitDirectory)?.status?.current ?? 'HEAD';
    switchingRef.current = true;
    setIsSwitching(true);
    try {
      await git.createBranch(gitDirectory, branchName, startRef);
      if (!isCurrentVisit()) {
        actionRuntime.reconcileIfReturned();
        return;
      }
      if (!git.checkoutBranch) throw new Error('Branch checkout is unavailable on this runtime');
      const checkedOut = await git.checkoutBranch(gitDirectory, branchName);
      if (!isCurrentVisit()) {
        actionRuntime.reconcileIfReturned();
        return;
      }
      toast.success(t('gitView.toast.createdBranch', { name: branchName }));
      syncCheckedOutWorktreeBranch(checkedOut?.branch || branchName);
      await refreshGitState(true);
    } catch (error) {
      const isCurrent = isCurrentVisit();
      if (!actionRuntime.isCurrentVisit()) actionRuntime.reconcileIfReturned();
      if (!isCurrent) return;
      toast.error(error instanceof Error ? error.message : t('gitView.toast.createBranchFailed'));
      throw error;
    } finally {
      if (switchTokenRef.current === token) {
        switchingRef.current = false;
        setIsSwitching(false);
      }
    }
  }, [git, gitDirectory, refreshGitState, setIsSwitching, switchTokenRef, syncCheckedOutWorktreeBranch, t]);

  const handleOpen = React.useCallback(() => {
    if (!gitDirectory) return;
    void Promise.allSettled([
      fetchBranches(gitDirectory, git),
      fetchStatus(gitDirectory, git, { silent: true }),
    ]);
  }, [fetchBranches, fetchStatus, git, gitDirectory]);

  if (!visible || !gitDirectory) return null;

  const currentBranch = status?.current?.trim() || null;
  const displayBranch = currentBranch ?? (blocked && !status ? worktreeAttachment?.branch?.trim() ?? null : null);
  const labelBranch = currentBranch || worktreeAttachment?.branch || t('gitView.branch.detachedHead');
  const selectBranchLabel = t('gitView.branch.selectBranch');
  const branchSelectionLabel = `${selectBranchLabel}: ${labelBranch}`;
  const disabledReasons = [
    busyReason,
    isSwitching ? t('gitView.common.processing') : null,
    blockedReason ? t('gitView.toast.cannotCheckout', { reason: blockedReason }) : null,
  ].filter((reason): reason is string => Boolean(reason));
  const dirtyBlockedNotice = (status?.files?.length ?? 0) > 0 ? t('chat.chatInput.branchSwitch.uncommittedChanges') : null;
  const tooltipNotice = disabledReasons.length > 0 ? disabledReasons.join('\n') : dirtyBlockedNotice;
  const ariaNotice = disabledReasons.length > 0 ? disabledReasons.join('. ') : dirtyBlockedNotice;
  const tooltipContent = tooltipNotice ? `${tooltipNotice}\n${branchSelectionLabel}` : branchSelectionLabel;
  const ariaLabel = ariaNotice ? `${ariaNotice}. ${branchSelectionLabel}` : branchSelectionLabel;
  const disabled = Boolean(busyReason) || isSwitching || blocked;

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex min-w-0 max-w-full">
            <BranchSelector
              variant="footer"
              directory={gitDirectory}
              currentBranch={displayBranch}
              localBranches={localBranches}
              remoteBranches={remoteBranches}
              branchInfo={branches?.branches}
              currentBranchAhead={status?.ahead ?? 0}
              onCheckout={handleCheckoutBranch}
              onCreate={handleCreateBranch}
              disabled={disabled}
              busy={isSwitching}
              triggerClassName={cn(
                footerIconButtonClass,
                'w-auto shrink min-w-0 max-w-[9rem] justify-start gap-1 px-1 disabled:opacity-50',
              )}
              labelClassName="hidden min-w-0 truncate typography-meta font-medium @[24rem]/composer-footer:inline"
              iconClassName={cn(iconSizeClass, 'text-current')}
              ariaLabel={ariaLabel}
              onOpen={handleOpen}
              switchBlockedNotice={dirtyBlockedNotice}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          <span className="block max-w-64 whitespace-pre-line">{tooltipContent}</span>
        </TooltipContent>
      </Tooltip>
    </>
  );
});

ComposerBranchControlBody.displayName = 'ComposerBranchControlBody';

export const ComposerBranchControl: React.FC<ComposerBranchControlProps> = React.memo((props) => {
  const chatSurfaceMode = useChatSurfaceMode();
  const { git } = useRuntimeAPIs();
  const { sessionId, directory, draftOpen, draftBranchSwitchAllowed, isBtw, isVSCode } = props;
  const canMount = Boolean(
    directory
    && (sessionId || (draftOpen && draftBranchSwitchAllowed))
    && !isBtw
    && !isVSCode
    && chatSurfaceMode === 'default'
    && !traitsOf(directory).isolated
    && Boolean(git?.checkoutBranch)
  );
  return canMount ? <ComposerBranchControlBody {...props} /> : null;
});

ComposerBranchControl.displayName = 'ComposerBranchControl';
