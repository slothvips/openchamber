import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { normalizePath } from '@/lib/pathNormalization';
import { findWorktreeHoldingDirectory } from './worktreePaths';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { refreshWorktreeTopologyForChange } from './worktreeTopologyRefresh';

export const findWorktreeRootForDirectory = (directory: string | null | undefined): string | null => {
  if (!normalizePath(directory)) return null;
  const worktrees = [...useSessionUIStore.getState().availableWorktreesByProject.values()].flat();
  const worktree = findWorktreeHoldingDirectory(worktrees, directory ?? '');
  if (!worktree) return null;
  return normalizePath(worktree.worktreeRoot) ?? normalizePath(worktree.path);
};

export const updateSessionWorktreeBranch = (sessionId: string | null | undefined, branch: string): void => {
  if (!sessionId || !branch) return;
  const worktreeState = useSessionWorktreeStore.getState();
  const attachment = worktreeState.getAttachment(sessionId);
  const metadataMap = useSessionUIStore.getState().worktreeMetadata;
  const metadata = metadataMap.get(sessionId);
  const targetRoot = normalizePath(attachment?.worktreeRoot ?? metadata?.worktreeRoot ?? metadata?.path);
  const matchesRoot = (root: string | null | undefined) => {
    const normalized = normalizePath(root);
    return Boolean(targetRoot && normalized && normalized === targetRoot);
  };

  if (attachment) {
    const nextAttachments = new Map(worktreeState.attachments);
    let changed = false;
    for (const [id, item] of nextAttachments) {
      if (id !== sessionId && !matchesRoot(item.worktreeRoot)) continue;
      if (id === sessionId || matchesRoot(item.worktreeRoot)) {
        nextAttachments.set(id, { ...item, branch, headState: 'branch' });
        changed = true;
      }
    }
    if (changed) useSessionWorktreeStore.setState({ attachments: nextAttachments });
  }

  if (metadata) {
    const nextMetadata = new Map(metadataMap);
    let changed = false;
    for (const [id, item] of nextMetadata) {
      if (id !== sessionId && !matchesRoot(item.worktreeRoot ?? item.path)) continue;
      if (id === sessionId || matchesRoot(item.worktreeRoot ?? item.path)) {
        const label = item.label && item.label === item.branch ? branch : item.label;
        nextMetadata.set(id, { ...item, branch, label, headState: 'branch' });
        changed = true;
      }
    }
    if (changed) useSessionUIStore.setState({ worktreeMetadata: nextMetadata });
  }
};

export const syncSessionWorktreeBranchAfterCheckout = (input: {
  sessionId: string | null | undefined;
  directory: string | null | undefined;
  branch: string | null | undefined;
  worktreeRoot?: string | null;
  nestedRepoSelected?: boolean;
}): void => {
  const { sessionId, directory, branch, worktreeRoot, nestedRepoSelected = false } = input;
  if (!branch || nestedRepoSelected) return;
  if (sessionId) updateSessionWorktreeBranch(sessionId, branch);
  void refreshSessionWorktreeBranchCatalog(directory, worktreeRoot);
};

const refreshSessionWorktreeBranchCatalog = async (
  directory: string | null | undefined,
  worktreeRoot?: string | null,
): Promise<void> => {
  const target = worktreeRoot || findWorktreeRootForDirectory(directory);
  if (!target) return;
  const projects = useProjectsStore.getState().projects.map(({ id, path }) => ({ id, path }));
  if (projects.length === 0) return;
  await refreshWorktreeTopologyForChange(projects, [target]).catch(() => undefined);
};
