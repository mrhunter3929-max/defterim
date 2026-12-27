import type {
  CanvasViewMode,
  CloudSyncProvider,
  Notebook,
  Page,
  SaveState,
  Section,
  SyncConfig,
  SyncResult,
  ThemeSettings,
} from './models';

export interface StorageService {
  init(): Promise<void>;

  getNotebooks(includeDeleted?: boolean): Promise<Notebook[]>;
  saveNotebook(notebook: Notebook): Promise<Notebook>;
  deleteNotebook(notebookId: string): Promise<void>;

  getSections(notebookId?: string, includeDeleted?: boolean): Promise<Section[]>;
  saveSection(section: Section): Promise<Section>;
  deleteSection(sectionId: string): Promise<void>;

  getPages(sectionId?: string, includeDeleted?: boolean): Promise<Page[]>;
  getPage(pageId: string): Promise<Page | null>;
  savePage(page: Page): Promise<Page>;
  deletePage(pageId: string): Promise<void>;
  searchPages(query: string): Promise<Page[]>;

  getThemeSettings(): Promise<ThemeSettings>;
  saveThemeSettings(theme: ThemeSettings): Promise<ThemeSettings>;

  getSyncConfig(): Promise<SyncConfig>;
  saveSyncConfig(config: SyncConfig): Promise<SyncConfig>;

  flush(): Promise<void>;
  clearWorkspaceData?(): Promise<void>;
  getDirtyBufferCount(): number;
  recordDirtyBuffer(page: Page): void;
  replayDirtyBuffers(): Promise<number>;
}

export interface SyncService {
  syncNow(reason?: 'manual' | 'auto' | 'online'): Promise<SyncResult>;
  replaceLocalFromCloud?(): Promise<SyncResult>;
  getProvider(config?: SyncConfig): CloudSyncProvider | null;
  testConnection(config: SyncConfig): Promise<{ ok: boolean; message: string }>;
  exportVaultJson(): Promise<string>;
  importVaultJson(rawJson: string): Promise<{ importedPages: number; conflicts: number }>;
  resolvePendingCount(): Promise<number>;
}

export interface ImportedMarkdownNote {
  title: string;
  content: string;
  fileName: string;
  sizeBytes: number;
}

export type ImportMarkdownFileFn = (file: File) => Promise<ImportedMarkdownNote>;
export type ExportMarkdownFileFn = (page: Page) => void;

export interface NoteFindRequest {
  query: string;
  matchIndex: number;
  nonce: number;
}

export interface NoteEditorProps {
  page: Page | null;
  backgroundColor: string;
  fontSizePx: number;
  lineWidthMode: 'comfortable' | 'wide';
  saveState: SaveState;
  viewMode: CanvasViewMode;
  findRequest?: NoteFindRequest | null;
  onClearFind?: () => void;
  onContentChange: (pageId: string, content: string) => void;
  onTitleChange: (pageId: string, title: string) => void;
  onBackgroundChange: (pageId: string, hexColor: string | undefined) => void;
  onViewModeChange: (mode: CanvasViewMode) => void;
  onImportMd: (file: File) => void;
  onExportMd: (page: Page) => void;
  onExportPdf?: (page: Page) => void;
  onOpenBackgroundPicker: () => void;
}

export interface LatexRenderResult {
  html: string;
  error: boolean;
  errorMessage?: string;
  source: string;
  displayMode: boolean;
}

export interface MarkdownRenderOptions {
  allowHtmlTags?: boolean;
  cacheEnabled?: boolean;
}
