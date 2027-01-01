import { describe, expect, test } from 'bun:test';

import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { findWorktreeRootForDirectory, updateSessionWorktreeBranch } from './worktreeBranchSync';

const ATTACHMENT = {
  worktreeRoot: '/repo/worktrees/feat-a',
  cwd: '/repo/worktrees/feat-a/ai/src',
  branch: 'feat-a',
  headState: 'branch' as const,
  worktreeStatus: 'ready' as const,
  worktreeSource: 'created-for-session' as const,
  legacy: false,
  degraded: false,
};

describe('updateSessionWorktreeBranch', () => {
  test('updates both the session worktree attachment and metadata branch', () => {
    const sessionId = 'branch-sync-session';
    useSessionUIStore.getState().setWorktreeMetadata(sessionId, {
      path: ATTACHMENT.worktreeRoot,
      projectDirectory: '/repo',
      branch: 'feat-a',
      label: 'Feat A',
      headState: 'branch',
    });
    useSessionWorktreeStore.getState().setAttachment(sessionId, ATTACHMENT);

    updateSessionWorktreeBranch(sessionId, 'feat-b');

    expect(useSessionWorktreeStore.getState().getAttachment(sessionId)?.branch).toBe('feat-b');
    expect(useSessionWorktreeStore.getState().getAttachment(sessionId)?.cwd).toBe(ATTACHMENT.cwd);
    expect(useSessionUIStore.getState().worktreeMetadata.get(sessionId)?.branch).toBe('feat-b');
    expect(useSessionUIStore.getState().worktreeMetadata.get(sessionId)?.headState).toBe('branch');
    expect(useSessionUIStore.getState().worktreeMetadata.get(sessionId)?.label).toBe('Feat A');

    useSessionWorktreeStore.getState().clearAttachment(sessionId);
    useSessionUIStore.getState().setWorktreeMetadata(sessionId, null);
  });

  test('updates every session attached to the same worktree', () => {
    const root = '/repo/worktrees/shared';
    const otherRoot = '/repo/worktrees/other';
    const sessionIds = ['shared-a', 'shared-b', 'shared-other'];
    useSessionUIStore.getState().setWorktreeMetadata('shared-a', {
      path: root, projectDirectory: '/repo', branch: 'shared-a', label: 'shared-a', headState: 'branch',
    });
    useSessionUIStore.getState().setWorktreeMetadata('shared-b', {
      path: root, projectDirectory: '/repo', branch: 'shared-a', label: 'Shared label', headState: 'branch',
    });
    useSessionUIStore.getState().setWorktreeMetadata('shared-other', {
      path: otherRoot, projectDirectory: '/repo', branch: 'other', label: 'other', headState: 'branch',
    });
    useSessionWorktreeStore.getState().setAttachment('shared-a', { ...ATTACHMENT, worktreeRoot: root, branch: 'shared-a' });
    useSessionWorktreeStore.getState().setAttachment('shared-b', { ...ATTACHMENT, worktreeRoot: root, branch: 'shared-a', cwd: `${root}/pkg` });
    useSessionWorktreeStore.getState().setAttachment('shared-other', { ...ATTACHMENT, worktreeRoot: otherRoot, branch: 'other' });

    updateSessionWorktreeBranch('shared-a', 'shared-b-branch');

    expect(useSessionWorktreeStore.getState().getAttachment('shared-a')?.branch).toBe('shared-b-branch');
    expect(useSessionWorktreeStore.getState().getAttachment('shared-b')?.branch).toBe('shared-b-branch');
    expect(useSessionWorktreeStore.getState().getAttachment('shared-other')?.branch).toBe('other');
    expect(useSessionUIStore.getState().worktreeMetadata.get('shared-b')?.branch).toBe('shared-b-branch');
    expect(useSessionUIStore.getState().worktreeMetadata.get('shared-b')?.label).toBe('Shared label');
    expect(useSessionUIStore.getState().worktreeMetadata.get('shared-other')?.branch).toBe('other');

    for (const id of sessionIds) {
      useSessionWorktreeStore.getState().clearAttachment(id);
      useSessionUIStore.getState().setWorktreeMetadata(id, null);
    }
  });

  test('picks the deepest matching worktree root', () => {
    const previous = useSessionUIStore.getState().availableWorktreesByProject;
    try {
      useSessionUIStore.setState({
        availableWorktreesByProject: new Map([
          ['/repo', [{
            path: '/repo/worktrees/outer',
            worktreeRoot: '/repo/worktrees/outer',
            projectDirectory: '/repo',
            branch: 'outer',
            label: 'outer',
          }]],
          ['/repo-inner', [{
            path: '/repo/worktrees/outer/nested',
            worktreeRoot: '/repo/worktrees/outer/nested',
            projectDirectory: '/repo-inner',
            branch: 'nested',
            label: 'nested',
          }]],
        ]),
      });
      expect(findWorktreeRootForDirectory('/repo/worktrees/outer/nested/pkg/src')).toBe('/repo/worktrees/outer/nested');
    } finally {
      useSessionUIStore.setState({ availableWorktreesByProject: previous });
    }
  });

  test('moves a label that mirrors the branch to the new branch', () => {
    const sessionId = 'branch-label-sync-session';
    useSessionUIStore.getState().setWorktreeMetadata(sessionId, {
      path: ATTACHMENT.worktreeRoot,
      projectDirectory: '/repo',
      branch: 'feat-a',
      label: 'feat-a',
      headState: 'branch',
    });

    updateSessionWorktreeBranch(sessionId, 'feat-b');

    expect(useSessionUIStore.getState().worktreeMetadata.get(sessionId)?.label).toBe('feat-b');
    useSessionUIStore.getState().setWorktreeMetadata(sessionId, null);
  });

  test('finds the worktree root for a session started in a subfolder', () => {
    const previous = useSessionUIStore.getState().availableWorktreesByProject;
    try {
      useSessionUIStore.setState({
        availableWorktreesByProject: new Map([['/repo', [{
          path: '/repo/worktrees/feat-a',
          worktreeRoot: '/repo/worktrees/feat-a',
          projectDirectory: '/repo',
          branch: 'feat-a',
          label: 'Feat A',
        }]]]),
      });
      expect(findWorktreeRootForDirectory('/repo/worktrees/feat-a/ai/src')).toBe('/repo/worktrees/feat-a');
      expect(findWorktreeRootForDirectory('/repo/src')).toBeNull();
    } finally {
      useSessionUIStore.setState({ availableWorktreesByProject: previous });
    }
  });

  test('leaves main checkout sessions without worktree metadata untouched', () => {
    const sessionId = 'main-checkout-session';
    useSessionWorktreeStore.getState().clearAttachment(sessionId);
    useSessionUIStore.getState().setWorktreeMetadata(sessionId, null);

    updateSessionWorktreeBranch(sessionId, 'main');

    expect(useSessionWorktreeStore.getState().getAttachment(sessionId)).toBeUndefined();
    expect(useSessionUIStore.getState().worktreeMetadata.get(sessionId)).toBeUndefined();
  });
});
