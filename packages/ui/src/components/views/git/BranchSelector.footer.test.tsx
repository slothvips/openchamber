import React, { act } from 'react';
import { afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

type Mounted = {
  container: HTMLElement;
  unmount: () => Promise<void>;
};

const mountBranchSelector = async (props: {
  disabled?: boolean;
  busy?: boolean;
  onOpen?: () => void;
  onCheckout?: (branch: string) => void;
  onCreate?: (name: string) => Promise<void>;
} = {}): Promise<Mounted> => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    HTMLButtonElement: dom.HTMLButtonElement,
    Node: dom.Node,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    MouseEvent: dom.MouseEvent,
    KeyboardEvent: dom.KeyboardEvent,
    InputEvent: dom.InputEvent,
    PointerEvent: dom.PointerEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { BranchSelector } = await import('./BranchSelector');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <I18nProvider>
        <BranchSelector
          variant="footer"
          directory="/repo"
          currentBranch="feat-a"
          localBranches={['main', 'feat-a']}
          remoteBranches={[]}
          branchInfo={{}}
          onCheckout={(branch) => props.onCheckout?.(branch)}
          onCreate={props.onCreate ?? (async () => {})}
          disabled={props.disabled}
          busy={props.busy}
          triggerClassName="footer-trigger"
          labelClassName="footer-label"
          iconClassName="footer-icon"
          ariaLabel="Select Branch: feat-a"
          onOpen={props.onOpen}
        />
      </I18nProvider>,
    );
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      for (const [name, value] of originals) {
        if (value) Object.defineProperty(globalThis, name, value);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
};

let mounted: Mounted | null = null;

afterEach(async () => {
  if (mounted) await mounted.unmount();
  mounted = null;
});

describe('BranchSelector footer variant', () => {
  test('renders an adaptive labelled trigger with the caller styles and asks for a refresh when opened', async () => {
    let opens = 0;
    mounted = await mountBranchSelector({ onOpen: () => { opens += 1; } });
    const trigger = mounted.container.querySelector<HTMLButtonElement>('button[aria-label="Select Branch: feat-a"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.disabled).toBe(false);
    expect(trigger?.className).toContain('footer-trigger');
    expect(trigger?.textContent).toContain('feat-a');
    const label = trigger?.querySelector('span');
    expect(label?.className).toContain('footer-label');
    await act(async () => {
      trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger?.click();
    });
    expect(opens).toBe(1);
  });

  test('search input exposes combobox semantics and creates a branch', async () => {
    const created: string[] = [];
    let resolveCreate: (() => void) | undefined;
    mounted = await mountBranchSelector({
      onCreate: (name) => new Promise<void>((resolve) => {
        created.push(name);
        resolveCreate = resolve;
      }),
    });
    const trigger = mounted.container.querySelector<HTMLButtonElement>('button[aria-label="Select Branch: feat-a"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger?.click();
    });
    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
    expect(input).not.toBeNull();
    expect(input?.getAttribute('aria-expanded')).toBe('true');
    expect(input?.getAttribute('aria-controls')).toBeTruthy();
    const create = [...document.querySelectorAll<HTMLElement>('[cmdk-item]')]
      .find((item) => item.textContent?.includes('Create new branch...'));
    expect(create).not.toBeNull();
    await act(async () => {
      create?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      create?.click();
    });
    const createInput = document.querySelector<HTMLInputElement>('input[placeholder="New branch name"]');
    expect(createInput).not.toBeNull();
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(createInput), 'value')?.set;
    await act(async () => {
      setValue?.call(createInput, 'feature/new');
      createInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const confirm = document.querySelector<HTMLButtonElement>('button[aria-label="Create"]');
    expect(confirm?.disabled).toBe(false);
    await act(async () => {
      confirm?.click();
    });
    expect(resolveCreate).toBeDefined();
    await act(async () => {
      resolveCreate?.();
      await Promise.resolve();
    });
    expect(created).toEqual(['feature/new']);
  });

  test('branch menu search exposes combobox semantics and keyboard selection checks one out', async () => {
    const checked: string[] = [];
    mounted = await mountBranchSelector({ onCheckout: (branch) => { checked.push(branch); } });
    const trigger = mounted.container.querySelector<HTMLButtonElement>('button[aria-label="Select Branch: feat-a"]');
    await act(async () => {
      trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      trigger?.click();
    });
    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
    expect(input).not.toBeNull();
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
    await act(async () => {
      setValue?.call(input, 'main');
      input?.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'main', inputType: 'insertText' }));
    });
    const labels = [...document.querySelectorAll<HTMLElement>('[cmdk-item]')]
      .map((item) => item.textContent ?? '');
    expect(labels.some((label) => label.includes('main'))).toBe(true);
    for (let index = 0; index < 2; index += 1) {
      await act(async () => {
        input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      });
    }
    await act(async () => {
      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(checked).toEqual(['main']);
  });

  test('disabled and busy triggers cannot open and show the busy icon style', async () => {
    let opens = 0;
    mounted = await mountBranchSelector({ disabled: true, busy: true, onOpen: () => { opens += 1; } });
    const trigger = mounted.container.querySelector<HTMLButtonElement>('button[aria-label="Select Branch: feat-a"]');
    expect(trigger?.disabled).toBe(true);
    const icon = trigger?.querySelector('svg');
    expect(icon?.getAttribute('class')).toContain('animate-spin');
    await act(async () => {
      trigger?.click();
    });
    expect(opens).toBe(0);
  });
});
