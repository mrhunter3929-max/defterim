import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DIRTY_BUFFER_STORAGE_KEY,
  PENDING_SYNC_STORAGE_KEY,
} from '../../src/constants/presets';
import {
  computeContentHash,
  createDefterimStorage,
  ensureStarterSeed,
} from '../../src/storage/db';
import {
  deriveTitleFromMarkdown,
  importMarkdownFile,
} from '../../src/storage/importExport';
import { createSaveManager } from '../../src/storage/persistence';
import type { Notebook, Page, SaveState, Section } from '../../src/types/models';

function deleteDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase('defterim-db');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

describe('Storage & Persistence (Milestone 1)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await deleteDb();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('computes deterministic FNV-1a hashes for Turkish UTF-8 content', () => {
    const a = '$$\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}$$';
    const b = '$$\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}$$';
    const c = '$$\\text{Hisse başına kazanç} = \\frac{\\text{Net kar}}{\\text{Hisse sayısı}}$$';

    expect(computeContentHash(a)).toBe(computeContentHash(b));
    expect(computeContentHash(a)).toHaveLength(16);
    expect(computeContentHash(a)).not.toBe(computeContentHash(c));
  });

  it('seeds starter data once and does not resurrect a deleted starter notebook', async () => {
    const storage1 = createDefterimStorage();
    await ensureStarterSeed(storage1);

    const notebooks = await storage1.getNotebooks();
    expect(notebooks).toHaveLength(1);
    expect(notebooks[0].id).toBe('nb-kisisel');

    const pages = await storage1.getPages();
    expect(pages).toHaveLength(1);
    expect(pages[0].title).toContain('Defterim');

    // Delete starter notebook
    await storage1.deleteNotebook('nb-kisisel');
    expect(await storage1.getNotebooks()).toHaveLength(0);
    expect(await storage1.getPages()).toHaveLength(0);

    // Re-open fresh storage instance and run ensureStarterSeed again
    const storage2 = createDefterimStorage();
    await ensureStarterSeed(storage2);
    expect(await storage2.getNotebooks()).toHaveLength(0);
  });

  it('performs CRUD, revision increment, and Turkish case-insensitive search', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const now = Date.now();
    const nb: Notebook = {
      id: 'nb-1',
      title: 'İktisat Defteri',
      color: '#1D6FD8',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const sec: Section = {
      id: 'sec-1',
      notebookId: nb.id,
      title: 'Makroekonomi',
      color: '#1E824C',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const p1: Page = {
      id: 'p-1',
      sectionId: sec.id,
      title: 'Işık Hızı ve İstanbul Piyasaları',
      content: 'Faiz oranı ve enflasyon dengesi.\n$$\\text{Oran} = 0{,}20 = \\%20$$',
      pinned: false,
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
      contentHash: '',
    };
    const p2: Page = {
      id: 'p-2',
      sectionId: sec.id,
      title: 'Silinecek Sayfa',
      content: 'İstanbul ve ışık kelimeleri burada ama silinecek.',
      pinned: false,
      order: 1,
      createdAt: now,
      updatedAt: now,
      revision: 0,
      contentHash: '',
    };

    await storage.saveNotebook(nb);
    await storage.saveSection(sec);
    const saved1 = await storage.savePage(p1);
    await storage.savePage(p2);

    expect(saved1.revision).toBe(1);
    expect(saved1.contentHash).toBe(computeContentHash(p1.content));

    const saved1Updated = await storage.savePage({
      ...saved1,
      content: saved1.content + '\nEk satır.',
      updatedAt: now + 100,
    });
    expect(saved1Updated.revision).toBe(2);

    // Delete p2
    await storage.deletePage('p-2');

    // Turkish uppercase/lowercase I/ı and İ/i matching
    const res1 = await storage.searchPages('ışık');
    expect(res1.map((p) => p.id)).toEqual(['p-1']);

    const res2 = await storage.searchPages('İSTANBUL');
    expect(res2.map((p) => p.id)).toEqual(['p-1']);

    const res3 = await storage.searchPages('enflasyon');
    expect(res3.map((p) => p.id)).toEqual(['p-1']);
  });

  it('recovers uncommitted dirtyBuffer entries on startup after simulated crash', async () => {
    const storage1 = createDefterimStorage();
    await storage1.init();

    const now = Date.now();
    const page: Page = {
      id: 'crash-page-1',
      sectionId: 'sec-crash',
      title: 'Kurtarılan Not',
      content: 'Elektrik kesintisi öncesi son cümle: $\\text{Net kâr}$',
      pinned: false,
      order: 0,
      createdAt: now,
      updatedAt: now + 500,
      revision: 1,
      contentHash: '',
    };

    // Simulate typing that wrote to dirtyBuffer without completing IDB transaction
    storage1.recordDirtyBuffer(page);
    expect(storage1.getDirtyBufferCount()).toBe(1);
    expect(localStorage.getItem(DIRTY_BUFFER_STORAGE_KEY)).toBeTruthy();

    // Fresh storage instance replays dirtyBuffer during init()
    const storage2 = createDefterimStorage();
    await storage2.init();

    expect(storage2.getDirtyBufferCount()).toBe(0);
    expect(localStorage.getItem(DIRTY_BUFFER_STORAGE_KEY)).toBeNull();

    const recovered = await storage2.getPage('crash-page-1');
    expect(recovered).not.toBeNull();
    expect(recovered?.content).toBe(page.content);
    expect(recovered?.contentHash).toBe(computeContentHash(page.content));
  });

  it('never throws on QuotaExceededError when recording dirty buffers', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });

    const page: Page = {
      id: 'quota-page',
      sectionId: 'sec-1',
      title: 'Kota Testi',
      content: 'İçerik yazılırken hata fırlatmamalı.',
      pinned: false,
      order: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      revision: 0,
      contentHash: '',
    };

    expect(() => storage.recordDirtyBuffer(page)).not.toThrow();
    expect(setItemSpy).toHaveBeenCalled();
    expect(storage.getDirtyBufferCount()).toBe(1);

    await storage.flush();
    const persisted = await storage.getPage('quota-page');
    expect(persisted?.content).toBe(page.content);
    expect(storage.getDirtyBufferCount()).toBe(0);
  });

  it('SaveManager debounces saves, flushes immediately, and reports online/offline states', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const states: SaveState[] = [];
    const manager = createSaveManager(storage, (state) => {
      states.push(state);
    });

    const page: Page = {
      id: 'sm-page-1',
      sectionId: 'sec-1',
      title: 'SaveManager Testi',
      content: 'İlk içerik',
      pinned: false,
      order: 0,
      createdAt: 1000,
      updatedAt: 1000,
      revision: 0,
      contentHash: '',
    };

    // Online debounce save (default 250 ms)
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    manager.schedulePageSave(page);
    expect(states[states.length - 1]).toBe('saving');
    expect(localStorage.getItem(PENDING_SYNC_STORAGE_KEY)).toBe('1');
    expect(manager.hasPendingSave()).toBe(true);

    // Wait past the 250 ms debounce window
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(states[states.length - 1]).toBe('saved_local');
    expect(manager.hasPendingSave()).toBe(false);

    // Offline immediate flush
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    manager.schedulePageSave({
      ...page,
      content: 'Çevrimdışı içerik',
      updatedAt: 2000,
    });
    expect(states[states.length - 1]).toBe('saving');

    await manager.flush();
    expect(states[states.length - 1]).toBe('offline_saved');

    const stored = await storage.getPage('sm-page-1');
    expect(stored?.content).toBe('Çevrimdışı içerik');

    // Visibilitychange hidden triggers flush
    const unbind = manager.bindLifecycleListeners();
    manager.schedulePageSave({
      ...page,
      content: 'Gizlenirken kaydedilen içerik',
      updatedAt: 3000,
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await manager.flush();

    const storedAfterHide = await storage.getPage('sm-page-1');
    expect(storedAfterHide?.content).toBe('Gizlenirken kaydedilen içerik');
    unbind();
  });

  it('derives titles cleanly and imports markdown losslessly', async () => {
    expect(deriveTitleFromMarkdown('# Finansal Yönetim\n\nMetin', 'dosya.md')).toBe(
      'Finansal Yönetim',
    );
    expect(
      deriveTitleFromMarkdown('```bash\n# kod içi yorum\n```\nDüz paragraf', 'Makro İktisat [12].md'),
    ).toBe('Makro İktisat [12]');

    const raw =
      '# Test Başlığı\r\n\r\n$$\\text{Oran} = 0{,}20 = \\%20$$\r\n\r\nSatır sonu korunmalı.\r\n';
    const file = new File([raw], 'test.md', { type: 'text/markdown' });
    const imported = await importMarkdownFile(file);
    expect(imported.title).toBe('Test Başlığı');
    expect(imported.content).toBe(raw);
  });
});
