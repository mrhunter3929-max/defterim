import type {
  CloudSyncProvider,
  Notebook,
  Page,
  Section,
  SyncVault,
  ThemeSettings,
} from '../types/models';
import {
  compressToBase64,
  decompressFromBase64,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  type SyncPayloadEncoding,
} from './compression';

const GITHUB_API_BASE = 'https://api.github.com';
const VAULT_FILENAME = 'defterim-vault.json';
const MANIFEST_FILENAME = 'defterim-manifest.json';
const INDEX_FILENAME = 'defterim-index.json';
const PAGE_FILE_PREFIX = 'defterim-page-';

const TEST_TIMEOUT_MS = 25_000;
const PULL_TIMEOUT_MS = 45_000;
const PUSH_TIMEOUT_MS = 60_000;
const MAX_PATCH_BATCH_BYTES = 250 * 1024;
const DECOMPRESS_CONCURRENCY = 3;

interface GistFileEntry {
  filename?: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}

interface GistApiResponse {
  id: string;
  updated_at?: string;
  files?: Record<string, GistFileEntry | undefined>;
}

interface ChunkManifest {
  version: 1;
  partCount: number;
  exportedAt: number;
  totalBytes: number;
}

interface V2PageIndexEntry {
  id: string;
  file: string;
  sig: string;
  contentHash: string;
  updatedAt: number;
  deletedAt?: number;
}

interface V2VaultIndex {
  formatVersion: 2;
  schemaVersion: 1;
  deviceId: string;
  exportedAt: number;
  vaultRevision: number;
  vaultEpoch: number;
  notebooks: Notebook[];
  sections: Section[];
  theme: ThemeSettings;
  pages: V2PageIndexEntry[];
}

interface V2CompressedPageFile {
  v: 2;
  e: SyncPayloadEncoding;
  d: string;
}

export interface GitHubGistProviderOptions {
  token: string;
  gistId?: string;
  fetchFn?: typeof fetch;
}

export function sanitizeVaultForSync(vault: SyncVault): SyncVault {
  return {
    schemaVersion: 1,
    deviceId: String(vault.deviceId || ''),
    exportedAt: Number(vault.exportedAt || Date.now()),
    vaultRevision: Number(vault.vaultRevision || 0),
    vaultEpoch: Number(vault.vaultEpoch || 0),
    notebooks: Array.isArray(vault.notebooks) ? vault.notebooks.map((n) => ({ ...n })) : [],
    sections: Array.isArray(vault.sections) ? vault.sections.map((s) => ({ ...s })) : [],
    pages: Array.isArray(vault.pages) ? vault.pages.map((p) => ({ ...p })) : [],
    theme: {
      appBackgroundColor: vault.theme?.appBackgroundColor ?? '#FAF7F0',
      sidebarAccentColor: vault.theme?.sidebarAccentColor ?? '#7719AA',
      fontSizePx: vault.theme?.fontSizePx ?? 16,
      lineWidthMode: vault.theme?.lineWidthMode ?? 'comfortable',
      updatedAt: vault.theme?.updatedAt ?? 0,
      revision: vault.theme?.revision ?? 1,
    },
  };
}

export function pageFileName(pageId: string): string {
  const safeId = pageId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${PAGE_FILE_PREFIX}${safeId}.json`;
}

export function pageSyncSignature(page: Page): string {
  return [
    page.contentHash ?? '',
    page.title ?? '',
    page.sectionId ?? '',
    page.backgroundColor ?? '',
    page.pinned ? '1' : '0',
    String(page.order ?? 0),
    String(page.updatedAt ?? 0),
    String(page.deletedAt ?? 0),
  ].join('|');
}

function isObsoleteLegacyFile(filename: string): boolean {
  return (
    filename === VAULT_FILENAME ||
    filename === MANIFEST_FILENAME ||
    /^defterim-part-\d+\.json$/.test(filename)
  );
}

export class GitHubGistProvider implements CloudSyncProvider {
  readonly type = 'github-gist' as const;
  private token: string;
  private gistId?: string;
  private fetchFn: typeof fetch;
  private lastKnownRemoteFiles = new Set<string>();
  private lastRemotePageSignatures = new Map<string, string>();

  constructor(options: GitHubGistProviderOptions) {
    this.token = options.token.trim();
    this.gistId = options.gistId?.trim() || undefined;
    this.fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  getGistId(): string | undefined {
    return this.gistId;
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...extra,
    };
  }

  private async readGistFileContent(file: GistFileEntry | undefined): Promise<string | null> {
    if (!file) return null;

    if (file.truncated === true && file.raw_url) {
      const { response: rawRes, text } = await fetchTextWithTimeout(
        this.fetchFn,
        file.raw_url,
        { method: 'GET', cache: 'no-store' },
        PULL_TIMEOUT_MS,
        'Sayfa indirme',
      );
      if (!rawRes.ok) {
        throw new Error(`Gist ham dosyası indirilemedi (HTTP ${rawRes.status}).`);
      }
      return text;
    }

    if (typeof file.content === 'string') {
      return file.content;
    }

    if (file.raw_url) {
      const { response: rawRes, text } = await fetchTextWithTimeout(
        this.fetchFn,
        file.raw_url,
        { method: 'GET', cache: 'no-store' },
        PULL_TIMEOUT_MS,
        'Sayfa indirme',
      );
      if (!rawRes.ok) {
        throw new Error(`Gist dosyası indirilemedi (HTTP ${rawRes.status}).`);
      }
      return text;
    }

    return null;
  }

  private async parseV2PageFile(raw: string): Promise<Page> {
    const parsed = JSON.parse(raw) as Partial<V2CompressedPageFile> & Partial<Page>;
    if (
      parsed &&
      parsed.v === 2 &&
      (parsed.e === 'gzip+b64' || parsed.e === 'plain') &&
      typeof parsed.d === 'string'
    ) {
      const jsonText = await decompressFromBase64(parsed.d, parsed.e);
      return JSON.parse(jsonText) as Page;
    }
    return parsed as Page;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.token) {
      return {
        ok: false,
        message: 'GitHub kişisel erişim belirteci (PAT) girilmedi.',
      };
    }

    try {
      const { response: userRes, data: userData } = await fetchJsonWithTimeout<{ login?: string }>(
        this.fetchFn,
        `${GITHUB_API_BASE}/user`,
        {
          method: 'GET',
          cache: 'no-store',
          headers: this.buildHeaders(),
        },
        TEST_TIMEOUT_MS,
        'Bağlantı testi',
      );

      if (userRes.status === 401 || userRes.status === 403) {
        return {
          ok: false,
          message: 'GitHub belirteci geçersiz veya Gist yetkisi eksik.',
        };
      }

      if (!userRes.ok) {
        return {
          ok: false,
          message: `GitHub bağlantısı başarısız oldu (HTTP ${userRes.status}).`,
        };
      }

      if (this.gistId) {
        const { response: gistRes } = await fetchTextWithTimeout(
          this.fetchFn,
          `${GITHUB_API_BASE}/gists/${this.gistId}`,
          {
            method: 'GET',
            cache: 'no-store',
            headers: this.buildHeaders(),
          },
          TEST_TIMEOUT_MS,
          'Bağlantı testi',
        );
        if (!gistRes.ok) {
          return {
            ok: false,
            message: `Belirtilen Gist bulunamadı veya erişilemiyor (${this.gistId}, HTTP ${gistRes.status}).`,
          };
        }
      }

      const userLabel = userData?.login ? `@${userData.login}` : 'GitHub';
      return {
        ok: true,
        message: this.gistId
          ? `${userLabel} hesabı ve hedef Gist doğrulandı.`
          : `${userLabel} hesabı doğrulandı. İlk eşitlemede yeni gizli Gist oluşturulacak.`,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        message: `GitHub bağlantı hatası: ${detail}`,
      };
    }
  }

  async pull(options?: {
    ifNoneMatch?: string;
    onProgress?: (detail: string) => void;
  }): Promise<{
    vault: SyncVault | null;
    etag?: string;
    notModified?: boolean;
  }> {
    if (!this.token) {
      throw new Error('GitHub belirteci tanımlı değil.');
    }
    if (!this.gistId) {
      return { vault: null };
    }

    options?.onProgress?.('1/3 Buluttan dizin alınıyor...');

    const extraHeaders: Record<string, string> = {};
    if (options?.ifNoneMatch) {
      extraHeaders['If-None-Match'] = options.ifNoneMatch;
    }

    const { response: res, data } = await fetchJsonWithTimeout<GistApiResponse>(
      this.fetchFn,
      `${GITHUB_API_BASE}/gists/${this.gistId}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: this.buildHeaders(extraHeaders),
      },
      PULL_TIMEOUT_MS,
      'Buluttan indirme',
    );

    if (res.status === 304) {
      return {
        vault: null,
        etag: options?.ifNoneMatch,
        notModified: true,
      };
    }

    if (res.status === 404) {
      this.lastKnownRemoteFiles.clear();
      this.lastRemotePageSignatures.clear();
      return { vault: null };
    }

    if (!res.ok) {
      throw new Error(`GitHub Gist çekme hatası (HTTP ${res.status}).`);
    }

    const etag = res.headers?.get?.('ETag') ?? undefined;
    const files = data?.files ?? {};

    this.lastKnownRemoteFiles = new Set(Object.keys(files));
    this.lastRemotePageSignatures.clear();

    // v2 per-page delta + gzip format
    const indexRaw = await this.readGistFileContent(files[INDEX_FILENAME]);
    if (indexRaw) {
      let parsedIndex: Partial<V2VaultIndex> | null = null;
      try {
        parsedIndex = JSON.parse(indexRaw) as Partial<V2VaultIndex>;
      } catch {
        parsedIndex = null;
      }

      if (parsedIndex && parsedIndex.formatVersion === 2 && Array.isArray(parsedIndex.pages)) {
        const entries = parsedIndex.pages;
        options?.onProgress?.(`2/3 Sayfalar indiriliyor ve açılıyor (0/${entries.length})...`);

        // Process in bounded batches to prevent low-memory Android WebView DecompressionStream stalls
        const loadedPages: Array<{ entry: V2PageIndexEntry; page: Page }> = [];
        for (let i = 0; i < entries.length; i += DECOMPRESS_CONCURRENCY) {
          const slice = entries.slice(i, i + DECOMPRESS_CONCURRENCY);
          const batchResults = await Promise.all(
            slice.map(async (entry) => {
              const pageFile = files[entry.file];
              const raw = await this.readGistFileContent(pageFile);
              if (raw === null) {
                throw new Error(`Sayfa dosyası eksik (${entry.file}).`);
              }
              const page = await this.parseV2PageFile(raw);
              return { entry, page };
            }),
          );
          loadedPages.push(...batchResults);
          options?.onProgress?.(
            `2/3 Sayfalar indiriliyor ve açılıyor (${loadedPages.length}/${entries.length})...`,
          );
        }

        const pages: Page[] = [];
        for (const { entry, page } of loadedPages) {
          pages.push(page);
          this.lastRemotePageSignatures.set(page.id, entry.sig || pageSyncSignature(page));
        }

        const vault = sanitizeVaultForSync({
          schemaVersion: 1,
          deviceId: String(parsedIndex.deviceId ?? ''),
          exportedAt: Number(parsedIndex.exportedAt ?? Date.now()),
          vaultRevision: Number(parsedIndex.vaultRevision ?? 0),
          vaultEpoch: Number(parsedIndex.vaultEpoch ?? 0),
          notebooks: Array.isArray(parsedIndex.notebooks) ? parsedIndex.notebooks : [],
          sections: Array.isArray(parsedIndex.sections) ? parsedIndex.sections : [],
          pages,
          theme: parsedIndex.theme as ThemeSettings,
        });

        return {
          vault,
          etag: etag ?? data?.updated_at,
        };
      }
    }

    // Legacy v1 fallback (single file or chunked manifest + parts)
    options?.onProgress?.('2/3 Eski kasa indiriliyor...');
    const manifestRaw = await this.readGistFileContent(files[MANIFEST_FILENAME]);
    const singleRaw = await this.readGistFileContent(files[VAULT_FILENAME]);

    let parsedSingle: (SyncVault & { chunked?: boolean }) | null = null;
    if (singleRaw) {
      try {
        parsedSingle = JSON.parse(singleRaw) as SyncVault & { chunked?: boolean };
      } catch {
        parsedSingle = null;
      }
    }

    let parsedManifest: ChunkManifest | null = null;
    if (manifestRaw) {
      try {
        parsedManifest = JSON.parse(manifestRaw) as ChunkManifest;
      } catch {
        parsedManifest = null;
      }
    }

    // Prefer single file if it is an actual vault and newer than any older manifest
    if (
      parsedSingle &&
      !parsedSingle.chunked &&
      Array.isArray(parsedSingle.pages) &&
      (!parsedManifest || (parsedSingle.exportedAt ?? 0) >= (parsedManifest.exportedAt ?? 0))
    ) {
      return {
        vault: sanitizeVaultForSync(parsedSingle),
        etag: etag ?? data?.updated_at,
      };
    }

    if (parsedManifest && parsedManifest.partCount > 0) {
      const partIndices = Array.from({ length: parsedManifest.partCount }, (_, i) => i);
      const parts = await Promise.all(
        partIndices.map(async (i) => {
          const partFile = files[`defterim-part-${i}.json`];
          const partText = await this.readGistFileContent(partFile);
          if (partText === null) {
            throw new Error(`Parçalı Gist verisi eksik (defterim-part-${i}.json).`);
          }
          return partText;
        }),
      );

      const fullJson = parts.join('');
      const assembled = JSON.parse(fullJson) as SyncVault;
      return {
        vault: sanitizeVaultForSync(assembled),
        etag: etag ?? data?.updated_at,
      };
    }

    if (parsedSingle && !parsedSingle.chunked && Array.isArray(parsedSingle.pages)) {
      return {
        vault: sanitizeVaultForSync(parsedSingle),
        etag: etag ?? data?.updated_at,
      };
    }

    return {
      vault: null,
      etag: etag ?? data?.updated_at,
    };
  }

  async push(
    vault: SyncVault,
    _etag?: string,
    options?: {
      forceFull?: boolean;
      onProgress?: (detail: string) => void;
    },
  ): Promise<{ remoteId: string; etag?: string }> {
    if (!this.token) {
      throw new Error('GitHub belirteci tanımlı değil.');
    }

    const sanitized = sanitizeVaultForSync(vault);
    const isUpdate = Boolean(this.gistId);
    const forceFull =
      !isUpdate || Boolean(options?.forceFull) || this.lastKnownRemoteFiles.size === 0;

    const indexPages: V2PageIndexEntry[] = [];
    const activePageFiles = new Set<string>();
    const nextSignatures = new Map<string, string>();

    const pagesToUpload: Array<{ page: Page; fileName: string; sig: string }> = [];

    for (const page of sanitized.pages) {
      const fileName = pageFileName(page.id);
      const sig = pageSyncSignature(page);
      activePageFiles.add(fileName);
      nextSignatures.set(page.id, sig);
      indexPages.push({
        id: page.id,
        file: fileName,
        sig,
        contentHash: page.contentHash,
        updatedAt: page.updatedAt,
        ...(page.deletedAt ? { deletedAt: page.deletedAt } : {}),
      });

      const needsUpload =
        forceFull ||
        !this.lastKnownRemoteFiles.has(fileName) ||
        this.lastRemotePageSignatures.get(page.id) !== sig;

      if (needsUpload) {
        pagesToUpload.push({ page, fileName, sig });
      }
    }

    const compressedEntries: Array<{ fileName: string; content: string }> = [];
    if (pagesToUpload.length > 0) {
      options?.onProgress?.(`Değişiklikler sıkıştırılıyor (${pagesToUpload.length} sayfa)...`);
    }
    for (let i = 0; i < pagesToUpload.length; i += DECOMPRESS_CONCURRENCY) {
      const slice = pagesToUpload.slice(i, i + DECOMPRESS_CONCURRENCY);
      const batch = await Promise.all(
        slice.map(async ({ page, fileName }) => {
          const compressed = await compressToBase64(JSON.stringify(page));
          const envelope: V2CompressedPageFile = {
            v: 2,
            e: compressed.encoding,
            d: compressed.data,
          };
          return { fileName, content: JSON.stringify(envelope) };
        }),
      );
      compressedEntries.push(...batch);
    }

    const indexPayload: V2VaultIndex = {
      formatVersion: 2,
      schemaVersion: 1,
      deviceId: sanitized.deviceId,
      exportedAt: sanitized.exportedAt,
      vaultRevision: sanitized.vaultRevision,
      vaultEpoch: sanitized.vaultEpoch ?? 0,
      notebooks: sanitized.notebooks,
      sections: sanitized.sections,
      theme: sanitized.theme,
      pages: indexPages,
    };
    const indexEntry = { content: JSON.stringify(indexPayload) };

    const deletions: Record<string, null> = {};
    if (isUpdate) {
      for (const existingName of this.lastKnownRemoteFiles) {
        if (
          isObsoleteLegacyFile(existingName) ||
          (existingName.startsWith(PAGE_FILE_PREFIX) && !activePageFiles.has(existingName))
        ) {
          deletions[existingName] = null;
        }
      }
    }

    const encoder = new TextEncoder();
    const sendGistRequest = async (
      requestFiles: Record<string, { content: string } | null>,
      forceCreate: boolean,
      progressLabel: string,
    ): Promise<GistApiResponse & { __etag?: string }> => {
      options?.onProgress?.(progressLabel);
      const targetUrl = forceCreate
        ? `${GITHUB_API_BASE}/gists`
        : `${GITHUB_API_BASE}/gists/${this.gistId}`;
      const method = forceCreate ? 'POST' : 'PATCH';
      const payload = forceCreate
        ? {
            description: 'Defterim Not Defteri — Bulut Eşitleme Kasası',
            public: false,
            files: requestFiles,
          }
        : { files: requestFiles };
      const bodyStr = JSON.stringify(payload);
      const payloadBytes = encoder.encode(bodyStr).byteLength;
      const fileCount = Object.keys(requestFiles).length;
      const stepLabel = `Buluta yükleme (${fileCount} dosya, ${Math.max(1, Math.round(payloadBytes / 1024))} KB)`;

      const { response: res, data } = await fetchJsonWithTimeout<GistApiResponse>(
        this.fetchFn,
        targetUrl,
        {
          method,
          headers: this.buildHeaders({
            'Content-Type': 'application/json',
          }),
          body: bodyStr,
        },
        PUSH_TIMEOUT_MS,
        stepLabel,
      );

      if (!res.ok || !data) {
        throw new Error(`GitHub Gist yükleme hatası (HTTP ${res.status}).`);
      }

      if (forceCreate || !this.gistId) {
        this.gistId = data.id;
      }
      const responseEtag = res.headers?.get?.('ETag') ?? data.updated_at;
      return { ...data, __etag: responseEtag };
    };

    const totalBytes =
      encoder.encode(indexEntry.content).byteLength +
      compressedEntries.reduce(
        (sum, entry) => sum + encoder.encode(entry.content).byteLength,
        0,
      );

    let lastResponse: GistApiResponse & { __etag?: string };

    if (totalBytes <= MAX_PATCH_BATCH_BYTES || compressedEntries.length <= 1) {
      const singleFiles: Record<string, { content: string } | null> = {};
      for (const entry of compressedEntries) {
        singleFiles[entry.fileName] = { content: entry.content };
      }
      singleFiles[INDEX_FILENAME] = indexEntry;
      Object.assign(singleFiles, deletions);
      lastResponse = await sendGistRequest(
        singleFiles,
        !isUpdate,
        'Buluta yükleniyor (paket 1/1)...',
      );
    } else {
      // Split large multi-page pushes into <= 250 KB sequential batches so GitHub Gist stays responsive
      const batches: Array<Record<string, { content: string }>> = [];
      let currentBatch: Record<string, { content: string }> = {};
      let currentBatchBytes = 0;

      for (const entry of compressedEntries) {
        const entryBytes = encoder.encode(entry.content).byteLength;
        if (
          Object.keys(currentBatch).length > 0 &&
          currentBatchBytes + entryBytes > MAX_PATCH_BATCH_BYTES
        ) {
          batches.push(currentBatch);
          currentBatch = {};
          currentBatchBytes = 0;
        }
        currentBatch[entry.fileName] = { content: entry.content };
        currentBatchBytes += entryBytes;
      }
      if (Object.keys(currentBatch).length > 0) {
        batches.push(currentBatch);
      }

      const totalPackets = batches.length + 1;
      for (let i = 0; i < batches.length; i += 1) {
        const createHere = !isUpdate && i === 0;
        await sendGistRequest(
          batches[i],
          createHere,
          `Buluta yükleniyor (paket ${i + 1}/${totalPackets})...`,
        );
      }

      // Commit defterim-index.json + deletions atomically as the final PATCH
      const finalFiles: Record<string, { content: string } | null> = {
        [INDEX_FILENAME]: indexEntry,
        ...deletions,
      };
      lastResponse = await sendGistRequest(
        finalFiles,
        false,
        `Buluta yükleniyor (paket ${totalPackets}/${totalPackets})...`,
      );
    }

    this.lastKnownRemoteFiles = new Set([INDEX_FILENAME, ...activePageFiles]);
    this.lastRemotePageSignatures = nextSignatures;

    return {
      remoteId: lastResponse.id,
      etag: lastResponse.__etag,
    };
  }
}
