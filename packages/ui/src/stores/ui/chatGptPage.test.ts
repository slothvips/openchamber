import { beforeEach, describe, expect, test } from 'bun:test';
import { useUIStore } from '@/stores/useUIStore';

const store = () => useUIStore.getState();

beforeEach(() => {
  useUIStore.setState({ isChatGptPageOpen: false, isDeepSeekPageOpen: false, isUsageStatsPageOpen: false, isArchivePageOpen: false, isOverviewOpen: false });
});

describe('ChatGPT page navigation', () => {
  test('stays open when a session is selected', () => {
    store().setChatGptPageOpen(true);
    store().closeSurfacesBeforeSessionChange();
    expect(store().isChatGptPageOpen).toBe(true);
  });

  test('closes other main surfaces when a session is selected', () => {
    store().setUsageStatsPageOpen(true);
    store().closeSurfacesBeforeSessionChange();
    expect(store().isUsageStatsPageOpen).toBe(false);
  });

  test('still closes itself explicitly', () => {
    store().setChatGptPageOpen(true);
    store().closeMainSurfaces();
    expect(store().isChatGptPageOpen).toBe(false);
  });
});

describe('DeepSeek page navigation', () => {
  test('stays open when a session is selected', () => {
    store().setDeepSeekPageOpen(true);
    store().closeSurfacesBeforeSessionChange();
    expect(store().isDeepSeekPageOpen).toBe(true);
  });

  test('replaces the other embedded chat page', () => {
    store().setChatGptPageOpen(true);
    store().setDeepSeekPageOpen(true);
    expect(store().isChatGptPageOpen).toBe(false);
    expect(store().isDeepSeekPageOpen).toBe(true);
  });
});
