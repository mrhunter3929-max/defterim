export type SaveState =
  | 'idle'
  | 'saving'
  | 'saved_local'
  | 'offline_saved'
  | 'syncing'
  | 'synced'
  | 'error';

export type SyncProviderType = 'none' | 'github-gist' | 'http-sync';

export type CanvasViewMode = 'live' | 'split' | 'read';

export interface Notebook {
  id: string;
  title: string;
  color: string;
  order: number;
  createdAt: number;
  updatedAt: number;
  revision: number;
  deletedAt?: number;
}

export interface Section {
  id: string;
  notebookId: string;
  title: string;
  color: string;
  order: number;
  createdAt: number;
  updatedAt: number;
  revision: number;
  deletedAt?: number;
}

export interface Page {
  id: string;
  sectionId: string;
  title: string;
  content: string;
  backgroundColor?: string;
  pinned: boolean;
  order: number;
  createdAt: number;
  updatedAt: number;
  revision: number;
  contentHash: string;
  deletedAt?: number;
}

export interface ThemeSettings {
  appBackgroundColor: string;
  sidebarAccentColor: string;
  fontSizePx: number;
  lineWidthMode: 'comfortable' | 'wide';
  updatedAt: number;
  revision: number;
}

export interface SyncConfig {
  provider: SyncProviderType;
  githubToken?: string;
  gistId?: string;
  httpEndpoint?: string;
  httpAuthToken?: string;
  autoSyncIntervalMs: number;
  lastSyncedAt?: number;
  lastSyncedRevision: number;
  vaultEpoch?: number;
  lastSyncedHashes: Record<string, string>;
  lastEtag?: string;
}

export interface SyncVault {
  schemaVersion: 1;
  deviceId: string;
  exportedAt: number;
  vaultRevision: number;
  vaultEpoch?: number;
  notebooks: Notebook[];
  sections: Section[];
  pages: Page[];
  theme: ThemeSettings;
}

export interface SyncConflict {
  pageId: string;
  originalTitle: string;
  conflictCopyId: string;
  conflictCopyTitle: string;
  detectedAt: number;
}

export interface SyncResult {
  pushed: number;
  pulled: number;
  conflicts: SyncConflict[];
  syncedAt: number;
  remoteId?: string;
}

export interface CloudSyncProvider {
  readonly type: SyncProviderType;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  pull(options?: {
    ifNoneMatch?: string;
    onProgress?: (detail: string) => void;
  }): Promise<{
    vault: SyncVault | null;
    etag?: string;
    notModified?: boolean;
  }>;
  push(
    vault: SyncVault,
    etag?: string,
    options?: {
      forceFull?: boolean;
      onProgress?: (detail: string) => void;
    },
  ): Promise<{ remoteId: string; etag?: string }>;
}

export interface DirtyBufferEntry {
  pageId: string;
  sectionId: string;
  title: string;
  content: string;
  backgroundColor?: string;
  updatedAt: number;
  contentHash: string;
}

export interface BootThemeSnapshot {
  appBackgroundColor: string;
  sidebarAccentColor: string;
  lastActivePageBackgroundColor?: string;
}
