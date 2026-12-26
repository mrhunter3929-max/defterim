import { PENDING_SYNC_STORAGE_KEY } from '../constants/presets';
import type { StorageService } from '../types/contracts';
import type { Page, SaveState } from '../types/models';

const DEFAULT_DEBOUNCE_MS = 250;

export interface SaveManager {
  schedulePageSave(page: Page): void;
  flush(): Promise<void>;
  bindLifecycleListeners(): () => void;
  hasPendingSave(): boolean;
}

function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function markPendingSync(): void {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      globalThis.localStorage.setItem(PENDING_SYNC_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore QuotaExceededError or security errors
  }
}

export function createSaveManager(
  storage: StorageService,
  onStateChange: (state: SaveState, detail?: string) => void,
  debounceMs = DEFAULT_DEBOUNCE_MS,
): SaveManager {
  const pendingPages = new Map<string, Page>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let activeFlushPromise: Promise<void> | null = null;
  let currentState: SaveState = 'idle';

  const emitState = (state: SaveState, detail?: string) => {
    currentState = state;
    onStateChange(state, detail);
  };

  const clearDebounceTimer = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const commitPending = async (): Promise<void> => {
    clearDebounceTimer();
    if (pendingPages.size === 0) {
      await storage.flush();
      return;
    }

    const batch = Array.from(pendingPages.values());
    pendingPages.clear();

    try {
      for (const page of batch) {
        await storage.savePage(page);
      }
      await storage.flush();

      // If new edits arrived while saving, stay in 'saving' until the next flush finishes
      if (pendingPages.size > 0) {
        return;
      }

      if (isOnline()) {
        emitState('saved_local', 'Cihazda kaydedildi');
      } else {
        emitState('offline_saved', 'Çevrimdışı — cihazda güvende');
      }
    } catch (error) {
      // Restore uncommitted batch items that weren't superseded so data isn't lost
      for (const page of batch) {
        if (!pendingPages.has(page.id)) {
          pendingPages.set(page.id, page);
        }
      }
      const message = error instanceof Error ? error.message : 'Yerel kayıt hatası';
      emitState('error', message);
      throw error;
    }
  };

  const flush = async (): Promise<void> => {
    clearDebounceTimer();
    if (activeFlushPromise) {
      await activeFlushPromise;
    }
    if (pendingPages.size === 0) {
      await storage.flush();
      return;
    }

    const run = (async () => {
      try {
        while (pendingPages.size > 0) {
          await commitPending();
        }
      } finally {
        activeFlushPromise = null;
      }
    })();

    activeFlushPromise = run;
    await run;
  };

  const schedulePageSave = (page: Page): void => {
    try {
      storage.recordDirtyBuffer(page);
    } catch {
      // Never let QuotaExceededError or storage buffer issues break typing
    }

    markPendingSync();
    pendingPages.set(page.id, page);
    emitState('saving', 'Kaydediliyor...');

    clearDebounceTimer();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void flush().catch(() => {
        // Error state already emitted inside commitPending
      });
    }, debounceMs);
  };

  const bindLifecycleListeners = (): (() => void) => {
    if (typeof window === 'undefined' && typeof document === 'undefined') {
      return () => {};
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        void flush().catch(() => {});
      }
    };

    const handlePageHide = () => {
      void flush().catch(() => {});
    };

    const handleBeforeUnload = () => {
      for (const page of pendingPages.values()) {
        try {
          storage.recordDirtyBuffer(page);
        } catch {
          // Ignore
        }
      }
      void flush().catch(() => {});
    };

    const handleOnline = () => {
      if (currentState === 'offline_saved') {
        emitState('saved_local', 'Cihazda kaydedildi');
      }
    };

    const handleOffline = () => {
      if (currentState === 'saved_local' || currentState === 'synced') {
        emitState('offline_saved', 'Çevrimdışı — cihazda güvende');
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
      window.addEventListener('beforeunload', handleBeforeUnload);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      clearDebounceTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
        window.removeEventListener('beforeunload', handleBeforeUnload);
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      }
    };
  };

  return {
    schedulePageSave,
    flush,
    bindLifecycleListeners,
    hasPendingSave: () => pendingPages.size > 0 || debounceTimer !== null,
  };
}
