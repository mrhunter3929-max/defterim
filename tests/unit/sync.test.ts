import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_SYNC_STORAGE_KEY } from '../../src/constants/presets';
import { computeContentHash, createDefterimStorage } from '../../src/storage/db';
import { GitHubGistProvider } from '../../src/sync/githubGistProvider';
import { HttpSyncProvider } from '../../src/sync/httpSyncProvider';
import { createSyncService } from '../../src/sync/syncEngine';
import type { Notebook, Page, Section, SyncConfig, SyncVault } from '../../src/types/models';

function deleteDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase('defterim-db');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function makeBaseData(now = 1000) {
  const notebook: Notebook = {
    id: 'nb-sync',
    title: 'Eşitleme Defteri',
    color: '#7719AA',
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
  const section: Section = {
    id: 'sec-sync',
    notebookId: notebook.id,
    title: 'Bölüm 1',
    color: '#1D6FD8',
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
  const page: Page = {
    id: 'page-sync-1',
    sectionId: section.id,
    title: 'Ders Notu',
    content: 'Başlangıç metni',
    pinned: false,
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    contentHash: computeContentHash('Başlangıç metni'),
  };
  return { notebook, section, page };
}

describe('Cloud Sync Providers & 3-Way Sync Engine (Milestone 1)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await deleteDb();
  });

  it('pulls >1 MB GitHub Gist files via raw_url when truncated=true', async () => {
    const largeContent = 'Türkçe içerik $\\text{Hisse başına kazanç}$ '.repeat(35000); // > 1.4 MB
    expect(new TextEncoder().encode(largeContent).byteLength).toBeGreaterThan(1_000_000);

    const { notebook, section, page } = makeBaseData();
    const remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'remote-dev',
      exportedAt: 2000,
      vaultRevision: 3,
      notebooks: [notebook],
      sections: [section],
      pages: [{ ...page, content: largeContent, contentHash: computeContentHash(largeContent) }],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 2000,
        revision: 1,
      },
    };

    const rawUrl = 'https://gist.githubusercontent.com/user/gist123/raw/defterim-vault.json';
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://api.github.com/gists/gist-123') {
        return new Response(
          JSON.stringify({
            id: 'gist-123',
            updated_at: '2026-12-26T12:00:00Z',
            files: {
              'defterim-vault.json': {
                filename: 'defterim-vault.json',
                truncated: true,
                content: '{"truncated": true',
                raw_url: rawUrl,
              },
            },
          }),
          { status: 200, headers: { ETag: '"etag-1"' } },
        );
      }
      if (url === rawUrl) {
        return new Response(JSON.stringify(remoteVault), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    });

    const provider = new GitHubGistProvider({
      token: 'ghp_secret_token_never_leak',
      gistId: 'gist-123',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const pulled = await provider.pull();
    expect(pulled.vault).not.toBeNull();
    expect(pulled.vault?.pages[0].content).toBe(largeContent);
    expect(pulled.etag).toBe('"etag-1"');
    expect(fetchMock).toHaveBeenCalledWith(rawUrl, expect.objectContaining({ method: 'GET' }));
  });

  it('pushes v2 gzip-compressed per-page files to GitHub Gist and reassembles on pull without secrets', async () => {
    const hugeContent = 'Makro İktisat $\\text{Oran} = 0{,}20 = \\%20$ '.repeat(30000); // > 1.2 MB
    const { notebook, section, page } = makeBaseData();
    const vaultToPush: SyncVault & { githubToken?: string; httpAuthToken?: string } = {
      schemaVersion: 1,
      deviceId: 'dev-1',
      exportedAt: 5000,
      vaultRevision: 2,
      vaultEpoch: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [{ ...page, content: hugeContent, contentHash: computeContentHash(hugeContent) }],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 5000,
        revision: 1,
      },
      githubToken: 'ghp_SHOULD_BE_STRIPPED',
      httpAuthToken: 'bearer_SHOULD_BE_STRIPPED',
    };

    let storedFiles: Record<string, { content: string }> = {};

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://api.github.com/gists' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          public: boolean;
          files: Record<string, { content: string }>;
        };
        expect(body.public).toBe(false);
        storedFiles = body.files;

        // Verify no token ever appears in pushed files
        const allSerialized = JSON.stringify(storedFiles);
        expect(allSerialized).not.toContain('ghp_SHOULD_BE_STRIPPED');
        expect(allSerialized).not.toContain('bearer_SHOULD_BE_STRIPPED');
        expect(allSerialized).not.toContain('ghp_real_token');

        return new Response(
          JSON.stringify({ id: 'created-gist-99', files: storedFiles }),
          { status: 201, headers: { ETag: '"etag-v2"' } },
        );
      }
      if (url === 'https://api.github.com/gists/created-gist-99' && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'created-gist-99',
            files: storedFiles,
          }),
          { status: 200, headers: { ETag: '"etag-v2"' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const provider = new GitHubGistProvider({
      token: 'ghp_real_token',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const pushRes = await provider.push(vaultToPush);
    expect(pushRes.remoteId).toBe('created-gist-99');
    expect(storedFiles['defterim-index.json']).toBeDefined();
    expect(storedFiles[`defterim-page-${page.id}.json`]).toBeDefined();

    const parsedIndex = JSON.parse(storedFiles['defterim-index.json'].content) as {
      formatVersion: number;
      vaultEpoch: number;
    };
    expect(parsedIndex.formatVersion).toBe(2);
    expect(parsedIndex.vaultEpoch).toBe(2);

    // Every single file must stay well under 850 KB (gzipped 1.2 MB repeating text is tiny!)
    const encoder = new TextEncoder();
    for (const [name, file] of Object.entries(storedFiles)) {
      expect(encoder.encode(file.content).byteLength).toBeLessThan(850 * 1024);
      expect(name).toBeTruthy();
    }

    const pullRes = await provider.pull();
    expect(pullRes.vault?.pages[0].content).toBe(hugeContent);
    expect(pullRes.vault?.vaultEpoch).toBe(2);
  });

  it('fast-forwards remote-only changes and creates Çakışma Kopyası on concurrent edits', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    const savedPage = await storage.savePage(page);

    const baseHash = computeContentHash(page.content);
    const syncConfig: SyncConfig = {
      provider: 'http-sync',
      httpEndpoint: 'https://sync.example.test/vault',
      httpAuthToken: 'super-secret-http-token',
      autoSyncIntervalMs: 60000,
      lastSyncedRevision: 1,
      lastSyncedHashes: {
        [page.id]: baseHash,
      },
      lastEtag: '"v1"',
    };
    await storage.saveSyncConfig(syncConfig);

    // Server state starts with remote-only edit (local still matches baseHash)
    let remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'other-device',
      exportedAt: 2000,
      vaultRevision: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [
        {
          ...savedPage,
          content: 'Uzak cihazdan güncellenmiş metin',
          updatedAt: 2000,
          revision: 2,
          contentHash: computeContentHash('Uzak cihazdan güncellenmiş metin'),
        },
      ],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };
    let currentEtag = '"v2"';
    let lastPutBody = '';

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify({ vault: remoteVault, etag: currentEtag }), {
          status: 200,
          headers: { ETag: currentEtag },
        });
      }
      if (init?.method === 'PUT') {
        const headers = init.headers as Record<string, string>;
        expect(headers.Authorization).toBe('Bearer super-secret-http-token');
        lastPutBody = String(init.body);
        expect(lastPutBody).not.toContain('super-secret-http-token');
        remoteVault = JSON.parse(lastPutBody) as SyncVault;
        currentEtag = '"v3"';
        return new Response(JSON.stringify({ remoteId: 'ok', etag: currentEtag }), {
          status: 200,
          headers: { ETag: currentEtag },
        });
      }
      return new Response('Method Not Allowed', { status: 405 });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    // 1) Remote-only change -> clean fast-forward, zero conflict copies!
    localStorage.setItem(PENDING_SYNC_STORAGE_KEY, '1');
    const res1 = await syncService.syncNow('manual');
    expect(res1.conflicts).toHaveLength(0);
    expect(res1.pulled).toBe(1);
    expect(localStorage.getItem(PENDING_SYNC_STORAGE_KEY)).toBeNull();

    const pagesAfterFf = await storage.getPages();
    expect(pagesAfterFf).toHaveLength(1);
    expect(pagesAfterFf[0].content).toBe('Uzak cihazdan güncellenmiş metin');

    // 2) Now BOTH local and remote edit concurrently with different content
    await storage.savePage({
      ...pagesAfterFf[0],
      content: 'Yerel eşzamanlı düzenleme (daha eski)',
      updatedAt: 3000,
    });

    remoteVault = {
      ...remoteVault,
      vaultRevision: 3,
      pages: [
        {
          ...remoteVault.pages[0],
          content: 'Uzak eşzamanlı düzenleme (daha yeni)',
          updatedAt: 4000,
          contentHash: computeContentHash('Uzak eşzamanlı düzenleme (daha yeni)'),
        },
      ],
    };

    const res2 = await syncService.syncNow('manual');
    expect(res2.conflicts).toHaveLength(1);
    expect(res2.conflicts[0].conflictCopyTitle).toMatch(
      /^Ders Notu \(Çakışma Kopyası - \d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/,
    );

    const pagesAfterConflict = await storage.getPages();
    expect(pagesAfterConflict).toHaveLength(2);
    const mainPage = pagesAfterConflict.find((p) => p.id === page.id);
    const copyPage = pagesAfterConflict.find((p) => p.id === res2.conflicts[0].conflictCopyId);

    expect(mainPage?.content).toBe('Uzak eşzamanlı düzenleme (daha yeni)');
    expect(copyPage?.content).toBe('Yerel eşzamanlı düzenleme (daha eski)');
    expect(copyPage?.sectionId).toBe(section.id);
  });

  it('propagates tombstone deletions and never exports auth tokens', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    const savedPage = await storage.savePage(page);

    await storage.saveSyncConfig({
      provider: 'http-sync',
      httpEndpoint: 'https://sync.example.test/vault',
      httpAuthToken: 'token-must-never-export',
      githubToken: 'ghp-must-never-export',
      autoSyncIntervalMs: 60000,
      lastSyncedRevision: 1,
      lastSyncedHashes: {
        [page.id]: computeContentHash(page.content),
      },
    });

    const exportedJson = await storage.getSyncConfig().then(() =>
      createSyncService(storage).exportVaultJson(),
    );
    expect(exportedJson).not.toContain('token-must-never-export');
    expect(exportedJson).not.toContain('ghp-must-never-export');

    // Remote sends tombstone deletion for page-sync-1
    const remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'other-device',
      exportedAt: 5000,
      vaultRevision: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [
        {
          ...savedPage,
          deletedAt: 4500,
          updatedAt: 4500,
        },
      ],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'GET') {
        return new Response(JSON.stringify(remoteVault), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    await syncService.syncNow('manual');

    // Deleted page must not show up in active pages or search
    expect(await storage.getPages()).toHaveLength(0);
    expect(await storage.searchPages('Başlangıç')).toHaveLength(0);

    // Still exists with deletedAt tombstone so it does not resurrect
    const allWithDeleted = await storage.getPages(undefined, true);
    expect(allWithDeleted).toHaveLength(1);
    expect(allWithDeleted[0].deletedAt).toBe(4500);
  });

  it('HttpSyncProvider forwards If-Match header and surfaces 412 conflict errors', async () => {
    const { notebook, section, page } = makeBaseData();
    const vault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'dev',
      exportedAt: 1000,
      vaultRevision: 1,
      notebooks: [notebook],
      sections: [section],
      pages: [page],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['If-Match']).toBe('"old-etag"');
      return new Response('Precondition Failed', { status: 412 });
    });

    const provider = new HttpSyncProvider({
      endpoint: 'https://sync.example.test/vault',
      authToken: 'secret',
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await expect(provider.push(vault, '"old-etag"')).rejects.toThrow(/ETag/i);
  });

  it('replaceLocalFromCloud wipes old local pages/conflicts and keeps only active cloud notes', async () => {
    const storage = createDefterimStorage();
    await storage.init();

    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    await storage.savePage({
      ...page,
      id: 'old-local-page',
      title: 'Eski Not',
      content: 'Bu eski not silinmeli',
    });
    await storage.savePage({
      ...page,
      id: 'old-conflict-copy',
      title: 'Çakışma Kopyası',
      content: 'Eski çakışma',
    });

    await storage.saveSyncConfig({
      provider: 'http-sync',
      httpEndpoint: 'https://sync.example.test/vault',
      httpAuthToken: 'token',
      autoSyncIntervalMs: 0,
      lastSyncedRevision: 1,
      lastSyncedHashes: { 'old-local-page': 'abc' },
    });

    const freshPage = {
      ...page,
      id: 'fresh-cloud-page',
      title: 'En Yeni Not',
      content: 'Sadece bu kalmalı',
      updatedAt: 5000,
      revision: 3,
      contentHash: computeContentHash('Sadece bu kalmalı'),
    };
    const deletedCloudPage = {
      ...page,
      id: 'tombstoned-cloud-page',
      title: 'Silinmiş Bulut Notu',
      deletedAt: 4000,
    };

    const remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'cloud',
      exportedAt: 5000,
      vaultRevision: 18,
      notebooks: [notebook],
      sections: [section],
      pages: [freshPage, deletedCloudPage],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ vault: remoteVault, etag: '"v18"' }), {
        status: 200,
        headers: { ETag: '"v18"' },
      });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const res = await syncService.replaceLocalFromCloud!();
    expect(res.pulled).toBe(1);
    expect(res.conflicts).toHaveLength(0);

    const remainingAll = await storage.getPages(undefined, true);
    expect(remainingAll).toHaveLength(1);
    expect(remainingAll[0].id).toBe('fresh-cloud-page');
    expect(remainingAll[0].content).toBe('Sadece bu kalmalı');

    const cfg = await storage.getSyncConfig();
    expect(cfg.lastSyncedRevision).toBe(18);
    expect(Object.keys(cfg.lastSyncedHashes ?? {})).toEqual(['fresh-cloud-page']);
  });

  it('delta pushes only the edited page file on GitHub Gist PATCH', async () => {
    const { notebook, section, page } = makeBaseData(1000);
    const page2: Page = {
      ...page,
      id: 'page-sync-2',
      title: 'İkinci Not',
      content: 'Değişmeyen içerik',
      contentHash: computeContentHash('Değişmeyen içerik'),
    };
    const initialVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'dev-1',
      exportedAt: 1000,
      vaultRevision: 1,
      vaultEpoch: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [page, page2],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    const storedFiles: Record<string, { content: string }> = {};
    let lastPatchKeys: string[] = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          files: Record<string, { content: string }>;
        };
        Object.assign(storedFiles, body.files);
        return new Response(JSON.stringify({ id: 'gist-delta', files: storedFiles }), {
          status: 201,
          headers: { ETag: '"e1"' },
        });
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as {
          files: Record<string, { content: string } | null>;
        };
        lastPatchKeys = Object.keys(body.files);
        for (const [k, v] of Object.entries(body.files)) {
          if (v === null) delete storedFiles[k];
          else storedFiles[k] = v;
        }
        return new Response(JSON.stringify({ id: 'gist-delta', files: storedFiles }), {
          status: 200,
          headers: { ETag: '"e2"' },
        });
      }
      return new Response(JSON.stringify({ id: 'gist-delta', files: storedFiles }), {
        status: 200,
        headers: { ETag: '"e2"' },
      });
    });

    const provider = new GitHubGistProvider({
      token: 'ghp_test',
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    await provider.push(initialVault);

    const editedPage1: Page = {
      ...page,
      content: 'Güncellenmiş içerik',
      contentHash: computeContentHash('Güncellenmiş içerik'),
      updatedAt: 2000,
    };
    await provider.push({ ...initialVault, vaultRevision: 2, pages: [editedPage1, page2] });

    expect(lastPatchKeys).toContain('defterim-index.json');
    expect(lastPatchKeys).toContain(`defterim-page-${page.id}.json`);
    expect(lastPatchKeys).not.toContain(`defterim-page-${page2.id}.json`);

    const pulled = await provider.pull();
    expect(pulled.vault?.pages.find((p) => p.id === page.id)?.content).toBe('Güncellenmiş içerik');
    expect(pulled.vault?.pages.find((p) => p.id === page2.id)?.content).toBe('Değişmeyen içerik');
  });

  it('uses ETag 304 fast-path when there are no local changes', async () => {
    const storage = createDefterimStorage();
    await storage.init();
    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    await storage.savePage(page);

    await storage.saveSyncConfig({
      provider: 'github-gist',
      githubToken: 'ghp_test',
      gistId: 'gist-304',
      autoSyncIntervalMs: 0,
      lastSyncedRevision: 5,
      vaultEpoch: 2,
      lastEtag: '"etag-clean"',
      lastSyncedHashes: {
        [page.id]: computeContentHash(page.content),
      },
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(headers['If-None-Match']).toBe('"etag-clean"');
      return new Response(null, { status: 304 });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const res = await syncService.syncNow('auto');
    expect(res.pushed).toBe(0);
    expect(res.pulled).toBe(0);
    expect(res.conflicts).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('auto-replaces stale local notes when remote vaultEpoch is newer instead of pushing them back', async () => {
    const storage = createDefterimStorage();
    await storage.init();
    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    await storage.savePage({
      ...page,
      id: 'stale-old-page',
      title: 'Hortlamaması Gereken Eski Not',
      content: 'Eski içerik',
    });

    await storage.saveSyncConfig({
      provider: 'http-sync',
      httpEndpoint: 'https://sync.example.test/vault',
      httpAuthToken: 'tok',
      autoSyncIntervalMs: 0,
      lastSyncedRevision: 12,
      vaultEpoch: 0,
      lastSyncedHashes: { 'stale-old-page': computeContentHash('Eski içerik') },
    });

    const cleanPage: Page = {
      ...page,
      id: 'clean-v2-page',
      title: 'Temiz Not',
      content: 'Sadece bu kalmalı',
      contentHash: computeContentHash('Sadece bu kalmalı'),
      updatedAt: 9000,
    };
    const remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'cloud',
      exportedAt: 9000,
      vaultRevision: 19,
      vaultEpoch: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [cleanPage],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 9000,
        revision: 1,
      },
    };

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        throw new Error('Stale local notes must NEVER be pushed when remote vaultEpoch is newer!');
      }
      return new Response(JSON.stringify({ vault: remoteVault, etag: '"e-v2"' }), {
        status: 200,
        headers: { ETag: '"e-v2"' },
      });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const res = await syncService.syncNow('manual');
    expect(res.pushed).toBe(0);
    expect(res.pulled).toBe(1);
    const pagesAfter = await storage.getPages(undefined, true);
    expect(pagesAfter.map((p) => p.id)).toEqual(['clean-v2-page']);
    const cfgAfter = await storage.getSyncConfig();
    expect(cfgAfter.vaultEpoch).toBe(2);
  });

  it('aborts stalled fetch with a Turkish timeout error instead of hanging', async () => {
    vi.useFakeTimers();
    try {
      const stalledFetch = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('The operation was aborted.');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      );

      const provider = new GitHubGistProvider({
        token: 'ghp_test',
        gistId: 'gist-stall',
        fetchFn: stalledFetch as unknown as typeof fetch,
      });

      const pullPromise = provider.pull();
      const assertion = expect(pullPromise).rejects.toThrow(/zaman aşımına.*Buluttan indirme/i);
      await vi.advanceTimersByTimeAsync(46_000);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('splits large multi-page Gist push into <=250 KB batches with index committed last', async () => {
    const makeIncompressibleText = (seed: number, length: number): string => {
      let x = seed >>> 0;
      const chars: string[] = [];
      for (let i = 0; i < length; i += 1) {
        x = (x * 1664525 + 1013904223) >>> 0;
        chars.push(String.fromCharCode(33 + (x % 90)));
      }
      return chars.join('');
    };

    const { notebook, section, page } = makeBaseData(1000);
    const bigPages: Page[] = [1, 2, 3].map((n) => {
      const content = makeIncompressibleText(n * 12345, 110_000);
      return {
        ...page,
        id: `big-page-${n}`,
        title: `Büyük Not ${n}`,
        content,
        contentHash: computeContentHash(content),
      };
    });

    const bigVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'dev-batch',
      exportedAt: 3000,
      vaultRevision: 1,
      vaultEpoch: 2,
      notebooks: [notebook],
      sections: [section],
      pages: bigPages,
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    const storedFiles: Record<string, { content: string }> = {};
    const requestLog: Array<{ method: string; keys: string[] }> = [];

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'POST' || method === 'PATCH') {
        const body = JSON.parse(String(init?.body)) as {
          files: Record<string, { content: string } | null>;
        };
        requestLog.push({ method, keys: Object.keys(body.files) });
        for (const [k, v] of Object.entries(body.files)) {
          if (v === null) delete storedFiles[k];
          else storedFiles[k] = v;
        }
        return new Response(JSON.stringify({ id: 'gist-batched', files: storedFiles }), {
          status: method === 'POST' ? 201 : 200,
          headers: { ETag: '"etag-batched"' },
        });
      }
      return new Response(JSON.stringify({ id: 'gist-batched', files: storedFiles }), {
        status: 200,
        headers: { ETag: '"etag-batched"' },
      });
    });

    const provider = new GitHubGistProvider({
      token: 'ghp_test',
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const res = await provider.push(bigVault);
    expect(res.remoteId).toBe('gist-batched');
    expect(requestLog.length).toBeGreaterThanOrEqual(3);
    expect(requestLog[0].method).toBe('POST');
    expect(requestLog[requestLog.length - 1].method).toBe('PATCH');
    expect(requestLog[requestLog.length - 1].keys).toContain('defterim-index.json');
    expect(requestLog[0].keys).not.toContain('defterim-index.json');

    const pulled = await provider.pull();
    expect(pulled.vault?.pages).toHaveLength(3);
    expect(pulled.vault?.pages.find((p) => p.id === 'big-page-2')?.content).toBe(
      bigPages[1].content,
    );
  });

  it('remains compatible with legacy v1 chunked Gist vaults on pull', async () => {
    const { notebook, section, page } = makeBaseData(1000);
    const legacyVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'legacy-dev',
      exportedAt: 2000,
      vaultRevision: 18,
      notebooks: [notebook],
      sections: [section],
      pages: [page],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };
    const serialized = JSON.stringify(legacyVault);
    const mid = Math.floor(serialized.length / 2);
    const part0 = serialized.slice(0, mid);
    const part1 = serialized.slice(mid);

    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          id: 'legacy-gist',
          files: {
            'defterim-manifest.json': {
              content: JSON.stringify({
                version: 1,
                partCount: 2,
                exportedAt: 2000,
                totalBytes: serialized.length,
              }),
            },
            'defterim-vault.json': {
              content: JSON.stringify({ chunked: true, exportedAt: 2000 }),
            },
            'defterim-part-0.json': { content: part0 },
            'defterim-part-1.json': { content: part1 },
          },
        }),
        { status: 200, headers: { ETag: '"legacy-etag"' } },
      );
    });

    const provider = new GitHubGistProvider({
      token: 'ghp_test',
      gistId: 'legacy-gist',
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const pulled = await provider.pull();
    expect(pulled.vault?.vaultRevision).toBe(18);
    expect(pulled.vault?.pages[0].id).toBe(page.id);
    expect(pulled.vault?.pages[0].content).toBe(page.content);
  });

  it('never marks edits made during an in-flight push as synced and pushes them on follow-up', async () => {
    const storage = createDefterimStorage();
    await storage.init();
    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    const saved = await storage.savePage({ ...page, content: 'İlk sürüm' });

    await storage.saveSyncConfig({
      provider: 'http-sync',
      httpEndpoint: 'https://sync.example.test/vault',
      httpAuthToken: 'tok',
      autoSyncIntervalMs: 0,
      lastSyncedRevision: 1,
      vaultEpoch: 2,
      lastSyncedHashes: { [page.id]: computeContentHash('Eski bulut') },
    });

    let remoteVault: SyncVault = {
      schemaVersion: 1,
      deviceId: 'cloud',
      exportedAt: 1000,
      vaultRevision: 1,
      vaultEpoch: 2,
      notebooks: [notebook],
      sections: [section],
      pages: [{ ...saved, content: 'Eski bulut', contentHash: computeContentHash('Eski bulut') }],
      theme: {
        appBackgroundColor: '#FAF7F0',
        sidebarAccentColor: '#7719AA',
        fontSizePx: 16,
        lineWidthMode: 'comfortable',
        updatedAt: 1000,
        revision: 1,
      },
    };

    let putCount = 0;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'GET') {
        expect(init.cache).toBe('no-store');
        return new Response(JSON.stringify({ vault: remoteVault, etag: `"e-${putCount}"` }), {
          status: 200,
          headers: { ETag: `"e-${putCount}"` },
        });
      }
      if (init?.method === 'PUT') {
        putCount += 1;
        const sent = JSON.parse(String(init.body)) as SyncVault;
        // Simulate user pasting Lesson 10 WHILE the first PUT is in flight!
        if (putCount === 1) {
          await storage.savePage({
            ...saved,
            content: 'İlk sürüm + Ders 10 eklendi',
            updatedAt: 5000,
          });
        }
        remoteVault = sent;
        return new Response(JSON.stringify({ remoteId: 'ok', etag: `"e-${putCount}"` }), {
          status: 200,
          headers: { ETag: `"e-${putCount}"` },
        });
      }
      return new Response('Method Not Allowed', { status: 405 });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    await syncService.syncNow('manual');

    expect(putCount).toBe(2);
    expect(remoteVault.pages[0].content).toBe('İlk sürüm + Ders 10 eklendi');
    const cfgAfter = await storage.getSyncConfig();
    expect(cfgAfter.lastSyncedHashes[page.id]).toBe(
      computeContentHash('İlk sürüm + Ders 10 eklendi'),
    );
  });

  it('manual sync bypasses If-None-Match (304) and uses cache: no-store to self-heal stale hashes', async () => {
    const storage = createDefterimStorage();
    await storage.init();
    const { notebook, section, page } = makeBaseData(1000);
    await storage.saveNotebook(notebook);
    await storage.saveSection(section);
    const localWithLesson10 = await storage.savePage({
      ...page,
      content: 'Yerelde Ders 10 var',
      updatedAt: 5000,
    });

    // Poisoned lastSyncedHashes wrongly matches localWithLesson10
    await storage.saveSyncConfig({
      provider: 'github-gist',
      githubToken: 'ghp_test',
      gistId: 'gist-heal',
      autoSyncIntervalMs: 0,
      lastSyncedRevision: 28,
      vaultEpoch: 2,
      lastEtag: '"poisoned-etag"',
      lastSyncedHashes: { [page.id]: computeContentHash('Yerelde Ders 10 var') },
    });

    let remoteContent = 'Bulutta Ders 10 YOK';
    const remoteFiles: Record<string, { content: string }> = {
      'defterim-index.json': {
        content: JSON.stringify({
          formatVersion: 2,
          schemaVersion: 1,
          deviceId: 'cloud',
          exportedAt: 1000,
          vaultRevision: 28,
          vaultEpoch: 2,
          notebooks: [notebook],
          sections: [section],
          theme: {
            appBackgroundColor: '#FAF7F0',
            sidebarAccentColor: '#7719AA',
            fontSizePx: 16,
            lineWidthMode: 'comfortable',
            updatedAt: 1000,
            revision: 1,
          },
          pages: [
            {
              id: page.id,
              file: `defterim-page-${page.id}.json`,
              sig: 'old-sig',
              contentHash: computeContentHash(remoteContent),
              updatedAt: 1000,
            },
          ],
        }),
      },
      [`defterim-page-${page.id}.json`]: {
        content: JSON.stringify({
          ...localWithLesson10,
          content: remoteContent,
          contentHash: computeContentHash(remoteContent),
          updatedAt: 1000,
        }),
      },
    };

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        expect(headers['If-None-Match']).toBeUndefined();
        expect(init?.cache).toBe('no-store');
        return new Response(JSON.stringify({ id: 'gist-heal', files: remoteFiles }), {
          status: 200,
          headers: { ETag: '"live-etag"' },
        });
      }
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as {
          files: Record<string, { content: string }>;
        };
        Object.assign(remoteFiles, body.files);
        remoteContent = 'Yerelde Ders 10 var';
        return new Response(JSON.stringify({ id: 'gist-heal', files: remoteFiles }), {
          status: 200,
          headers: { ETag: '"healed-etag"' },
        });
      }
      return new Response('Not Found', { status: 404 });
    });

    const syncService = createSyncService(storage, {
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const res = await syncService.syncNow('manual');
    expect(res.pushed).toBeGreaterThanOrEqual(1);
    expect(remoteContent).toBe('Yerelde Ders 10 var');
  });
});
