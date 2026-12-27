import {
  DEFAULT_SYNC_CONFIG,
  DEFAULT_THEME_SETTINGS,
  DEVICE_ID_STORAGE_KEY,
  DIRTY_BUFFER_STORAGE_KEY,
  createStarterSeed,
} from '../constants/presets';
import type { StorageService } from '../types/contracts';
import type {
  DirtyBufferEntry,
  Notebook,
  Page,
  Section,
  SyncConfig,
  ThemeSettings,
} from '../types/models';

const DB_NAME = 'defterim-db';
const DB_VERSION = 1;

const STORE_NOTEBOOKS = 'notebooks';
const STORE_SECTIONS = 'sections';
const STORE_PAGES = 'pages';
const STORE_META = 'meta';

const META_THEME_KEY = 'themeSettings';
const META_SYNC_CONFIG_KEY = 'syncConfig';
const META_STARTER_SEEDED_KEY = 'starterSeeded';

interface MetaRecord<T = unknown> {
  key: string;
  value: T;
}

const textEncoder = new TextEncoder();

/**
 * Deterministic 64-bit FNV-1a hex hash of exact UTF-8 content.
 */
export function computeContentHash(content: string): string {
  const bytes = textEncoder.encode(content);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, '0');
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return null;
}

function readDirtyBufferMapFromLocalStorage(): Record<string, DirtyBufferEntry> {
  const ls = getSafeLocalStorage();
  if (!ls) return {};
  try {
    const raw = ls.getItem(DIRTY_BUFFER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, DirtyBufferEntry>;
    }
  } catch {
    // Ignore malformed JSON or storage errors
  }
  return {};
}

function writeDirtyBufferMapToLocalStorage(map: Record<string, DirtyBufferEntry>): void {
  const ls = getSafeLocalStorage();
  if (!ls) return;
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      ls.removeItem(DIRTY_BUFFER_STORAGE_KEY);
    } else {
      ls.setItem(DIRTY_BUFFER_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Swallow QuotaExceededError or security errors so typing never crashes
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB istek hatası'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB işlem hatası'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB işlem iptal edildi'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB bu ortamda desteklenmiyor.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_NOTEBOOKS)) {
        const notebooks = db.createObjectStore(STORE_NOTEBOOKS, { keyPath: 'id' });
        notebooks.createIndex('order', 'order', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_SECTIONS)) {
        const sections = db.createObjectStore(STORE_SECTIONS, { keyPath: 'id' });
        sections.createIndex('notebookId', 'notebookId', { unique: false });
        sections.createIndex('order', 'order', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_PAGES)) {
        const pages = db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
        pages.createIndex('sectionId', 'sectionId', { unique: false });
        pages.createIndex('updatedAt', 'updatedAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB açılamadı.'));
  });
}

export function getOrCreateDeviceId(): string {
  const ls = getSafeLocalStorage();
  if (ls) {
    try {
      const existing = ls.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && existing.trim().length > 0) {
        return existing;
      }
    } catch {
      // Ignore
    }
  }

  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  if (ls) {
    try {
      ls.setItem(DEVICE_ID_STORAGE_KEY, generated);
    } catch {
      // Ignore
    }
  }
  return generated;
}

class DefterimIndexedDbStorage implements StorageService {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private memoryDirtyBuffers = new Map<string, DirtyBufferEntry>();
  private pendingWrites = new Set<Promise<unknown>>();

  private getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase().then((db) => {
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
          this.initialized = false;
        };
        db.onclose = () => {
          this.dbPromise = null;
          this.initialized = false;
        };
        return db;
      });
    }
    return this.dbPromise;
  }

  private trackWrite<T>(promise: Promise<T>): Promise<T> {
    this.pendingWrites.add(promise);
    const cleanup = () => {
      this.pendingWrites.delete(promise);
    };
    promise.then(cleanup, cleanup);
    return promise;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      await this.getDb();
      this.syncMemoryFromLocalStorage();
      await this.replayDirtyBuffers();
      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private syncMemoryFromLocalStorage(): void {
    const stored = readDirtyBufferMapFromLocalStorage();
    for (const [pageId, entry] of Object.entries(stored)) {
      const existing = this.memoryDirtyBuffers.get(pageId);
      if (!existing || entry.updatedAt >= existing.updatedAt) {
        this.memoryDirtyBuffers.set(pageId, entry);
      }
    }
  }

  private clearDirtyBufferEntry(pageId: string, expectedContentHash?: string): void {
    if (expectedContentHash !== undefined) {
      const memEntry = this.memoryDirtyBuffers.get(pageId);
      if (memEntry && memEntry.contentHash === expectedContentHash) {
        this.memoryDirtyBuffers.delete(pageId);
      }
      const current = readDirtyBufferMapFromLocalStorage();
      const storedEntry = current[pageId];
      if (storedEntry && storedEntry.contentHash === expectedContentHash) {
        delete current[pageId];
        writeDirtyBufferMapToLocalStorage(current);
      }
      return;
    }

    this.memoryDirtyBuffers.delete(pageId);
    const current = readDirtyBufferMapFromLocalStorage();
    if (pageId in current) {
      delete current[pageId];
      writeDirtyBufferMapToLocalStorage(current);
    }
  }

  private async ensureInitialized(): Promise<IDBDatabase> {
    if (!this.initialized && !this.initPromise) {
      await this.init();
    } else if (this.initPromise) {
      await this.initPromise;
    }
    return this.getDb();
  }

  async getNotebooks(includeDeleted = false): Promise<Notebook[]> {
    const db = await this.ensureInitialized();
    const tx = db.transaction(STORE_NOTEBOOKS, 'readonly');
    const items = await requestToPromise(tx.objectStore(STORE_NOTEBOOKS).getAll() as IDBRequest<Notebook[]>);
    await transactionDone(tx);

    return items
      .filter((item) => includeDeleted || !item.deletedAt)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  async saveNotebook(notebook: Notebook): Promise<Notebook> {
    const db = await this.ensureInitialized();
    return this.trackWrite(
      (async () => {
        const tx = db.transaction(STORE_NOTEBOOKS, 'readwrite');
        const store = tx.objectStore(STORE_NOTEBOOKS);
        const existing = await requestToPromise(store.get(notebook.id) as IDBRequest<Notebook | undefined>);
        const next: Notebook = {
          ...notebook,
          revision: Math.max(existing?.revision ?? 0, notebook.revision ?? 0) + 1,
        };
        store.put(next);
        await transactionDone(tx);
        return next;
      })(),
    );
  }

  async deleteNotebook(notebookId: string): Promise<void> {
    const db = await this.ensureInitialized();
    const now = Date.now();
    await this.trackWrite(
      (async () => {
        const tx = db.transaction([STORE_NOTEBOOKS, STORE_SECTIONS, STORE_PAGES], 'readwrite');
        const nbStore = tx.objectStore(STORE_NOTEBOOKS);
        const secStore = tx.objectStore(STORE_SECTIONS);
        const pageStore = tx.objectStore(STORE_PAGES);

        const nb = await requestToPromise(nbStore.get(notebookId) as IDBRequest<Notebook | undefined>);
        if (nb && !nb.deletedAt) {
          nbStore.put({
            ...nb,
            deletedAt: now,
            updatedAt: now,
            revision: (nb.revision ?? 0) + 1,
          });
        }

        const allSections = await requestToPromise(secStore.getAll() as IDBRequest<Section[]>);
        const affectedSectionIds = new Set<string>();
        for (const sec of allSections) {
          if (sec.notebookId === notebookId) {
            affectedSectionIds.add(sec.id);
            if (!sec.deletedAt) {
              secStore.put({
                ...sec,
                deletedAt: now,
                updatedAt: now,
                revision: (sec.revision ?? 0) + 1,
              });
            }
          }
        }

        if (affectedSectionIds.size > 0) {
          const allPages = await requestToPromise(pageStore.getAll() as IDBRequest<Page[]>);
          for (const page of allPages) {
            if (affectedSectionIds.has(page.sectionId) && !page.deletedAt) {
              pageStore.put({
                ...page,
                deletedAt: now,
                updatedAt: now,
                revision: (page.revision ?? 0) + 1,
              });
              this.clearDirtyBufferEntry(page.id);
            }
          }
        }

        await transactionDone(tx);
      })(),
    );
  }

  async getSections(notebookId?: string, includeDeleted = false): Promise<Section[]> {
    const db = await this.ensureInitialized();
    const tx = db.transaction(STORE_SECTIONS, 'readonly');
    const items = await requestToPromise(tx.objectStore(STORE_SECTIONS).getAll() as IDBRequest<Section[]>);
    await transactionDone(tx);

    return items
      .filter((item) => {
        if (!includeDeleted && item.deletedAt) return false;
        if (notebookId !== undefined && item.notebookId !== notebookId) return false;
        return true;
      })
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  async saveSection(section: Section): Promise<Section> {
    const db = await this.ensureInitialized();
    return this.trackWrite(
      (async () => {
        const tx = db.transaction(STORE_SECTIONS, 'readwrite');
        const store = tx.objectStore(STORE_SECTIONS);
        const existing = await requestToPromise(store.get(section.id) as IDBRequest<Section | undefined>);
        const next: Section = {
          ...section,
          revision: Math.max(existing?.revision ?? 0, section.revision ?? 0) + 1,
        };
        store.put(next);
        await transactionDone(tx);
        return next;
      })(),
    );
  }

  async deleteSection(sectionId: string): Promise<void> {
    const db = await this.ensureInitialized();
    const now = Date.now();
    await this.trackWrite(
      (async () => {
        const tx = db.transaction([STORE_SECTIONS, STORE_PAGES], 'readwrite');
        const secStore = tx.objectStore(STORE_SECTIONS);
        const pageStore = tx.objectStore(STORE_PAGES);

        const sec = await requestToPromise(secStore.get(sectionId) as IDBRequest<Section | undefined>);
        if (sec && !sec.deletedAt) {
          secStore.put({
            ...sec,
            deletedAt: now,
            updatedAt: now,
            revision: (sec.revision ?? 0) + 1,
          });
        }

        const allPages = await requestToPromise(pageStore.getAll() as IDBRequest<Page[]>);
        for (const page of allPages) {
          if (page.sectionId === sectionId && !page.deletedAt) {
            pageStore.put({
              ...page,
              deletedAt: now,
              updatedAt: now,
              revision: (page.revision ?? 0) + 1,
            });
            this.clearDirtyBufferEntry(page.id);
          }
        }

        await transactionDone(tx);
      })(),
    );
  }

  async getPages(sectionId?: string, includeDeleted = false): Promise<Page[]> {
    const db = await this.ensureInitialized();
    const tx = db.transaction(STORE_PAGES, 'readonly');
    const items = await requestToPromise(tx.objectStore(STORE_PAGES).getAll() as IDBRequest<Page[]>);
    await transactionDone(tx);

    return items
      .filter((item) => {
        if (!includeDeleted && item.deletedAt) return false;
        if (sectionId !== undefined && item.sectionId !== sectionId) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return a.order - b.order || b.updatedAt - a.updatedAt;
      });
  }

  async getPage(pageId: string): Promise<Page | null> {
    const db = await this.ensureInitialized();
    const tx = db.transaction(STORE_PAGES, 'readonly');
    const item = await requestToPromise(tx.objectStore(STORE_PAGES).get(pageId) as IDBRequest<Page | undefined>);
    await transactionDone(tx);
    return item ?? null;
  }

  async savePage(page: Page): Promise<Page> {
    const db = await this.ensureInitialized();
    return this.savePageWithDb(db, page);
  }

  private async savePageWithDb(db: IDBDatabase, page: Page): Promise<Page> {
    return this.trackWrite(
      (async () => {
        const tx = db.transaction(STORE_PAGES, 'readwrite');
        const store = tx.objectStore(STORE_PAGES);
        const existing = await requestToPromise(store.get(page.id) as IDBRequest<Page | undefined>);
        const next: Page = {
          ...page,
          contentHash: computeContentHash(page.content),
          revision: Math.max(existing?.revision ?? 0, page.revision ?? 0) + 1,
        };
        store.put(next);
        await transactionDone(tx);
        this.clearDirtyBufferEntry(next.id, next.contentHash);
        return next;
      })(),
    );
  }

  async deletePage(pageId: string): Promise<void> {
    const db = await this.ensureInitialized();
    const now = Date.now();
    await this.trackWrite(
      (async () => {
        const tx = db.transaction(STORE_PAGES, 'readwrite');
        const store = tx.objectStore(STORE_PAGES);
        const page = await requestToPromise(store.get(pageId) as IDBRequest<Page | undefined>);
        if (page && !page.deletedAt) {
          store.put({
            ...page,
            deletedAt: now,
            updatedAt: now,
            revision: (page.revision ?? 0) + 1,
          });
        }
        await transactionDone(tx);
        this.clearDirtyBufferEntry(pageId);
      })(),
    );
  }

  async searchPages(query: string): Promise<Page[]> {
    const trimmed = query.trim();
    const pages = await this.getPages(undefined, false);
    if (!trimmed) {
      return pages;
    }

    const needle = trimmed.toLocaleLowerCase('tr-TR');
    return pages.filter((page) => {
      const titleMatch = page.title.toLocaleLowerCase('tr-TR').includes(needle);
      if (titleMatch) return true;
      return page.content.toLocaleLowerCase('tr-TR').includes(needle);
    });
  }

  private async getMeta<T>(key: string): Promise<T | undefined> {
    const db = await this.ensureInitialized();
    const tx = db.transaction(STORE_META, 'readonly');
    const record = await requestToPromise(tx.objectStore(STORE_META).get(key) as IDBRequest<MetaRecord<T> | undefined>);
    await transactionDone(tx);
    return record?.value;
  }

  private async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await this.ensureInitialized();
    await this.trackWrite(
      (async () => {
        const tx = db.transaction(STORE_META, 'readwrite');
        tx.objectStore(STORE_META).put({ key, value } satisfies MetaRecord<T>);
        await transactionDone(tx);
      })(),
    );
  }

  async getThemeSettings(): Promise<ThemeSettings> {
    const stored = await this.getMeta<ThemeSettings>(META_THEME_KEY);
    if (!stored) {
      return { ...DEFAULT_THEME_SETTINGS };
    }
    return {
      ...DEFAULT_THEME_SETTINGS,
      ...stored,
    };
  }

  async saveThemeSettings(theme: ThemeSettings): Promise<ThemeSettings> {
    const existing = await this.getMeta<ThemeSettings>(META_THEME_KEY);
    const next: ThemeSettings = {
      ...DEFAULT_THEME_SETTINGS,
      ...theme,
      revision: Math.max(existing?.revision ?? 0, theme.revision ?? 0) + 1,
    };
    await this.setMeta(META_THEME_KEY, next);
    return next;
  }

  async getSyncConfig(): Promise<SyncConfig> {
    const stored = await this.getMeta<SyncConfig>(META_SYNC_CONFIG_KEY);
    if (!stored) {
      return {
        ...DEFAULT_SYNC_CONFIG,
        lastSyncedHashes: {},
      };
    }
    return {
      ...DEFAULT_SYNC_CONFIG,
      ...stored,
      lastSyncedHashes: { ...(stored.lastSyncedHashes ?? {}) },
    };
  }

  async saveSyncConfig(config: SyncConfig): Promise<SyncConfig> {
    const next: SyncConfig = {
      ...DEFAULT_SYNC_CONFIG,
      ...config,
      lastSyncedHashes: { ...(config.lastSyncedHashes ?? {}) },
    };
    await this.setMeta(META_SYNC_CONFIG_KEY, next);
    return next;
  }

  recordDirtyBuffer(page: Page): void {
    const entry: DirtyBufferEntry = {
      pageId: page.id,
      sectionId: page.sectionId,
      title: page.title,
      content: page.content,
      backgroundColor: page.backgroundColor,
      updatedAt: page.updatedAt || Date.now(),
      contentHash: computeContentHash(page.content),
    };

    this.memoryDirtyBuffers.set(page.id, entry);

    try {
      const current = readDirtyBufferMapFromLocalStorage();
      current[page.id] = entry;
      writeDirtyBufferMapToLocalStorage(current);
    } catch {
      // Never throw on QuotaExceededError or localStorage unavailability
    }
  }

  getDirtyBufferCount(): number {
    const stored = readDirtyBufferMapFromLocalStorage();
    const mergedKeys = new Set<string>([
      ...this.memoryDirtyBuffers.keys(),
      ...Object.keys(stored),
    ]);
    return mergedKeys.size;
  }

  async replayDirtyBuffers(): Promise<number> {
    const db = await this.getDb();
    this.syncMemoryFromLocalStorage();

    if (this.memoryDirtyBuffers.size === 0) {
      return 0;
    }

    const entries = Array.from(this.memoryDirtyBuffers.values());
    let replayed = 0;

    for (const entry of entries) {
      const txRead = db.transaction(STORE_PAGES, 'readonly');
      const existing = await requestToPromise(
        txRead.objectStore(STORE_PAGES).get(entry.pageId) as IDBRequest<Page | undefined>,
      );
      await transactionDone(txRead);

      if (existing?.deletedAt && existing.updatedAt > entry.updatedAt) {
        this.clearDirtyBufferEntry(entry.pageId);
        continue;
      }

      if (existing && existing.updatedAt > entry.updatedAt && existing.contentHash === entry.contentHash) {
        this.clearDirtyBufferEntry(entry.pageId);
        continue;
      }

      const pageToSave: Page = existing
        ? {
            ...existing,
            sectionId: entry.sectionId || existing.sectionId,
            title: entry.title,
            content: entry.content,
            backgroundColor: entry.backgroundColor,
            updatedAt: Math.max(existing.updatedAt, entry.updatedAt),
            deletedAt: undefined,
          }
        : {
            id: entry.pageId,
            sectionId: entry.sectionId,
            title: entry.title,
            content: entry.content,
            backgroundColor: entry.backgroundColor,
            pinned: false,
            order: 0,
            createdAt: entry.updatedAt,
            updatedAt: entry.updatedAt,
            revision: 0,
            contentHash: entry.contentHash,
          };

      await this.savePageWithDb(db, pageToSave);
      replayed += 1;
    }

    return replayed;
  }

  async flush(): Promise<void> {
    if (this.pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingWrites));
    }
    await this.replayDirtyBuffers();
    if (this.pendingWrites.size > 0) {
      await Promise.allSettled(Array.from(this.pendingWrites));
    }
  }

  async clearWorkspaceData(): Promise<void> {
    await this.flush();
    this.memoryDirtyBuffers.clear();
    const ls = getSafeLocalStorage();
    if (ls) {
      try {
        ls.removeItem(DIRTY_BUFFER_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    const db = await this.getDb();
    const tx = db.transaction([STORE_NOTEBOOKS, STORE_SECTIONS, STORE_PAGES], 'readwrite');
    tx.objectStore(STORE_NOTEBOOKS).clear();
    tx.objectStore(STORE_SECTIONS).clear();
    tx.objectStore(STORE_PAGES).clear();
    await transactionDone(tx);
  }

  async hasStarterSeedMarker(): Promise<boolean> {
    const val = await this.getMeta<boolean>(META_STARTER_SEEDED_KEY);
    return val === true;
  }

  async markStarterSeeded(): Promise<void> {
    await this.setMeta(META_STARTER_SEEDED_KEY, true);
  }
}

export function createDefterimStorage(): StorageService {
  return new DefterimIndexedDbStorage();
}

export async function ensureStarterSeed(storage: StorageService): Promise<void> {
  await storage.init();

  if (storage instanceof DefterimIndexedDbStorage) {
    const alreadySeeded = await storage.hasStarterSeedMarker();
    if (alreadySeeded) {
      return;
    }
  }

  const allNotebooks = await storage.getNotebooks(true);
  if (allNotebooks.length > 0) {
    if (storage instanceof DefterimIndexedDbStorage) {
      await storage.markStarterSeeded();
    }
    return;
  }

  const seed = createStarterSeed();
  await storage.saveNotebook(seed.notebook);
  await storage.saveSection(seed.section);
  await storage.savePage(seed.page);

  if (storage instanceof DefterimIndexedDbStorage) {
    await storage.markStarterSeeded();
  }
}
