import { beforeEach, describe, expect, test } from 'bun:test';
import { useUIStore } from '@/stores/useUIStore';

const store = () => useUIStore.getState();

beforeEach(() => {
  useUIStore.setState({ activeEmbeddedWebAppId: null, isUsageStatsPageOpen: false, isArchivePageOpen: false, isOverviewOpen: false });
});

describe('embedded web app navigation', () => {
  test('closes when a session is selected', () => {
    store().setActiveEmbeddedWebApp('chatgpt');
    store().closeSurfacesBeforeSessionChange();
    expect(store().activeEmbeddedWebAppId).toBeNull();
  });

  test('closes other main surfaces when a session is selected', () => {
    store().setUsageStatsPageOpen(true);
    store().closeSurfacesBeforeSessionChange();
    expect(store().isUsageStatsPageOpen).toBe(false);
  });

  test('still closes itself explicitly', () => {
    store().setActiveEmbeddedWebApp('deepseek');
    store().closeMainSurfaces();
    expect(store().activeEmbeddedWebAppId).toBeNull();
  });

  test('replaces the other embedded web app', () => {
    store().setActiveEmbeddedWebApp('chatgpt');
    store().setActiveEmbeddedWebApp('deepseek');
    expect(store().activeEmbeddedWebAppId).toBe('deepseek');
  });

  test('closes the active app when its entry is deleted', () => {
    store().setActiveEmbeddedWebApp('custom');
    store().setEmbeddedWebApps([{ id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' }]);
    expect(store().activeEmbeddedWebAppId).toBeNull();
    expect(store().embeddedWebApps).toHaveLength(1);
  });

  test('keeps the active app when unrelated entries change', () => {
    store().setEmbeddedWebApps([
      { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
      { id: 'custom', label: 'Example', url: 'https://example.com/' },
    ]);
    store().setActiveEmbeddedWebApp('custom');
    store().setEmbeddedWebApps([
      { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
      { id: 'custom', label: 'Example', url: 'https://example.com/' },
    ]);
    expect(store().activeEmbeddedWebAppId).toBe('custom');
  });
});
