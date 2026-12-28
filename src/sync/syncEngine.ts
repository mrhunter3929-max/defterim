import {
  DEVICE_ID_STORAGE_KEY,
  PENDING_SYNC_STORAGE_KEY,
} from '../constants/presets';
import { computeContentHash, getOrCreateDeviceId } from '../storage/db';
import type { StorageService, SyncService } from '../types/contracts';
import type {
  CloudSyncProvider,
  Notebook,
  Page,
  SaveState,
  Section,
  SyncConfig,
  SyncConflict,
  SyncResult,
  SyncVault,
  ThemeSettings,
} from '../types/models';
import { withTimeout } from './compression';
import { GitHubGistProvider, sanitizeVaultForSync } from './githubGistProvider';
import { HttpSyncProvider } from './httpSyncProvider';

const SYNC_WATCHDOG_TIMEOUT_MS = 90_000;
const SYNC_WATCHDOG_MESSAGE = 'Eşitleme 90 saniye içinde tamamlanamadı. Lütfen tekrar deneyin.';

export interface SyncServiceOptions {
  onStateChange?: (state: SaveState, detail?: string) => void;
  fetchFn?: typeof fetch;
}

const DELETED_HASH_MARKER = '__deleted__';

function formatConflictTimestamp(ts: number): string {
  const date = new Date(ts);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function effectiveHash(page: Page): string {
  if (page.deletedAt) {
    return DELETED_HASH_MARKER;
  }
  return computeContentHash(page.content);
}

function setPendingSyncFlag(pending: boolean): void {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      if (pending) {
        globalThis.localStorage.setItem(PENDING_SYNC_STORAGE_KEY, '1');
      } else {
        globalThis.localStorage.removeItem(PENDING_SYNC_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

function hasPendingSyncFlag(): boolean {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage.getItem(PENDING_SYNC_STORAGE_KEY) === '1';
    }
  } catch {
    // Ignore
  }
  return false;
}

function pageMetadataDiffers(a: Page, b: Page): boolean {
  return (
    a.title !== b.title ||
    a.sectionId !== b.sectionId ||
    a.backgroundColor !== b.backgroundColor ||
    a.pinned !== b.pinned ||
    a.order !== b.order
  );
}

function notebookDiffers(a: Notebook, b: Notebook): boolean {
  return (
    a.title !== b.title ||
    a.color !== b.color ||
    a.order !== b.order ||
    Boolean(a.deletedAt) !== Boolean(b.deletedAt)
  );
}

function sectionDiffers(a: Section, b: Section): boolean {
  return (
    a.notebookId !== b.notebookId ||
    a.title !== b.title ||
    a.color !== b.color ||
    a.order !== b.order ||
    Boolean(a.deletedAt) !== Boolean(b.deletedAt)
  );
}

function generateConflictId(baseId: string, now: number): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${baseId}-conflict-${now}-${rand}`;
}

export function createSyncService(
  storage: StorageService,
  options: SyncServiceOptions = {},
): SyncService {
  const { onStateChange, fetchFn } = options;

  const getProvider = (config?: SyncConfig): CloudSyncProvider | null => {
    if (!config || config.provider === 'none') {
      return null;
    }

    if (config.provider === 'github-gist') {
      if (!config.githubToken?.trim()) {
        return null;
      }
      return new GitHubGistProvider({
        token: config.githubToken,
        gistId: config.gistId,
        fetchFn,
      });
    }

    if (config.provider === 'http-sync') {
      if (!config.httpEndpoint?.trim()) {
        return null;
      }
      return new HttpSyncProvider({
        endpoint: config.httpEndpoint,
        authToken: config.httpAuthToken,
        fetchFn,
      });
    }

    return null;
  };

  const testConnection = async (config: SyncConfig): Promise<{ ok: boolean; message: string }> => {
    if (config.provider === 'none') {
      return {
        ok: false,
        message: 'Eşitleme sağlayıcısı seçilmedi.',
      };
    }

    const provider = getProvider(config);
    if (!provider) {
      return {
        ok: false,
        message:
          config.provider === 'github-gist'
            ? 'GitHub kişisel erişim belirteci (PAT) gerekli.'
            : 'HTTP eşitleme uç noktası (URL) gerekli.',
      };
    }

    return provider.testConnection();
  };

  const buildLocalVault = async (
    vaultRevision: number,
    vaultEpoch: number,
  ): Promise<SyncVault> => {
    const [notebooks, sections, pages, theme] = await Promise.all([
      storage.getNotebooks(true),
      storage.getSections(undefined, true),
      storage.getPages(undefined, true),
      storage.getThemeSettings(),
    ]);

    let deviceId = 'local-device';
    try {
      deviceId =
        globalThis.localStorage?.getItem(DEVICE_ID_STORAGE_KEY) || getOrCreateDeviceId();
    } catch {
      deviceId = getOrCreateDeviceId();
    }

    return sanitizeVaultForSync({
      schemaVersion: 1,
      deviceId,
      exportedAt: Date.now(),
      vaultRevision,
      vaultEpoch,
      notebooks,
      sections,
      pages,
      theme,
    });
  };

  const mergeRemoteVault = async (
    remoteVault: SyncVault,
    baseHashes: Record<string, string>,
  ): Promise<{
    pushed: number;
    pulled: number;
    conflicts: SyncConflict[];
    needsPush: boolean;
  }> => {
    const now = Date.now();
    const [localNotebooks, localSections, localPages, localTheme] = await Promise.all([
      storage.getNotebooks(true),
      storage.getSections(undefined, true),
      storage.getPages(undefined, true),
      storage.getThemeSettings(),
    ]);

    let pushed = 0;
    let pulled = 0;
    let needsPush = false;
    const conflicts: SyncConflict[] = [];

    // 1. Merge Notebooks
    const localNbMap = new Map(localNotebooks.map((n) => [n.id, n]));
    const remoteNbMap = new Map(remoteVault.notebooks.map((n) => [n.id, n]));
    const allNbIds = new Set([...localNbMap.keys(), ...remoteNbMap.keys()]);

    for (const id of allNbIds) {
      const local = localNbMap.get(id);
      const remote = remoteNbMap.get(id);
      if (!local && remote) {
        await storage.saveNotebook(remote);
      } else if (local && !remote) {
        needsPush = true;
      } else if (local && remote && notebookDiffers(local, remote)) {
        if (remote.updatedAt > local.updatedAt) {
          await storage.saveNotebook(remote);
        } else if (local.updatedAt > remote.updatedAt) {
          needsPush = true;
        }
      }
    }

    // 2. Merge Sections
    const localSecMap = new Map(localSections.map((s) => [s.id, s]));
    const remoteSecMap = new Map(remoteVault.sections.map((s) => [s.id, s]));
    const allSecIds = new Set([...localSecMap.keys(), ...remoteSecMap.keys()]);

    for (const id of allSecIds) {
      const local = localSecMap.get(id);
      const remote = remoteSecMap.get(id);
      if (!local && remote) {
        await storage.saveSection(remote);
      } else if (local && !remote) {
        needsPush = true;
      } else if (local && remote && sectionDiffers(local, remote)) {
        if (remote.updatedAt > local.updatedAt) {
          await storage.saveSection(remote);
        } else if (local.updatedAt > remote.updatedAt) {
          needsPush = true;
        }
      }
    }

    // 3. Merge ThemeSettings
    const remoteTheme: ThemeSettings | undefined = remoteVault.theme;
    if (remoteTheme) {
      const themeChanged =
        remoteTheme.appBackgroundColor !== localTheme.appBackgroundColor ||
        remoteTheme.sidebarAccentColor !== localTheme.sidebarAccentColor ||
        remoteTheme.fontSizePx !== localTheme.fontSizePx ||
        remoteTheme.lineWidthMode !== localTheme.lineWidthMode;

      if (themeChanged) {
        if ((remoteTheme.updatedAt ?? 0) > (localTheme.updatedAt ?? 0)) {
          await storage.saveThemeSettings(remoteTheme);
        } else if ((localTheme.updatedAt ?? 0) > (remoteTheme.updatedAt ?? 0)) {
          needsPush = true;
        }
      }
    }

    // 4. Merge Pages with 3-way conflict detection
    const localPageMap = new Map(localPages.map((p) => [p.id, p]));
    const remotePageMap = new Map(remoteVault.pages.map((p) => [p.id, p]));
    const allPageIds = new Set([...localPageMap.keys(), ...remotePageMap.keys()]);

    for (const pageId of allPageIds) {
      const local = localPageMap.get(pageId);
      const remote = remotePageMap.get(pageId);
      const baseHash = baseHashes[pageId];

      // Remote-only page
      if (!local && remote) {
        await storage.savePage({
          ...remote,
          contentHash: computeContentHash(remote.content),
        });
        if (!remote.deletedAt) {
          pulled += 1;
        }
        continue;
      }

      // Local-only page
      if (local && !remote) {
        pushed += 1;
        needsPush = true;
        continue;
      }

      if (!local || !remote) continue;

      const localHash = effectiveHash(local);
      const remoteHash = effectiveHash(remote);

      // Both deleted
      if (local.deletedAt && remote.deletedAt) {
        continue;
      }

      // Local deleted vs Remote alive
      if (local.deletedAt && !remote.deletedAt) {
        if (baseHash !== undefined && remoteHash === baseHash) {
          // Remote unchanged since sync -> propagate local tombstone
          pushed += 1;
          needsPush = true;
        } else {
          // Remote modified concurrently -> restore remote version so edits aren't lost
          await storage.savePage({
            ...remote,
            deletedAt: undefined,
            contentHash: computeContentHash(remote.content),
          });
          pulled += 1;
        }
        continue;
      }

      // Local alive vs Remote deleted
      if (!local.deletedAt && remote.deletedAt) {
        if (baseHash !== undefined && localHash === baseHash) {
          // Local unchanged since sync -> apply remote tombstone cleanly
          await storage.savePage({
            ...local,
            deletedAt: remote.deletedAt,
            updatedAt: Math.max(local.updatedAt, remote.updatedAt),
          });
          pulled += 1;
        } else {
          // Local modified concurrently -> keep local alive and push
          pushed += 1;
          needsPush = true;
        }
        continue;
      }

      // Both alive
      if (localHash === remoteHash) {
        if (pageMetadataDiffers(local, remote)) {
          if (remote.updatedAt > local.updatedAt) {
            await storage.savePage({
              ...local,
              title: remote.title,
              sectionId: remote.sectionId,
              backgroundColor: remote.backgroundColor,
              pinned: remote.pinned,
              order: remote.order,
              updatedAt: remote.updatedAt,
            });
            pulled += 1;
          } else if (local.updatedAt > remote.updatedAt) {
            pushed += 1;
            needsPush = true;
          }
        }
        continue;
      }

      // Remote-only change: fast-forward local cleanly when remote is not older than local
      if (baseHash !== undefined && localHash === baseHash && remoteHash !== baseHash) {
        if (remote.updatedAt >= local.updatedAt) {
          await storage.savePage({
            ...remote,
            contentHash: computeContentHash(remote.content),
          });
          pulled += 1;
        } else {
          // Local has a newer timestamp than remote despite matching baseHash (e.g., previously missed push)
          pushed += 1;
          needsPush = true;
        }
        continue;
      }

      // Local-only change: push local to remote
      if (baseHash !== undefined && localHash !== baseHash && remoteHash === baseHash) {
        pushed += 1;
        needsPush = true;
        continue;
      }

      // Concurrent change on both sides -> never silently overwrite!
      const localWins = local.updatedAt >= remote.updatedAt;
      const winner = localWins ? local : remote;
      const loser = localWins ? remote : local;

      if (!localWins) {
        await storage.savePage({
          ...winner,
          contentHash: computeContentHash(winner.content),
        });
        pulled += 1;
      } else {
        pushed += 1;
      }

      const conflictCopyTitle = `${loser.title} (Çakışma Kopyası - ${formatConflictTimestamp(now)})`;
      const conflictCopyId = generateConflictId(pageId, now);
      const conflictPage: Page = {
        ...loser,
        id: conflictCopyId,
        sectionId: winner.sectionId || loser.sectionId,
        title: conflictCopyTitle,
        pinned: false,
        createdAt: now,
        updatedAt: now,
        revision: 0,
        contentHash: computeContentHash(loser.content),
        deletedAt: undefined,
      };

      await storage.savePage(conflictPage);
      pushed += 1;
      needsPush = true;

      conflicts.push({
        pageId,
        originalTitle: winner.title,
        conflictCopyId,
        conflictCopyTitle,
        detectedAt: now,
      });
    }

    return { pushed, pulled, conflicts, needsPush };
  };

  const applyCloudReplacement = async (
    remoteVault: SyncVault,
    config: SyncConfig,
    provider: CloudSyncProvider,
    remoteEtag?: string,
    detail = 'Buluttan sıfırlandı ve eşitlendi',
  ): Promise<SyncResult> => {
    if (typeof storage.clearWorkspaceData === 'function') {
      await storage.clearWorkspaceData();
    } else {
      const existingPages = await storage.getPages(undefined, true);
      for (const p of existingPages) await storage.deletePage(p.id);
      const existingSecs = await storage.getSections(undefined, true);
      for (const s of existingSecs) await storage.deleteSection(s.id);
      const existingNbs = await storage.getNotebooks(true);
      for (const n of existingNbs) await storage.deleteNotebook(n.id);
    }

    onStateChange?.('syncing', '3/3 Notlar cihaza kaydediliyor...');

    const activeNotebooks = remoteVault.notebooks.filter((n) => !n.deletedAt);
    const activeSections = remoteVault.sections.filter((s) => !s.deletedAt);
    const activePages = remoteVault.pages.filter((p) => !p.deletedAt);

    for (const nb of activeNotebooks) {
      await storage.saveNotebook(nb);
    }
    for (const sec of activeSections) {
      await storage.saveSection(sec);
    }

    const nextHashes: Record<string, string> = {};
    for (const page of activePages) {
      const saved = await storage.savePage({
        ...page,
        contentHash: computeContentHash(page.content),
      });
      nextHashes[saved.id] = effectiveHash(saved);
    }

    if (remoteVault.theme) {
      await storage.saveThemeSettings(remoteVault.theme);
    }

    const syncedAt = Date.now();
    const updatedConfig: SyncConfig = {
      ...config,
      gistId:
        provider instanceof GitHubGistProvider
          ? provider.getGistId() ?? config.gistId
          : config.gistId,
      lastSyncedAt: syncedAt,
      lastSyncedRevision: remoteVault.vaultRevision ?? config.lastSyncedRevision ?? 0,
      vaultEpoch: remoteVault.vaultEpoch ?? config.vaultEpoch ?? 0,
      lastSyncedHashes: nextHashes,
      lastEtag: remoteEtag ?? config.lastEtag,
    };

    await storage.saveSyncConfig(updatedConfig);
    setPendingSyncFlag(false);
    onStateChange?.('synced', detail);

    return {
      pushed: 0,
      pulled: activePages.length,
      conflicts: [],
      syncedAt,
      remoteId: config.gistId ?? config.httpEndpoint,
    };
  };

  let syncQueue: Promise<unknown> = Promise.resolve();
  let activeSyncPromise: Promise<SyncResult> | null = null;
  let rerunNeeded = false;

  const hasLocalPageHashMismatch = async (config: SyncConfig): Promise<boolean> => {
    if (storage.getDirtyBufferCount() > 0) {
      return true;
    }
    const baseHashes = config.lastSyncedHashes ?? {};
    const localPages = await storage.getPages(undefined, true);
    const baseKeys = Object.keys(baseHashes);
    if (localPages.length !== baseKeys.length) {
      return true;
    }
    for (const page of localPages) {
      if (baseHashes[page.id] !== effectiveHash(page)) {
        return true;
      }
    }
    return false;
  };

  const hasUnsyncedLocalChanges = async (config: SyncConfig): Promise<boolean> => {
    if (hasPendingSyncFlag()) {
      return true;
    }
    return hasLocalPageHashMismatch(config);
  };

  const runSyncNow = async (
    reason: 'manual' | 'auto' | 'online' = 'manual',
  ): Promise<SyncResult> => {
    await storage.init();
    await storage.flush();

    const config = await storage.getSyncConfig();
    const provider = getProvider(config);

    if (!provider) {
      throw new Error('Bulut eşitleme sağlayıcısı yapılandırılmadı.');
    }

    onStateChange?.('syncing', 'Bulutla eşitleniyor...');
    const onProgress = (detail: string) => onStateChange?.('syncing', detail);

    try {
      const hasLocalChanges = await hasUnsyncedLocalChanges(config);
      const useIfNoneMatch =
        reason !== 'manual' && !hasLocalChanges && Boolean(config.lastEtag);
      const pullRes = await provider.pull({
        ...(useIfNoneMatch ? { ifNoneMatch: config.lastEtag } : {}),
        onProgress,
      });

      if (pullRes.notModified) {
        const syncedAt = Date.now();
        await storage.saveSyncConfig({
          ...config,
          lastSyncedAt: syncedAt,
          lastEtag: pullRes.etag ?? config.lastEtag,
        });
        setPendingSyncFlag(false);
        onStateChange?.('synced', 'Bulutla güncel');
        return {
          pushed: 0,
          pulled: 0,
          conflicts: [],
          syncedAt,
          remoteId: config.gistId ?? config.httpEndpoint,
        };
      }

      const { vault: remoteVault, etag: remoteEtag } = pullRes;

      // Auto-replace local workspace when cloud vaultEpoch has been bumped (e.g., clean rebuild/purge)
      if (remoteVault && (remoteVault.vaultEpoch ?? 0) > (config.vaultEpoch ?? 0)) {
        return await applyCloudReplacement(
          remoteVault,
          config,
          provider,
          remoteEtag,
          'Buluttan güncel kasa indirildi',
        );
      }

      let pushed = 0;
      let pulled = 0;
      let conflicts: SyncConflict[] = [];
      let needsPush = false;

      if (!remoteVault) {
        const localPages = await storage.getPages(undefined, true);
        pushed = localPages.length;
        needsPush = true;
      } else {
        const merged = await mergeRemoteVault(remoteVault, config.lastSyncedHashes ?? {});
        pushed = merged.pushed;
        pulled = merged.pulled;
        conflicts = merged.conflicts;
        needsPush = merged.needsPush;
      }

      const nextRevision =
        Math.max(config.lastSyncedRevision ?? 0, remoteVault?.vaultRevision ?? 0) +
        (needsPush ? 1 : 0);
      const nextEpoch = Math.max(config.vaultEpoch ?? 0, remoteVault?.vaultEpoch ?? 0);

      let finalRemoteId = config.gistId ?? config.httpEndpoint;
      let finalEtag = remoteEtag ?? config.lastEtag;
      let syncedHashes: Record<string, string> = {};

      if (needsPush) {
        const vaultToPush = await buildLocalVault(nextRevision, nextEpoch);
        // Snapshot exact hashes BEFORE push so edits made while push() is in flight are NEVER marked synced!
        for (const page of vaultToPush.pages) {
          syncedHashes[page.id] = effectiveHash(page);
        }
        const pushRes = await provider.push(vaultToPush, remoteEtag, { onProgress });
        finalRemoteId = pushRes.remoteId;
        finalEtag = pushRes.etag ?? finalEtag;
      } else {
        const postMergePages = await storage.getPages(undefined, true);
        for (const page of postMergePages) {
          syncedHashes[page.id] = effectiveHash(page);
        }
      }

      const syncedAt = Date.now();
      const updatedConfig: SyncConfig = {
        ...config,
        gistId:
          provider instanceof GitHubGistProvider
            ? provider.getGistId() ?? config.gistId
            : config.gistId,
        lastSyncedAt: syncedAt,
        lastSyncedRevision: nextRevision,
        vaultEpoch: nextEpoch,
        lastSyncedHashes: syncedHashes,
        lastEtag: finalEtag,
      };

      await storage.saveSyncConfig(updatedConfig);

      // Re-check if the user edited anything while push()/merge was in flight
      // (check real page hashes + dirty buffer, NOT the pending flag we're about to clear)
      const stillDirty = await hasLocalPageHashMismatch(updatedConfig);
      if (stillDirty) {
        setPendingSyncFlag(true);
        rerunNeeded = true;
        onStateChange?.('saving', 'Yeni değişiklikler eşitleniyor...');
      } else {
        setPendingSyncFlag(false);
        onStateChange?.('synced', 'Bulutla eşitlendi');
      }

      return {
        pushed,
        pulled,
        conflicts,
        syncedAt,
        remoteId: finalRemoteId,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Eşitleme hatası';
      onStateChange?.('error', detail);
      throw error;
    }
  };

  const syncNow = (reason: 'manual' | 'auto' | 'online' = 'manual'): Promise<SyncResult> => {
    if (activeSyncPromise) {
      rerunNeeded = true;
      return activeSyncPromise;
    }
    const executeWithFollowUp = async (): Promise<SyncResult> => {
      rerunNeeded = false;
      let result = await withTimeout(
        runSyncNow(reason),
        SYNC_WATCHDOG_TIMEOUT_MS,
        SYNC_WATCHDOG_MESSAGE,
      ).catch((error) => {
        const detail = error instanceof Error ? error.message : 'Eşitleme hatası';
        onStateChange?.('error', detail);
        throw error;
      });

      // Run at most one immediate follow-up pass if edits/requests arrived while pushing
      if (rerunNeeded) {
        rerunNeeded = false;
        const followUp = await withTimeout(
          runSyncNow('auto'),
          SYNC_WATCHDOG_TIMEOUT_MS,
          SYNC_WATCHDOG_MESSAGE,
        ).catch((error) => {
          const detail = error instanceof Error ? error.message : 'Eşitleme hatası';
          onStateChange?.('error', detail);
          throw error;
        });
        result = {
          pushed: result.pushed + followUp.pushed,
          pulled: result.pulled + followUp.pulled,
          conflicts: [...result.conflicts, ...followUp.conflicts],
          syncedAt: followUp.syncedAt,
          remoteId: followUp.remoteId,
        };
      }
      return result;
    };

    const next = syncQueue.then(executeWithFollowUp).finally(() => {
      if (activeSyncPromise === next) {
        activeSyncPromise = null;
      }
    });
    activeSyncPromise = next;
    syncQueue = next.catch(() => undefined);
    return next;
  };

  const runReplaceLocalFromCloud = async (): Promise<SyncResult> => {
    await storage.init();
    await storage.flush();

    const config = await storage.getSyncConfig();
    const provider = getProvider(config);
    if (!provider) {
      throw new Error('Bulut eşitleme sağlayıcısı yapılandırılmadı.');
    }

    onStateChange?.('syncing', 'Buluttan sıfırlanıyor...');
    const onProgress = (detail: string) => onStateChange?.('syncing', detail);

    try {
      const { vault: remoteVault, etag: remoteEtag } = await provider.pull({ onProgress });
      if (!remoteVault) {
        throw new Error('Bulutta indirilecek bir Defterim kasası bulunamadı.');
      }

      return await applyCloudReplacement(
        remoteVault,
        config,
        provider,
        remoteEtag,
        'Buluttan sıfırlandı ve eşitlendi',
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Buluttan sıfırlama hatası';
      onStateChange?.('error', detail);
      throw error;
    }
  };

  const replaceLocalFromCloud = (): Promise<SyncResult> => {
    const next = syncQueue.then(() =>
      withTimeout(
        runReplaceLocalFromCloud(),
        SYNC_WATCHDOG_TIMEOUT_MS,
        SYNC_WATCHDOG_MESSAGE,
      ).catch((error) => {
        const detail = error instanceof Error ? error.message : 'Buluttan sıfırlama hatası';
        onStateChange?.('error', detail);
        throw error;
      }),
    );
    syncQueue = next.catch(() => undefined);
    return next;
  };

  const exportVaultJson = async (): Promise<string> => {
    await storage.init();
    await storage.flush();
    const config = await storage.getSyncConfig();
    const vault = await buildLocalVault(
      (config.lastSyncedRevision ?? 0) + 1,
      config.vaultEpoch ?? 0,
    );
    return JSON.stringify(vault, null, 2);
  };

  const importVaultJson = async (
    rawJson: string,
  ): Promise<{ importedPages: number; conflicts: number }> => {
    await storage.init();
    const parsed = JSON.parse(rawJson) as SyncVault;
    if (
      !parsed ||
      parsed.schemaVersion !== 1 ||
      !Array.isArray(parsed.notebooks) ||
      !Array.isArray(parsed.sections) ||
      !Array.isArray(parsed.pages)
    ) {
      throw new Error('Geçersiz Defterim yedek (.json) dosyası.');
    }

    const sanitized = sanitizeVaultForSync(parsed);
    const config = await storage.getSyncConfig();
    const merged = await mergeRemoteVault(sanitized, config.lastSyncedHashes ?? {});

    if (config.provider !== 'none') {
      setPendingSyncFlag(true);
    }

    return {
      importedPages: merged.pulled,
      conflicts: merged.conflicts.length,
    };
  };

  const resolvePendingCount = async (): Promise<number> => {
    const dirtyCount = storage.getDirtyBufferCount();
    if (dirtyCount > 0) {
      return dirtyCount;
    }
    return hasPendingSyncFlag() ? 1 : 0;
  };

  return {
    syncNow,
    replaceLocalFromCloud,
    getProvider,
    testConnection,
    exportVaultJson,
    importVaultJson,
    resolvePendingCount,
  };
}
