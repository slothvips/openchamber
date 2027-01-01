export const normalizeComposerBranchName = (branch: string): string => branch.trim().replace(/^remotes\//, '');

export const shouldShowComposerBranchControl = (input: {
  sessionId: string | null;
  directory: string | null;
  draftOpen: boolean;
  draftBranchSwitchAllowed: boolean;
  isBtw: boolean;
  isVSCode: boolean;
  surfaceMode: string;
  isolated: boolean;
  isGitRepo: boolean | null;
  hasStatus: boolean;
  worktreeBlocked: boolean;
  checkoutAvailable: boolean;
}): boolean => {
  const draftAllowed = input.draftOpen && input.draftBranchSwitchAllowed;
  return Boolean(
    input.directory
    && (input.sessionId || draftAllowed)
    && (!input.draftOpen || draftAllowed)
    && !input.isBtw
    && !input.isVSCode
    && input.surfaceMode === 'default'
    && !input.isolated
    && input.checkoutAvailable
    && (input.worktreeBlocked || (input.isGitRepo === true && input.hasStatus))
  );
};

type ComposerBranchCheckoutStep = 'skip' | 'busy' | 'blocked' | 'dirty' | 'checkout';

const resolveComposerBranchCheckoutStep = (input: {
  busy: boolean;
  switching: boolean;
  blocked: boolean;
  currentBranch: string | null;
  targetBranch: string;
  fileCount: number;
}): ComposerBranchCheckoutStep => {
  if (input.busy) return 'busy';
  if (input.switching) return 'skip';
  if (input.blocked) return 'blocked';
  if (input.currentBranch === input.targetBranch) return 'skip';
  if (input.fileCount > 0) return 'dirty';
  return 'checkout';
};

type ComposerBranchCheckoutOutcome = ComposerBranchCheckoutStep | 'error';

export const requestComposerBranchCheckout = async (input: {
  targetBranch: string;
  isCurrent: () => boolean;
  isBusy: () => boolean;
  isSwitching: () => boolean;
  blockedReason: () => string | null;
  readFreshStatus: () => Promise<{ current: string | null; fileCount: number } | null>;
  onError: (error: Error | null) => void;
  onBusy: () => void;
  onBlocked: (reason: string) => void;
  onDirty: () => void;
  onCheckout: (branch: string, isCurrent: () => boolean) => Promise<void>;
}): Promise<ComposerBranchCheckoutOutcome> => {
  if (!input.isCurrent()) return 'skip';
  if (input.isBusy()) {
    input.onBusy();
    return 'busy';
  }
  if (input.isSwitching()) return 'skip';
  const blockedReason = input.blockedReason();
  if (blockedReason) {
    input.onBlocked(blockedReason);
    return 'blocked';
  }
  let freshStatus: { current: string | null; fileCount: number } | null = null;
  try {
    freshStatus = await input.readFreshStatus();
  } catch (error) {
    if (input.isCurrent()) input.onError(error instanceof Error ? error : new Error(String(error)));
    return 'error';
  }
  if (!input.isCurrent()) return 'skip';
  if (!freshStatus) {
    input.onError(null);
    return 'error';
  }
  const step = resolveComposerBranchCheckoutStep({
    busy: input.isBusy(),
    switching: input.isSwitching(),
    blocked: Boolean(input.blockedReason()),
    currentBranch: freshStatus.current,
    targetBranch: input.targetBranch,
    fileCount: freshStatus.fileCount,
  });
  if (step === 'skip') return 'skip';
  if (step === 'busy') {
    input.onBusy();
    return 'busy';
  }
  if (step === 'blocked') {
    input.onBlocked(input.blockedReason() ?? '');
    return 'blocked';
  }
  if (step === 'dirty') {
    input.onDirty();
    return 'dirty';
  }
  await input.onCheckout(input.targetBranch, input.isCurrent);
  return 'checkout';
};
