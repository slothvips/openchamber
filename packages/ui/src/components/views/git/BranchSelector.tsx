import React from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from "@/components/icon/Icon";
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection, PICKER_SEARCH_INPUT_CLASS } from '@/components/ui/MobileSheetList';
import {
  PICKER_EMPTY_CLASS,
  PICKER_GROUP_HEADER_ICON_CLASS,
  PICKER_GROUP_HEADER_IDENTITY_CLASS,
  PICKER_GROUP_HEADER_LABEL_CLASS,
  PICKER_ROW_CHECK_CLASS,
  PICKER_ROW_CLASS,
  PICKER_ROW_CONTENT_CLASS,
  PICKER_ROW_ICON_CLASS,
  PICKER_ROW_META_CLASS,
  PICKER_ROW_NAME_CLASS,
  PICKER_SEARCH_BAR_CLASS,
  PICKER_SEARCH_ICON_CLASS,
} from '@/components/model-picker/pickerListStyles';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import { useI18n } from '@/lib/i18n';
import { useDeviceInfo } from '@/lib/device';
import { getGitUnpushedBranchCounts } from '@/lib/gitApi';
import { getRecentBranches, rememberRecentBranch } from './recentBranches';
import { sanitizeBranchNameInput } from './branchName';
import { ROW_ACTION_CLASS } from './rowAction';
import { cn } from '@/lib/utils';

interface BranchInfo {
  ahead?: number;
  behind?: number;
}

interface BranchSelectorProps {
  currentBranch: string | null | undefined;
  localBranches: string[];
  remoteBranches: string[];
  branchInfo: Record<string, BranchInfo> | undefined;
  currentBranchAhead?: number;
  onCheckout: (branch: string) => void;
  onCreate: (name: string) => Promise<void>;
  disabled?: boolean;
  directory: string;
  switchBlockedNotice?: string | null;
  variant?: 'default' | 'footer';
  triggerClassName?: string;
  labelClassName?: string;
  iconClassName?: string;
  ariaLabel?: string;
  busy?: boolean;
  onOpen?: () => void;
}

export const BranchSelector: React.FC<BranchSelectorProps> = ({
  currentBranch,
  localBranches,
  remoteBranches,
  branchInfo,
  currentBranchAhead = 0,
  onCheckout,
  onCreate,
  disabled = false,
  directory,
  switchBlockedNotice = null,
  variant = 'default',
  triggerClassName,
  labelClassName,
  iconClassName,
  ariaLabel,
  busy = false,
  onOpen,
}) => {
  const { t } = useI18n();
  const { isMobile } = useDeviceInfo();
  const [isOpen, setIsOpen] = React.useState(false);
  const [menuMounted, setMenuMounted] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [showCreate, setShowCreate] = React.useState(false);
  const [newBranchName, setNewBranchName] = React.useState('');
  const [isCreating, setIsCreating] = React.useState(false);
  const [recentBranches, setRecentBranches] = React.useState<string[]>(() => getRecentBranches(directory));
  const [unpushedCounts, setUnpushedCounts] = React.useState<Record<string, number>>({});
  const createInputRef = React.useRef<HTMLInputElement>(null);

  const branchLabel = currentBranch || t('gitView.branch.detachedHead');
  const footerTriggerContent = (
    <>
      <Icon name={busy ? 'loader-4' : 'git-branch'} className={cn(iconClassName ?? 'size-4', 'shrink-0', busy && 'animate-spin')} aria-hidden="true" />
      <span dir="ltr" className={cn(labelClassName ?? 'min-w-0 truncate')}>{branchLabel}</span>
    </>
  );
  const renderFooterTrigger = (onClick?: () => void, expanded?: boolean) => (
    <button
      type="button"
      className={cn(triggerClassName)}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel ?? branchLabel}
      aria-haspopup={onClick ? 'dialog' : undefined}
      aria-expanded={expanded}
    >
      {footerTriggerContent}
    </button>
  );

  const stopDropdownTypeahead = React.useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
  }, []);

  const handleSearchKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    const { key } = event;
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === 'Home' || key === 'End' || key === 'Escape') return;
    event.stopPropagation();
  }, []);

  const renderGroupHeading = (icon: React.ComponentProps<typeof Icon>['name'], label: string) => (
    <span className={PICKER_GROUP_HEADER_IDENTITY_CLASS}>
      <Icon name={icon} className={PICKER_GROUP_HEADER_ICON_CLASS} />
      <span className={PICKER_GROUP_HEADER_LABEL_CLASS}>{label}</span>
    </span>
  );

  const sanitizedNewBranch = React.useMemo(
    () => sanitizeBranchNameInput(newBranchName),
    [newBranchName]
  );

  const filteredLocal = React.useMemo(
    () => rankByQuery(localBranches, search, (branch) => [branch]),
    [search, localBranches]
  );

  const filteredRemote = React.useMemo(
    () => rankByQuery(remoteBranches, search, (branch) => [branch]),
    [search, remoteBranches]
  );

  const handleCheckout = (branch: string) => {
    if (branch === currentBranch) {
      setIsOpen(false);
      return;
    }
    setRecentBranches(rememberRecentBranch(directory, branch));
    onCheckout(branch);
    setIsOpen(false);
    setSearch('');
  };

  const handleShowCreate = () => {
    setShowCreate(true);
    setTimeout(() => createInputRef.current?.focus(), 50);
  };

  const handleCreate = async () => {
    if (!sanitizedNewBranch || isCreating) return;
    setIsCreating(true);
    try {
      await onCreate(sanitizedNewBranch);
      setNewBranchName('');
      setShowCreate(false);
      setIsOpen(false);
    } catch {
      return;
    } finally {
      setIsCreating(false);
    }
  };

  const handleCancelCreate = () => {
    setNewBranchName('');
    setShowCreate(false);
  };

  React.useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setShowCreate(false);
      setNewBranchName('');
    }
  }, [isOpen]);

  React.useEffect(() => {
    if (!directory) return;
    setRecentBranches(currentBranch
      ? rememberRecentBranch(directory, currentBranch)
      : getRecentBranches(directory));
  }, [currentBranch, directory]);

  React.useEffect(() => {
    if (!isOpen) return;
    const branches = recentBranches.filter((branch) => localBranches.includes(branch)).slice(0, 5);
    if (branches.length === 0) return setUnpushedCounts({});
    let cancelled = false;
    getGitUnpushedBranchCounts(directory, branches)
      .then(({ counts }) => { if (!cancelled) setUnpushedCounts(counts); })
      .catch(() => { if (!cancelled) setUnpushedCounts({}); });
    return () => { cancelled = true; };
  }, [directory, isOpen, localBranches, recentBranches]);

  if (isMobile) {
    const recentLocalBranches = recentBranches.filter((branch) => localBranches.includes(branch));
    const renderBranch = (branch: string, remote = false) => {
      const ahead = unpushedCounts[branch] ?? (branch === currentBranch ? currentBranchAhead : 0);
      const aheadLabel = ahead === 1
        ? t('gitView.branch.unpushedSingle')
        : t('gitView.branch.unpushedPlural', { count: ahead });
      return (
        <MobileSheetRow
          key={`${remote ? 'remote' : 'local'}-${branch}`}
          selected={currentBranch === branch}
          meta={ahead > 0 ? (
            <span className="inline-flex items-center gap-1 typography-micro" title={aheadLabel} aria-label={aheadLabel}>
              <Icon name="arrow-up" className="size-3" aria-hidden="true" />
              <span aria-hidden="true">{ahead}</span>
            </span>
          ) : undefined}
          onClick={() => handleCheckout(branch)}
        >
          {branch}
        </MobileSheetRow>
      );
    };

    return (
      <>
        {variant === 'footer' ? renderFooterTrigger(() => {
          onOpen?.();
          setIsOpen(true);
        }, isOpen) : (
          <Button
            variant="ghost"
            size="sm"
            className="min-w-0 max-w-full justify-start gap-1.5 px-2 py-1"
            disabled={disabled}
            onClick={() => setIsOpen(true)}
          >
            <Icon name="git-branch" className="size-4" />
            <span className="min-w-0 truncate text-foreground font-medium text-start">
              {currentBranch || t('gitView.branch.detachedHead')}
            </span>
            <Icon name="arrow-down-s" className="size-4" />
          </Button>
        )}

        <MobileOverlayPanel
          open={isOpen}
          title={t('gitView.branch.currentBranchTooltip')}
          onClose={() => setIsOpen(false)}
          subheader={<MobileSheetSearch value={search} onChange={setSearch} placeholder={t('gitView.branch.searchPlaceholder')} />}
        >
          {switchBlockedNotice ? (
            <div className="flex items-start gap-2 px-2 py-1">
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <span className="typography-micro text-muted-foreground">{switchBlockedNotice}</span>
            </div>
          ) : null}
          {recentLocalBranches.length > 0 ? (
            <MobileSheetSection title={t('gitView.branch.recentBranches')}>
              {recentLocalBranches.map((branch) => renderBranch(branch))}
            </MobileSheetSection>
          ) : null}
          <MobileSheetSection title={t('gitView.branch.localBranches')}>
            {filteredLocal.map((branch) => renderBranch(branch))}
          </MobileSheetSection>
          <MobileSheetSection title={t('gitView.branch.remoteBranches')}>
            {filteredRemote.map((branch) => renderBranch(branch, true))}
          </MobileSheetSection>
        </MobileOverlayPanel>
      </>
    );
  }

  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(open) => {
        if (open) {
          setMenuMounted(true);
          onOpen?.();
        }
        setIsOpen(open);
      }}
      onOpenChangeComplete={(open) => {
        if (!open) setMenuMounted(false);
      }}
    >
      {variant === 'footer' ? (
        <DropdownMenuTrigger asChild>
          {renderFooterTrigger()}
        </DropdownMenuTrigger>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="branch-selector__trigger max-w-full justify-start gap-1.5 px-2 py-1"
                disabled={disabled}
              >
                <Icon name="git-branch" className="size-4" />
                <span className="grid min-w-0 grid-cols-[minmax(0,max-content)]">
                  <span className="truncate font-medium text-foreground text-start">
                    {currentBranch || t('gitView.branch.detachedHead')}
                  </span>
                </span>
                <Icon name="arrow-down-s" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent sideOffset={8}>
            {t('gitView.branch.currentBranchTooltip')}
          </TooltipContent>
        </Tooltip>
      )}

      <DropdownMenuContent
        align="start"
        side={variant === 'footer' ? 'top' : undefined}
        className="w-[min(424px,calc(100vw-2rem))] p-0 flex flex-col overflow-hidden"
      >
        {/* external: https://github.com/dip/cmdk#command-commandmenu Disable cmdk filtering to preserve rankByQuery's ordering. */}
        {isOpen || menuMounted ? (
        <Command className="h-full min-h-0" shouldFilter={false}>
          <CommandInput
            wrapperClassName={cn(PICKER_SEARCH_BAR_CLASS, 'relative h-auto')}
            leading={<Icon name="search" className={PICKER_SEARCH_ICON_CLASS} aria-hidden="true" />}
            placeholder={t('gitView.branch.searchPlaceholder')}
            value={search}
            onValueChange={setSearch}
            onKeyDown={handleSearchKeyDown}
            className={cn(PICKER_SEARCH_INPUT_CLASS, 'py-1')}
          />
          {switchBlockedNotice ? (
            <div className="flex items-start gap-2 border-b border-edge px-3 py-2">
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <span className="typography-micro text-muted-foreground">{switchBlockedNotice}</span>
            </div>
          ) : null}
          <CommandList>
            <CommandEmpty className={PICKER_EMPTY_CLASS}>{t('gitView.branch.empty')}</CommandEmpty>

            <CommandGroup>
              {!showCreate ? (
                <CommandItem onSelect={handleShowCreate} className={PICKER_ROW_CLASS}>
                  <div className={PICKER_ROW_CONTENT_CLASS}>
                    <Icon name="add" className={PICKER_ROW_ICON_CLASS} />
                    <span className={PICKER_ROW_NAME_CLASS}>{t('gitView.branch.create')}</span>
                  </div>
                </CommandItem>
              ) : (
                <div className={PICKER_ROW_CLASS}>
                  <input
                    ref={createInputRef}
                    placeholder={t('gitView.branch.newBranchPlaceholder')}
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      stopDropdownTypeahead(e);
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreate();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        handleCancelCreate();
                      }
                    }}
                    className={cn(PICKER_ROW_NAME_CLASS, 'min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground')}
                  />
                  <button
                    type="button"
                    onClick={handleCreate}
                    disabled={!sanitizedNewBranch || isCreating}
                    aria-busy={isCreating}
                    className={cn(ROW_ACTION_CLASS, 'size-5')}
                    aria-label={t('gitView.history.actions.createBranchConfirm')}
                  >
                    {isCreating ? (
                      <Icon name="loader-4" className="size-4 animate-spin" />
                    ) : (
                      <Icon name="add" className="size-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelCreate}
                    disabled={isCreating}
                    className={cn(ROW_ACTION_CLASS, 'size-5')}
                    aria-label={t('gitView.common.cancel')}
                  >
                    <Icon name="close" className="size-4" />
                  </button>
                </div>
              )}
            </CommandGroup>

            {recentBranches.filter((branch) => localBranches.includes(branch)).length > 0 ? (
              <CommandGroup heading={renderGroupHeading('time', t('gitView.branch.recentBranches'))}>
                {recentBranches.filter((branch) => localBranches.includes(branch)).map((branch) => {
                  const ahead = unpushedCounts[branch] ?? (branch === currentBranch ? currentBranchAhead : 0);
                  const aheadLabel = ahead === 1
                    ? t('gitView.branch.unpushedSingle')
                    : t('gitView.branch.unpushedPlural', { count: ahead });
                  return (
                    <CommandItem key={`recent-${branch}`} onSelect={() => handleCheckout(branch)} className={PICKER_ROW_CLASS}>
                      <div className={PICKER_ROW_CONTENT_CLASS}>
                        <span dir="ltr" className={PICKER_ROW_NAME_CLASS}>{branch}</span>
                        {ahead > 0 ? (
                          <span className={PICKER_ROW_META_CLASS} title={aheadLabel} aria-label={aheadLabel}>↑{ahead}</span>
                        ) : null}
                      </div>
                      {currentBranch === branch ? (
                        <><span className="sr-only">{t('gitView.branch.currentBadge')}</span><Icon name="check" className={PICKER_ROW_CHECK_CLASS} /></>
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}

            <CommandGroup heading={renderGroupHeading('git-branch', t('gitView.branch.localBranches'))}>
              {filteredLocal.map((branch) => {
                const ahead = branchInfo?.[branch]?.ahead ?? 0;
                const behind = branchInfo?.[branch]?.behind ?? 0;
                return (
                  <CommandItem key={`local-${branch}`} onSelect={() => handleCheckout(branch)} className={PICKER_ROW_CLASS}>
                    <div className={PICKER_ROW_CONTENT_CLASS}>
                      <span className={PICKER_ROW_NAME_CLASS}>{branch}</span>
                      {ahead > 0 || behind > 0 ? (
                        <span className={PICKER_ROW_META_CLASS}>{t('gitView.sync.syncCounts', { ahead, behind })}</span>
                      ) : null}
                    </div>
                    {currentBranch === branch ? (
                      <><span className="sr-only">{t('gitView.branch.currentBadge')}</span><Icon name="check" className={PICKER_ROW_CHECK_CLASS} /></>
                    ) : null}
                  </CommandItem>
                );
              })}
              {filteredLocal.length === 0 && (
                <CommandItem disabled className="justify-center">
                  <span className="typography-meta text-muted-foreground">
                    {t('gitView.branch.noLocalBranches')}
                  </span>
                </CommandItem>
              )}
            </CommandGroup>

            <CommandGroup heading={renderGroupHeading('cloud', t('gitView.branch.remoteBranches'))}>
              {filteredRemote.map((branch) => (
                <CommandItem key={`remote-${branch}`} onSelect={() => handleCheckout(branch)} className={PICKER_ROW_CLASS}>
                  <div className={PICKER_ROW_CONTENT_CLASS}>
                    <span className={PICKER_ROW_NAME_CLASS}>{branch}</span>
                  </div>
                </CommandItem>
              ))}
              {filteredRemote.length === 0 && (
                <CommandItem disabled className="justify-center">
                  <span className="typography-meta text-muted-foreground">
                    {t('gitView.branch.noRemoteBranches')}
                  </span>
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
