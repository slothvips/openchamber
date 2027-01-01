import { describe, expect, test } from 'bun:test';

import {
  normalizeComposerBranchName,
  requestComposerBranchCheckout,
  shouldShowComposerBranchControl,
} from './composerBranch';

type ComposerBranchVisibilityInput = Parameters<typeof shouldShowComposerBranchControl>[0];

const visibleInput: ComposerBranchVisibilityInput = {
  sessionId: 'session-1',
  directory: '/repo',
  draftOpen: false,
  draftBranchSwitchAllowed: false,
  isBtw: false,
  isVSCode: false,
  surfaceMode: 'default',
  isolated: false,
  isGitRepo: true,
  hasStatus: true,
  worktreeBlocked: false,
  checkoutAvailable: true,
};

describe('composer branch control visibility', () => {
  test('shows for an existing local Git session', () => {
    expect(shouldShowComposerBranchControl(visibleInput)).toBe(true);
  });

  test('hides outside an existing local Git session with checkout support', () => {
    const hiddenCases: Partial<ComposerBranchVisibilityInput>[] = [
      { draftOpen: true },
      { isBtw: true },
      { isVSCode: true },
      { surfaceMode: 'mini-chat' },
      { surfaceMode: 'peek' },
      { isolated: true },
      { isGitRepo: null },
      { isGitRepo: false },
      { hasStatus: false },
      { checkoutAvailable: false },
      { sessionId: null },
      { directory: null },
    ];
    for (const override of hiddenCases) {
      expect(shouldShowComposerBranchControl({ ...visibleInput, ...override })).toBe(false);
    }
  });

  test('shows for a new-session draft targeting a local Git project', () => {
    expect(shouldShowComposerBranchControl({
      ...visibleInput,
      sessionId: null,
      draftOpen: true,
      draftBranchSwitchAllowed: true,
    })).toBe(true);
    expect(shouldShowComposerBranchControl({
      ...visibleInput,
      sessionId: null,
      draftOpen: true,
      draftBranchSwitchAllowed: false,
    })).toBe(false);
  });

  test('keeps a blocked worktree visible without repository status to show its reason', () => {
    expect(shouldShowComposerBranchControl({
      ...visibleInput,
      isGitRepo: null,
      hasStatus: false,
      worktreeBlocked: true,
    })).toBe(true);
    expect(shouldShowComposerBranchControl({
      ...visibleInput,
      draftOpen: true,
      isGitRepo: null,
      hasStatus: false,
      worktreeBlocked: true,
    })).toBe(false);
  });
});

describe('requestComposerBranchCheckout', () => {
  const base = () => {
    const events: string[] = [];
    let current = true;
    let busy = false;
    let switching = false;
    let blocked: string | null = null;
    const input = {
      targetBranch: 'feature',
      isCurrent: () => current,
      isBusy: () => busy,
      isSwitching: () => switching,
      blockedReason: () => blocked,
      readFreshStatus: async (): Promise<{ current: string | null; fileCount: number }> => {
        events.push('fresh');
        return { current: 'main', fileCount: 0 };
      },
      onError: (_error: Error | null) => events.push('error'),
      onBusy: () => events.push('busy'),
      onBlocked: (reason: string) => events.push(`blocked:${reason}`),
      onDirty: () => events.push('dirty'),
      onCheckout: async (branch: string, isCurrent: () => boolean) => {
        events.push(`checkout:${branch}:${isCurrent()}`);
      },
    };
    return {
      input,
      events,
      setCurrent: (value: boolean) => { current = value; },
      setBusy: (value: boolean) => { busy = value; },
      setSwitching: (value: boolean) => { switching = value; },
      setBlocked: (value: string | null) => { blocked = value; },
    };
  };

  test('reads fresh status before deciding to check out', async () => {
    const { input, events } = base();
    expect(await requestComposerBranchCheckout(input)).toBe('checkout');
    expect(events).toEqual(['fresh', 'checkout:feature:true']);
  });

  test('refuses while the session is running without reading git status', async () => {
    const { input, events, setBusy } = base();
    setBusy(true);
    expect(await requestComposerBranchCheckout(input)).toBe('busy');
    expect(events).toEqual(['busy']);
  });

  test('refuses a blocked worktree without reading git status', async () => {
    const { input, events, setBlocked } = base();
    setBlocked('worktree is missing');
    expect(await requestComposerBranchCheckout(input)).toBe('blocked');
    expect(events).toEqual(['blocked:worktree is missing']);
  });

  test('interrupts the switch for a changed tree instead of checking out', async () => {
    const { input, events } = base();
    input.readFreshStatus = async () => {
      events.push('fresh');
      return { current: 'main', fileCount: 2 };
    };
    expect(await requestComposerBranchCheckout(input)).toBe('dirty');
    expect(events).toEqual(['fresh', 'dirty']);
  });

  test('does nothing for the branch that is already checked out', async () => {
    const { input, events } = base();
    input.readFreshStatus = async () => {
      events.push('fresh');
      return { current: 'feature', fileCount: 3 };
    };
    expect(await requestComposerBranchCheckout(input)).toBe('skip');
    expect(events).toEqual(['fresh']);
  });

  test('reports status read failure and does not switch', async () => {
    const { input, events } = base();
    const failure = new Error('status failed');
    input.readFreshStatus = async () => { throw failure; };
    expect(await requestComposerBranchCheckout(input)).toBe('error');
    expect(events).toEqual(['error']);
  });

  test('drops the result when the session changes while status is loading', async () => {
    const { input, events, setCurrent } = base();
    input.readFreshStatus = async () => {
      events.push('fresh');
      setCurrent(false);
      return { current: 'main', fileCount: 2 };
    };
    expect(await requestComposerBranchCheckout(input)).toBe('skip');
    expect(events).toEqual(['fresh']);
  });

  test('normalizes remote branch names', () => {
    expect(normalizeComposerBranchName('remotes/origin/feature')).toBe('origin/feature');
    expect(normalizeComposerBranchName('  feature ')).toBe('feature');
  });
});
