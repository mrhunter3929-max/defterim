import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SYNC_CONFIG,
  DEFAULT_THEME_SETTINGS,
  LAST_ACTIVE_PAGE_STORAGE_KEY,
  PENDING_SYNC_STORAGE_KEY,
} from './constants/presets';
import {
  computeContentHash,
  createDefterimStorage,
  ensureStarterSeed,
} from './storage/db';
import { exportMarkdownFile, exportNoteToPdf, importMarkdownFile } from './storage/importExport';
import { renderMarkdownWithLatex } from './editor/markdownRenderer';
import { createSaveManager, type SaveManager } from './storage/persistence';
import { createSyncService } from './sync/syncEngine';
import type { NoteFindRequest, StorageService, SyncService } from './types/contracts';
import type {
  CanvasViewMode,
  Notebook,
  Page,
  SaveState,
  Section,
  SyncConfig,
  SyncConflict,
  SyncResult,
  ThemeSettings,
} from './types/models';
import { isDarkColor } from './theme/colorUtils';
import { applyThemeToDocument, resolveEffectiveBackgroundColor } from './theme/themeManager';
import { NotebookSidebar } from './components/NotebookSidebar';
import { PageListPane } from './components/PageListPane';
import { StatusAndSyncBar } from './components/StatusAndSyncBar';
import { BackgroundPickerPopover } from './components/BackgroundPickerPopover';
import { SyncSettingsModal } from './components/SyncSettingsModal';
import { NoteEditor } from './components/NoteEditor';
import { SearchModal } from './components/SearchModal';
import { PdfExportModal, type PdfExportOptions } from './components/PdfExportModal';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function generateEntityId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const App: React.FC = () => {
  const storageRef = useRef<StorageService | null>(null);
  const saveManagerRef = useRef<SaveManager | null>(null);
  const syncServiceRef = useRef<SyncService | null>(null);
  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const cloudSyncDebounceRef = useRef<number | null>(null);
  const syncConfigRef = useRef<SyncConfig>(DEFAULT_SYNC_CONFIG);
  const activePageIdRef = useRef<string | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [theme, setTheme] = useState<ThemeSettings>(DEFAULT_THEME_SETTINGS);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(DEFAULT_SYNC_CONFIG);

  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);

  useEffect(() => {
    syncConfigRef.current = syncConfig;
  }, [syncConfig]);

  useEffect(() => {
    activePageIdRef.current = activePageId;
  }, [activePageId]);

  useEffect(() => {
    return () => {
      if (cloudSyncDebounceRef.current !== null) {
        window.clearTimeout(cloudSyncDebounceRef.current);
        cloudSyncDebounceRef.current = null;
      }
    };
  }, []);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<CanvasViewMode>('live');

  const [saveState, setSaveState] = useState<SaveState>('saved_local');
  const [saveDetail, setSaveDetail] = useState<string | undefined>(undefined);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);

  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isBgPickerOpen, setIsBgPickerOpen] = useState(false);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [findRequest, setFindRequest] = useState<NoteFindRequest | null>(null);
  const [canInstallPwa, setCanInstallPwa] = useState(false);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);
  const [printSnapshot, setPrintSnapshot] = useState<{
    pages: Array<{ title: string; updatedAt: number; html: string }>;
    breadcrumb: string;
    paperStyle: 'onenote-white' | 'current-theme';
    bgColor: string;
    textColor: string;
    includeHeader: boolean;
  } | null>(null);

  const isDarkPrint =
    printSnapshot?.paperStyle === 'current-theme' &&
    printSnapshot.textColor.toLowerCase() !== '#111827';

  useEffect(() => {
    const root = document.documentElement;
    if (printSnapshot && isDarkPrint) {
      root.dataset.printTheme = 'dark';
      root.style.setProperty('--print-page-bg', printSnapshot.bgColor);
    } else if (printSnapshot) {
      root.dataset.printTheme = 'light';
      root.style.setProperty('--print-page-bg', '#FFFFFF');
    } else {
      delete root.dataset.printTheme;
      root.style.removeProperty('--print-page-bg');
    }
    return () => {
      delete root.dataset.printTheme;
      root.style.removeProperty('--print-page-bg');
    };
  }, [printSnapshot, isDarkPrint]);

  const refreshFromStorage = useCallback(async (preferredPageId?: string | null) => {
    const storage = storageRef.current;
    if (!storage) return;

    const [loadedNotebooks, loadedSections, loadedPages, loadedTheme, loadedSync] =
      await Promise.all([
        storage.getNotebooks(false),
        storage.getSections(undefined, false),
        storage.getPages(undefined, false),
        storage.getThemeSettings(),
        storage.getSyncConfig(),
      ]);

    setNotebooks(loadedNotebooks);
    setSections(loadedSections);
    setPages(loadedPages);
    setTheme(loadedTheme);
    setSyncConfig(loadedSync);

    let savedLastPageId: string | null = null;
    try {
      savedLastPageId = window.localStorage.getItem(LAST_ACTIVE_PAGE_STORAGE_KEY);
    } catch {
      savedLastPageId = null;
    }

    const candidatePageId = preferredPageId ?? savedLastPageId;
    const candidatePage = candidatePageId
      ? loadedPages.find((p) => p.id === candidatePageId) ?? null
      : null;

    if (candidatePage) {
      const sec = loadedSections.find((s) => s.id === candidatePage.sectionId);
      const nb = sec ? loadedNotebooks.find((n) => n.id === sec.notebookId) : undefined;
      setActivePageId(candidatePage.id);
      if (sec) setActiveSectionId(sec.id);
      if (nb) setActiveNotebookId(nb.id);
    } else {
      const firstNb = loadedNotebooks[0] ?? null;
      const firstSec = firstNb
        ? loadedSections.find((s) => s.notebookId === firstNb.id) ?? loadedSections[0] ?? null
        : loadedSections[0] ?? null;
      const firstPage = firstSec
        ? loadedPages.find((p) => p.sectionId === firstSec.id) ?? loadedPages[0] ?? null
        : loadedPages[0] ?? null;

      setActiveNotebookId(firstNb?.id ?? null);
      setActiveSectionId(firstSec?.id ?? null);
      setActivePageId(firstPage?.id ?? null);
    }

    if (syncServiceRef.current) {
      const pending = await syncServiceRef.current.resolvePendingCount();
      setPendingSyncCount(pending);
    }
  }, []);

  // Başlangıç kurulumu: Depolama, Başlangıç verisi, Kayıt yöneticisi ve Eşitleme servisi
  useEffect(() => {
    let cancelled = false;
    let cleanupLifecycle: (() => void) | null = null;

    const boot = async () => {
      const storage = createDefterimStorage();
      storageRef.current = storage;

      await ensureStarterSeed(storage);

      const syncService = createSyncService(storage, {
        onStateChange: (nextState, detail) => {
          if (cancelled) return;
          setSaveState(nextState);
          setSaveDetail(detail);
        },
      });
      syncServiceRef.current = syncService;

      const saveManager = createSaveManager(storage, (nextState, detail) => {
        if (cancelled) return;
        setSaveState(nextState);
        setSaveDetail(detail);
        void syncService.resolvePendingCount().then((count) => {
          if (!cancelled) setPendingSyncCount(count);
        });
      });
      saveManagerRef.current = saveManager;
      cleanupLifecycle = saveManager.bindLifecycleListeners();

      await refreshFromStorage();

      if (!cancelled) {
        setSaveState(navigator.onLine === false ? 'offline_saved' : 'saved_local');
        setIsReady(true);
      }
    };

    void boot();

    return () => {
      cancelled = true;
      cleanupLifecycle?.();
      void saveManagerRef.current?.flush();
    };
  }, [refreshFromStorage]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? null,
    [pages, activePageId]
  );

  const activeNotebook = useMemo(
    () => notebooks.find((n) => n.id === activeNotebookId) ?? null,
    [notebooks, activeNotebookId]
  );

  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeSectionId) ?? null,
    [sections, activeSectionId]
  );

  const effectiveBgHex = useMemo(
    () => resolveEffectiveBackgroundColor(theme, activePage),
    [theme, activePage]
  );

  // Tema veya aktif sayfa arka planı değiştiğinde anında belgeye uygula + Android sistem çubuğunu güncelle
  useEffect(() => {
    if (!isReady) return;
    applyThemeToDocument(theme, activePage?.backgroundColor);
  }, [isReady, theme, activePage?.id, activePage?.backgroundColor]);

  // Son aktif sayfayı localStorage'a kaydet
  useEffect(() => {
    if (!activePageId) return;
    try {
      window.localStorage.setItem(LAST_ACTIVE_PAGE_STORAGE_KEY, activePageId);
    } catch {
      // Yoksay
    }
  }, [activePageId]);

  // Çevrimiçi / Çevrimdışı olayları ve yeniden bağlanınca eşitleme
  const handleSyncNow = useCallback(
    async (overrideConfig?: SyncConfig): Promise<SyncResult | null> => {
      const syncService = syncServiceRef.current;
      const storage = storageRef.current;
      if (!syncService || !storage) return null;

      await saveManagerRef.current?.flush();
      const effectiveCfg = overrideConfig ?? syncConfig;
      if (effectiveCfg.provider === 'none') {
        setIsSyncModalOpen(true);
        return null;
      }

      const result = await syncService.syncNow('manual');
      if (result.conflicts.length > 0) {
        setConflicts((prev) => {
          const existingIds = new Set(prev.map((c) => c.conflictCopyId));
          const fresh = result.conflicts.filter((c) => !existingIds.has(c.conflictCopyId));
          return [...prev, ...fresh];
        });
      }
      await refreshFromStorage(activePageId);
      setPendingSyncCount(0);
      return result;
    },
    [activePageId, refreshFromStorage, syncConfig]
  );

  const scheduleDebouncedCloudSync = useCallback(() => {
    try {
      window.localStorage.setItem(PENDING_SYNC_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setPendingSyncCount((prev) => (prev > 0 ? prev : 1));

    const cfg = syncConfigRef.current;
    if (cfg.provider === 'none') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    if (cloudSyncDebounceRef.current !== null) {
      window.clearTimeout(cloudSyncDebounceRef.current);
    }

    cloudSyncDebounceRef.current = window.setTimeout(() => {
      cloudSyncDebounceRef.current = null;
      const syncService = syncServiceRef.current;
      if (!syncService || syncConfigRef.current.provider === 'none') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

      void (saveManagerRef.current?.flush() ?? Promise.resolve())
        .then(() => syncService.syncNow('auto'))
        .then(async (res) => {
          if (res.conflicts.length > 0) {
            setConflicts((prev) => {
              const existingIds = new Set(prev.map((c) => c.conflictCopyId));
              const fresh = res.conflicts.filter((c) => !existingIds.has(c.conflictCopyId));
              return [...prev, ...fresh];
            });
          }
          if (res.pulled > 0 || res.conflicts.length > 0) {
            await refreshFromStorage(activePageIdRef.current);
          } else if (storageRef.current) {
            const refreshedCfg = await storageRef.current.getSyncConfig();
            setSyncConfig(refreshedCfg);
          }
          setPendingSyncCount(0);
        })
        .catch(() => {
          // Error state is surfaced via syncService onStateChange
        });
    }, 4000);
  }, [refreshFromStorage]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setSaveState((prev) =>
        prev === 'offline_saved' || prev === 'idle' ? 'saved_local' : prev
      );
      setSaveDetail((prev) =>
        prev === 'Çevrimdışı — cihazda güvende' ? 'Cihazda kaydedildi' : prev
      );
      if (syncConfig.provider !== 'none') {
        const hasPending =
          pendingSyncCount > 0 || window.localStorage.getItem(PENDING_SYNC_STORAGE_KEY) === '1';
        if (hasPending && syncServiceRef.current) {
          void syncServiceRef.current
            .syncNow('online')
            .then(async (res) => {
              if (res.conflicts.length > 0) {
                setConflicts((prev) => [...prev, ...res.conflicts]);
              }
              await refreshFromStorage(activePageId);
              setPendingSyncCount(0);
            })
            .catch(() => {
              // Hata durumu syncService onStateChange tarafından yansıtılır
            });
        }
      }
    };

    const onOffline = () => {
      setIsOnline(false);
      setSaveState((prev) =>
        prev === 'idle' || prev === 'saved_local' || prev === 'synced' ? 'offline_saved' : prev
      );
      setSaveDetail('Çevrimdışı — cihazda güvende');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [activePageId, pendingSyncCount, refreshFromStorage, syncConfig.provider]);

  // Otomatik eşitleme zamanlayıcısı
  useEffect(() => {
    if (syncConfig.provider === 'none' || !syncConfig.autoSyncIntervalMs || syncConfig.autoSyncIntervalMs <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      if (navigator.onLine === false || !syncServiceRef.current) return;
      void saveManagerRef.current?.flush().then(() =>
        syncServiceRef.current?.syncNow('auto').then(async (res) => {
          if (res && res.conflicts.length > 0) {
            setConflicts((prev) => [...prev, ...res.conflicts]);
          }
          await refreshFromStorage(activePageId);
          setPendingSyncCount(0);
        })
      ).catch(() => {});
    }, syncConfig.autoSyncIntervalMs);

    return () => window.clearInterval(timer);
  }, [activePageId, refreshFromStorage, syncConfig.autoSyncIntervalMs, syncConfig.provider]);

  // PWA beforeinstallprompt dinleyicisi
  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalonePwa(Boolean(standalone));

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e as BeforeInstallPromptEvent;
      setCanInstallPwa(true);
    };

    const onAppInstalled = () => {
      installPromptRef.current = null;
      setCanInstallPwa(false);
      setIsStandalonePwa(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    const promptEvent = installPromptRef.current;
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      installPromptRef.current = null;
      setCanInstallPwa(false);
    }
  };

  // Arama ve aktif bölüme göre görünen sayfalar
  const visiblePages = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    if (q) {
      return pages.filter(
        (p) =>
          p.title.toLocaleLowerCase('tr-TR').includes(q) ||
          p.content.toLocaleLowerCase('tr-TR').includes(q)
      );
    }
    if (!activeSectionId) return pages;
    return pages.filter((p) => p.sectionId === activeSectionId);
  }, [activeSectionId, pages, searchQuery]);

  // --- CRUD ve Editör İşleyicileri ---

  const handleSelectNotebook = (notebookId: string) => {
    void saveManagerRef.current?.flush();
    setActiveNotebookId(notebookId);
    const nbSections = sections
      .filter((s) => s.notebookId === notebookId)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
    const nextSec = nbSections[0] ?? null;
    setActiveSectionId(nextSec?.id ?? null);
    if (nextSec) {
      const secPages = pages.filter((p) => p.sectionId === nextSec.id);
      setActivePageId(secPages[0]?.id ?? null);
    } else {
      setActivePageId(null);
    }
  };

  const handleCreateNotebook = async (title: string, color: string) => {
    const storage = storageRef.current;
    if (!storage) return;
    const now = Date.now();
    const newNb: Notebook = {
      id: generateEntityId('nb'),
      title,
      color,
      order: notebooks.length,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const newSec: Section = {
      id: generateEntityId('sec'),
      notebookId: newNb.id,
      title: 'Genel',
      color,
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const savedNb = await storage.saveNotebook(newNb);
    const savedSec = await storage.saveSection(newSec);
    setNotebooks((prev) => [...prev, savedNb]);
    setSections((prev) => [...prev, savedSec]);
    setActiveNotebookId(savedNb.id);
    setActiveSectionId(savedSec.id);
    setActivePageId(null);
    scheduleDebouncedCloudSync();
  };

  const handleRenameNotebook = async (notebookId: string, newTitle: string) => {
    const storage = storageRef.current;
    const target = notebooks.find((n) => n.id === notebookId);
    if (!storage || !target) return;
    const saved = await storage.saveNotebook({
      ...target,
      title: newTitle,
      updatedAt: Date.now(),
    });
    setNotebooks((prev) => prev.map((n) => (n.id === notebookId ? saved : n)));
    scheduleDebouncedCloudSync();
  };

  const handleDeleteNotebook = async (notebookId: string) => {
    const storage = storageRef.current;
    if (!storage || notebooks.length <= 1) return;
    await saveManagerRef.current?.flush();
    await storage.deleteNotebook(notebookId);
    await refreshFromStorage(activePageId === null ? null : activePageId);
    scheduleDebouncedCloudSync();
  };

  const handleSelectSection = (sectionId: string) => {
    void saveManagerRef.current?.flush();
    setActiveSectionId(sectionId);
    setSearchQuery('');
    const secPages = pages
      .filter((p) => p.sectionId === sectionId)
      .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt));
    setActivePageId(secPages[0]?.id ?? null);
  };

  const handleCreateSection = async (notebookId: string, title: string, color: string) => {
    const storage = storageRef.current;
    if (!storage) return;
    const now = Date.now();
    const siblingCount = sections.filter((s) => s.notebookId === notebookId).length;
    const newSec: Section = {
      id: generateEntityId('sec'),
      notebookId,
      title,
      color,
      order: siblingCount,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const saved = await storage.saveSection(newSec);
    setSections((prev) => [...prev, saved]);
    setActiveSectionId(saved.id);
    setActivePageId(null);
    scheduleDebouncedCloudSync();
  };

  const handleRenameSection = async (sectionId: string, newTitle: string, newColor?: string) => {
    const storage = storageRef.current;
    const target = sections.find((s) => s.id === sectionId);
    if (!storage || !target) return;
    const saved = await storage.saveSection({
      ...target,
      title: newTitle,
      color: newColor || target.color,
      updatedAt: Date.now(),
    });
    setSections((prev) => prev.map((s) => (s.id === sectionId ? saved : s)));
    scheduleDebouncedCloudSync();
  };

  const handleDeleteSection = async (sectionId: string) => {
    const storage = storageRef.current;
    if (!storage) return;
    await saveManagerRef.current?.flush();
    await storage.deleteSection(sectionId);
    await refreshFromStorage(activePageId);
    scheduleDebouncedCloudSync();
  };

  const handleSelectPage = (pageId: string) => {
    void saveManagerRef.current?.flush();
    const target = pages.find((p) => p.id === pageId);
    if (target) {
      const sec = sections.find((s) => s.id === target.sectionId);
      if (sec) {
        setActiveSectionId(sec.id);
        setActiveNotebookId(sec.notebookId);
      }
    }
    setActivePageId(pageId);
    if (window.innerWidth <= 900) {
      setIsMobileDrawerOpen(false);
    }
  };

  const handleCreatePage = async () => {
    const storage = storageRef.current;
    if (!storage) return;

    let targetSectionId = activeSectionId;
    if (!targetSectionId) {
      targetSectionId = sections[0]?.id ?? null;
    }
    if (!targetSectionId) return;

    await saveManagerRef.current?.flush();
    const now = Date.now();
    const siblingCount = pages.filter((p) => p.sectionId === targetSectionId).length;
    const content = '# Yeni Not\n\n';
    const newPage: Page = {
      id: generateEntityId('page'),
      sectionId: targetSectionId,
      title: 'Yeni Not',
      content,
      pinned: false,
      order: siblingCount,
      createdAt: now,
      updatedAt: now,
      revision: 0,
      contentHash: computeContentHash(content),
    };

    const saved = await storage.savePage(newPage);
    setPages((prev) => [saved, ...prev]);
    setActivePageId(saved.id);
    setSearchQuery('');
    if (window.innerWidth <= 900) {
      setIsMobileDrawerOpen(false);
    }
    scheduleDebouncedCloudSync();
  };

  const handleDeletePage = async (pageId: string) => {
    const storage = storageRef.current;
    if (!storage) return;
    await saveManagerRef.current?.flush();
    await storage.deletePage(pageId);
    const remaining = pages.filter((p) => p.id !== pageId);
    setPages(remaining);
    if (activePageId === pageId) {
      const fallback =
        remaining.find((p) => p.sectionId === activeSectionId) ?? remaining[0] ?? null;
      setActivePageId(fallback?.id ?? null);
    }
    scheduleDebouncedCloudSync();
  };

  const handleTogglePinPage = async (pageId: string) => {
    const storage = storageRef.current;
    const target = pages.find((p) => p.id === pageId);
    if (!storage || !target) return;
    const saved = await storage.savePage({
      ...target,
      pinned: !target.pinned,
      updatedAt: Date.now(),
    });
    setPages((prev) => prev.map((p) => (p.id === pageId ? saved : p)));
    scheduleDebouncedCloudSync();
  };

  const handleContentChange = useCallback(
    (pageId: string, content: string) => {
      const now = Date.now();
      const contentHash = computeContentHash(content);
      setPages((prev) => {
        const existing = prev.find((p) => p.id === pageId);
        if (!existing || existing.content === content) return prev;
        const updated: Page = {
          ...existing,
          content,
          contentHash,
          updatedAt: now,
        };
        saveManagerRef.current?.schedulePageSave(updated);
        return prev.map((p) => (p.id === pageId ? updated : p));
      });
      scheduleDebouncedCloudSync();
    },
    [scheduleDebouncedCloudSync]
  );

  const handleTitleChange = useCallback(
    (pageId: string, title: string) => {
      const now = Date.now();
      setPages((prev) => {
        const existing = prev.find((p) => p.id === pageId);
        if (!existing || existing.title === title) return prev;
        const updated: Page = {
          ...existing,
          title,
          updatedAt: now,
        };
        saveManagerRef.current?.schedulePageSave(updated);
        return prev.map((p) => (p.id === pageId ? updated : p));
      });
      scheduleDebouncedCloudSync();
    },
    [scheduleDebouncedCloudSync]
  );

  const handlePageBackgroundChange = useCallback(
    (pageId: string, hexColor: string | undefined) => {
      const now = Date.now();
      setPages((prev) => {
        const existing = prev.find((p) => p.id === pageId);
        if (!existing) return prev;
        const updated: Page = {
          ...existing,
          backgroundColor: hexColor,
          updatedAt: now,
        };
        saveManagerRef.current?.schedulePageSave(updated);
        return prev.map((p) => (p.id === pageId ? updated : p));
      });
      scheduleDebouncedCloudSync();
    },
    [scheduleDebouncedCloudSync]
  );

  const handleUpdateTheme = useCallback(async (patch: Partial<ThemeSettings>) => {
    const storage = storageRef.current;
    setTheme((prev) => {
      const next: ThemeSettings = {
        ...prev,
        ...patch,
        updatedAt: Date.now(),
      };
      if (storage) {
        void storage.saveThemeSettings(next);
      }
      return next;
    });
  }, []);

  const handleImportSingleMd = useCallback(
    async (file: File) => {
      const storage = storageRef.current;
      const targetSectionId = activeSectionId ?? sections[0]?.id;
      if (!storage || !targetSectionId) return;

      const imported = await importMarkdownFile(file);
      const now = Date.now();
      const newPage: Page = {
        id: generateEntityId('page'),
        sectionId: targetSectionId,
        title: imported.title,
        content: imported.content,
        pinned: false,
        order: pages.length,
        createdAt: now,
        updatedAt: now,
        revision: 0,
        contentHash: computeContentHash(imported.content),
      };
      const saved = await storage.savePage(newPage);
      setPages((prev) => [saved, ...prev]);
      setActivePageId(saved.id);
      if (window.innerWidth <= 900) {
        setIsMobileDrawerOpen(false);
      }
    },
    [activeSectionId, pages.length, sections]
  );

  const handleImportMdFiles = useCallback(
    async (files: FileList) => {
      for (const file of Array.from(files)) {
        await handleImportSingleMd(file);
      }
    },
    [handleImportSingleMd]
  );

  const handleSaveSyncConfig = useCallback(async (nextConfig: SyncConfig) => {
    const storage = storageRef.current;
    if (!storage) return;
    const prev = syncConfigRef.current;
    const targetChanged =
      nextConfig.provider !== prev.provider ||
      (nextConfig.gistId?.trim() || '') !== (prev.gistId?.trim() || '') ||
      (nextConfig.httpEndpoint?.trim() || '') !== (prev.httpEndpoint?.trim() || '');
    const normalized: SyncConfig = targetChanged
      ? {
          ...nextConfig,
          lastEtag: undefined,
          vaultEpoch: 0,
          lastSyncedRevision: 0,
          lastSyncedHashes: {},
        }
      : nextConfig;
    const saved = await storage.saveSyncConfig(normalized);
    setSyncConfig(saved);
  }, []);

  const handleTestSyncConnection = useCallback(async (config: SyncConfig) => {
    if (!syncServiceRef.current) {
      return { ok: false, message: 'Eşitleme servisi henüz hazır değil.' };
    }
    return syncServiceRef.current.testConnection(config);
  }, []);

  const handleReplaceLocalFromCloud = useCallback(
    async (overrideConfig?: SyncConfig): Promise<SyncResult | null> => {
      const syncService = syncServiceRef.current;
      const storage = storageRef.current;
      if (!syncService || !storage || !syncService.replaceLocalFromCloud) return null;

      await saveManagerRef.current?.flush();
      const effectiveCfg = overrideConfig ?? syncConfig;
      if (effectiveCfg.provider === 'none') {
        setIsSyncModalOpen(true);
        return null;
      }

      if (overrideConfig) {
        const saved = await storage.saveSyncConfig(overrideConfig);
        setSyncConfig(saved);
      }

      const result = await syncService.replaceLocalFromCloud();
      setConflicts([]);
      await refreshFromStorage(null);
      setPendingSyncCount(0);
      return result;
    },
    [refreshFromStorage, syncConfig]
  );

  const handleExportVaultJson = useCallback(async () => {
    if (!syncServiceRef.current) {
      throw new Error('Eşitleme servisi henüz hazır değil.');
    }
    return syncServiceRef.current.exportVaultJson();
  }, []);

  const handleImportVaultJson = useCallback(
    async (rawJson: string) => {
      if (!syncServiceRef.current) {
        throw new Error('Eşitleme servisi henüz hazır değil.');
      }
      const res = await syncServiceRef.current.importVaultJson(rawJson);
      await refreshFromStorage(activePageId);
      return res;
    },
    [activePageId, refreshFromStorage]
  );

  const activeSectionPages = useMemo(() => {
    if (!activeSectionId) return activePage ? [activePage] : [];
    return pages
      .filter((p) => !p.deletedAt && p.sectionId === activeSectionId)
      .sort((a, b) => a.order - b.order);
  }, [pages, activeSectionId, activePage]);

  const handleOpenPdfModal = useCallback(() => {
    if (!activePage) return;
    setIsPdfModalOpen(true);
  }, [activePage]);

  const handleConfirmPdfExport = useCallback(
    (options: PdfExportOptions) => {
      if (!activePage) return;
      const targetPages =
        options.scope === 'section' && activeSectionPages.length > 0
          ? activeSectionPages
          : [activePage];

      const breadcrumb = [activeNotebook?.title, activeSection?.title]
        .filter(Boolean)
        .join(' › ');

      const bgColor = options.paperStyle === 'current-theme' ? effectiveBgHex : '#FFFFFF';
      const textColor =
        options.paperStyle === 'current-theme' && isDarkColor(effectiveBgHex)
          ? '#F3F4F6'
          : '#111827';

      setIsPdfModalOpen(false);
      setPrintSnapshot({
        pages: targetPages.map((p) => ({
          title: p.title || 'Adsız Not',
          updatedAt: p.updatedAt,
          html: renderMarkdownWithLatex(p.content),
        })),
        breadcrumb,
        paperStyle: options.paperStyle,
        bgColor,
        textColor,
        includeHeader: options.includeHeader,
      });

      const jobTitle =
        options.scope === 'section'
          ? activeSection?.title || activePage.title || 'Bölüm Notları'
          : activePage.title || 'Adsız Not';
      const jobPage: Page = { ...activePage, title: jobTitle };

      const waitFonts =
        typeof document !== 'undefined' && document.fonts?.ready
          ? document.fonts.ready.catch(() => undefined)
          : Promise.resolve();

      void waitFonts.then(() => {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.setTimeout(() => {
              exportNoteToPdf(jobPage);
            }, 80);
          });
        });
      });
    },
    [activePage, activeSectionPages, activeNotebook?.title, activeSection?.title, effectiveBgHex],
  );

  // Global keyboard shortcut: Ctrl+K / Ctrl+Shift+F opens SearchModal
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const handleSelectSearchResult = useCallback(
    (pageId: string, query: string, matchIndex: number) => {
      const target = pages.find((p) => p.id === pageId);
      if (target) {
        const sec = sections.find((s) => s.id === target.sectionId);
        if (sec) {
          setActiveSectionId(sec.id);
          setActiveNotebookId(sec.notebookId);
        }
      }
      setActivePageId(pageId);
      setFindRequest({ query, matchIndex, nonce: Date.now() });
      if (window.innerWidth <= 900) {
        setIsMobileDrawerOpen(false);
      }
    },
    [pages, sections],
  );

  useEffect(() => {
    const onBeforePrint = () => {
      if (!activePage || printSnapshot) return;
      const breadcrumb = [activeNotebook?.title, activeSection?.title]
        .filter(Boolean)
        .join(' › ');
      setPrintSnapshot({
        pages: [
          {
            title: activePage.title || 'Adsız Not',
            updatedAt: activePage.updatedAt,
            html: renderMarkdownWithLatex(activePage.content),
          },
        ],
        breadcrumb,
        paperStyle: 'onenote-white',
        bgColor: '#FFFFFF',
        textColor: '#111827',
        includeHeader: true,
      });
    };
    window.addEventListener('beforeprint', onBeforePrint);
    return () => window.removeEventListener('beforeprint', onBeforePrint);
  }, [activePage, activeNotebook?.title, activeSection?.title, printSnapshot]);

  return (
    <>
    <div
      className="defterim-shell"
      data-testid="defterim-app"
      onKeyDown={(e) => {
        if (e.defaultPrevented) return;
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'a') {
          return;
        }
        const target = e.target instanceof HTMLElement ? e.target : null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            target.closest('.cm-content') ||
            target.closest('.defterim-read-pane'))
        ) {
          return;
        }
        e.preventDefault();
      }}
    >
      <style>{`
        @keyframes defterimSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        .defterim-spin {
          animation: defterimSpin 1s linear infinite;
        }
        .defterim-mobile-only-btn {
          display: none !important;
        }
        .defterim-drawer-pane {
          display: flex;
          flex-shrink: 0;
          height: 100%;
        }
        @media (max-width: 900px) {
          .defterim-mobile-only-btn {
            display: inline-flex !important;
          }
          .defterim-hide-mobile {
            display: none !important;
          }
          .defterim-drawer-pane {
            width: min(520px, 94vw);
            max-width: 94vw;
            overflow: hidden;
          }
          .defterim-drawer-pane > aside {
            width: 44% !important;
            min-width: 142px !important;
          }
          .defterim-drawer-pane > section {
            width: 56% !important;
            flex: 1 1 auto !important;
            min-width: 168px !important;
          }
        }
        @media (max-width: 520px) {
          .defterim-hide-sm {
            display: none !important;
          }
          .defterim-topbar-row {
            padding: 0 8px !important;
            gap: 6px !important;
          }
          [data-testid="save-status-badge"] {
            padding: 3px 8px !important;
            font-size: 11.5px !important;
          }
        }
        @media (max-width: 420px) {
          .defterim-hide-xs {
            display: none !important;
          }
        }
      `}</style>

      <StatusAndSyncBar
        saveState={saveState}
        saveDetail={saveDetail}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        lastSyncedAt={syncConfig.lastSyncedAt}
        syncProvider={syncConfig.provider}
        conflicts={conflicts}
        activeNotebookTitle={activeNotebook?.title}
        activeSectionTitle={activeSection?.title}
        activePageTitle={activePage?.title}
        effectiveBgHex={effectiveBgHex}
        isMobileDrawerOpen={isMobileDrawerOpen}
        onToggleMobileDrawer={() => setIsMobileDrawerOpen((v) => !v)}
        onSyncNow={() => {
          void handleSyncNow();
        }}
        onOpenSyncSettings={() => setIsSyncModalOpen(true)}
        onOpenBackgroundPicker={() => setIsBgPickerOpen(true)}
        onOpenSearch={() => setIsSearchOpen(true)}
        onOpenPdfExport={handleOpenPdfModal}
        canExportPdf={Boolean(activePage)}
        onDismissConflict={(copyId) =>
          setConflicts((prev) => prev.filter((c) => c.conflictCopyId !== copyId))
        }
        onSelectPage={handleSelectPage}
      />

      <main className="defterim-workspace">
        {/* Mobil çekmece arka plan karartması */}
        <div
          className={`mobile-drawer-backdrop ${isMobileDrawerOpen ? 'is-open' : ''}`}
          onClick={() => setIsMobileDrawerOpen(false)}
          aria-hidden={!isMobileDrawerOpen}
        />

        {/* Sol 2 Panel: Not Defterleri/Bölümler + Sayfa Listesi */}
        <div className={`defterim-drawer-pane ${isMobileDrawerOpen ? 'is-open' : ''}`}>
          <NotebookSidebar
            notebooks={notebooks}
            sections={sections}
            activeNotebookId={activeNotebookId}
            activeSectionId={activeSectionId}
            canInstallPwa={canInstallPwa}
            isStandalonePwa={isStandalonePwa}
            onSelectNotebook={handleSelectNotebook}
            onCreateNotebook={handleCreateNotebook}
            onRenameNotebook={handleRenameNotebook}
            onDeleteNotebook={handleDeleteNotebook}
            onSelectSection={handleSelectSection}
            onCreateSection={handleCreateSection}
            onRenameSection={handleRenameSection}
            onDeleteSection={handleDeleteSection}
            onOpenBackgroundPicker={() => setIsBgPickerOpen(true)}
            onOpenSyncSettings={() => setIsSyncModalOpen(true)}
            onInstallPwa={() => {
              void handleInstallPwa();
            }}
          />

          <PageListPane
            pages={visiblePages}
            activePageId={activePageId}
            activeSection={activeSection}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSelectPage={handleSelectPage}
            onCreatePage={() => {
              void handleCreatePage();
            }}
            onDeletePage={(id) => {
              void handleDeletePage(id);
            }}
            onTogglePinPage={(id) => {
              void handleTogglePinPage(id);
            }}
            onImportMdFiles={(files) => {
              void handleImportMdFiles(files);
            }}
          />
        </div>

        {/* Sağ Tuval: Worker B NoteEditor */}
        <div className="defterim-canvas-pane">
          {!isReady ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-muted)',
                fontSize: '14px',
              }}
            >
              Defterim yükleniyor...
            </div>
          ) : (
            <NoteEditor
              page={activePage}
              backgroundColor={effectiveBgHex}
              fontSizePx={theme.fontSizePx}
              lineWidthMode={theme.lineWidthMode}
              saveState={saveState}
              viewMode={viewMode}
              findRequest={findRequest}
              onClearFind={() => setFindRequest(null)}
              onContentChange={handleContentChange}
              onTitleChange={handleTitleChange}
              onBackgroundChange={handlePageBackgroundChange}
              onViewModeChange={setViewMode}
              onImportMd={(file: File) => {
                void handleImportSingleMd(file);
              }}
              onExportMd={exportMarkdownFile}
              onExportPdf={handleOpenPdfModal}
              onOpenBackgroundPicker={() => setIsBgPickerOpen(true)}
            />
          )}
        </div>
      </main>

      <BackgroundPickerPopover
        isOpen={isBgPickerOpen}
        onClose={() => setIsBgPickerOpen(false)}
        theme={theme}
        activePage={activePage}
        onUpdateTheme={(patch) => {
          void handleUpdateTheme(patch);
        }}
        onUpdatePageBackground={handlePageBackgroundChange}
      />

      <SyncSettingsModal
        isOpen={isSyncModalOpen}
        onClose={() => setIsSyncModalOpen(false)}
        syncConfig={syncConfig}
        saveState={saveState}
        saveDetail={saveDetail}
        onSaveConfig={handleSaveSyncConfig}
        onTestConnection={handleTestSyncConnection}
        onSyncNow={handleSyncNow}
        onReplaceLocalFromCloud={handleReplaceLocalFromCloud}
        onExportVaultJson={handleExportVaultJson}
        onImportVaultJson={handleImportVaultJson}
      />

      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        pages={pages}
        sections={sections}
        notebooks={notebooks}
        activePageId={activePageId}
        onSelectResult={handleSelectSearchResult}
      />

      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        activePage={activePage}
        sectionPages={activeSectionPages}
        notebookTitle={activeNotebook?.title}
        sectionTitle={activeSection?.title}
        effectiveBgHex={effectiveBgHex}
        onConfirmExport={handleConfirmPdfExport}
      />
    </div>

    <div
      className="defterim-print-sheet note-prose"
      data-testid="pdf-print-sheet"
      data-print-theme={printSnapshot?.paperStyle === 'current-theme' ? 'current' : 'white'}
      data-print-dark={isDarkPrint ? 'true' : 'false'}
      style={
        printSnapshot
          ? ({
              '--print-bg-color': printSnapshot.bgColor,
              '--print-text-color': printSnapshot.textColor,
            } as React.CSSProperties)
          : undefined
      }
      aria-hidden="true"
    >
      {printSnapshot &&
        printSnapshot.pages.map((pSnap, idx) => (
          <div
            key={`${pSnap.title}-${idx}`}
            className={idx > 0 ? 'defterim-print-page-break' : undefined}
          >
            {printSnapshot.includeHeader && (
              <div className="defterim-print-header">
                {printSnapshot.breadcrumb && (
                  <div className="defterim-print-breadcrumb">{printSnapshot.breadcrumb}</div>
                )}
                <h1 className="defterim-print-title">{pSnap.title}</h1>
                <div className="defterim-print-meta">
                  {new Intl.DateTimeFormat('tr-TR', {
                    day: '2-digit',
                    month: 'long',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(pSnap.updatedAt))}
                </div>
              </div>
            )}
            <div dangerouslySetInnerHTML={{ __html: pSnap.html }} />
          </div>
        ))}
    </div>
    </>
  );
};

export default App;
