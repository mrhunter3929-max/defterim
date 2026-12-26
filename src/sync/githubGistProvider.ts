import type { CloudSyncProvider, SyncVault } from '../types/models';

const GITHUB_API_BASE = 'https://api.github.com';
const CHUNK_BYTE_LIMIT = 800 * 1024;
const SINGLE_FILE_BYTE_LIMIT = 850 * 1024;
const VAULT_FILENAME = 'defterim-vault.json';
const MANIFEST_FILENAME = 'defterim-manifest.json';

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

function splitUtf8SafeChunks(text: string, maxBytesPerChunk: number): string[] {
  const encoder = new TextEncoder();
  if (encoder.encode(text).byteLength <= maxBytesPerChunk) {
    return [text];
  }

  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    // Conservative char estimate (1..3 bytes per UTF-16 code unit)
    let end = Math.min(text.length, start + Math.floor(maxBytesPerChunk / 3));
    if (end === start) {
      end = Math.min(text.length, start + 1);
    }

    // Grow greedily in larger steps when possible
    while (end < text.length) {
      const candidateEnd = Math.min(text.length, end + Math.floor(maxBytesPerChunk / 4));
      if (candidateEnd <= end) break;
      const candidateBytes = encoder.encode(text.slice(start, candidateEnd)).byteLength;
      if (candidateBytes <= maxBytesPerChunk) {
        end = candidateEnd;
      } else {
        break;
      }
    }

    // Fine-tune forward by smaller steps
    while (end < text.length) {
      const nextStep = Math.min(text.length, end + 4096);
      if (encoder.encode(text.slice(start, nextStep)).byteLength <= maxBytesPerChunk) {
        end = nextStep;
      } else {
        break;
      }
    }

    // Avoid splitting a UTF-16 surrogate pair
    if (end < text.length) {
      const prevCode = text.charCodeAt(end - 1);
      if (prevCode >= 0xd800 && prevCode <= 0xdbff) {
        end -= 1;
      }
    }

    chunks.push(text.slice(start, end));
    start = end;
  }

  return chunks;
}

export class GitHubGistProvider implements CloudSyncProvider {
  readonly type = 'github-gist' as const;
  private token: string;
  private gistId?: string;
  private fetchFn: typeof fetch;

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
      const rawRes = await this.fetchFn(file.raw_url, {
        method: 'GET',
      });
      if (!rawRes.ok) {
        throw new Error(`Gist ham dosyası indirilemedi (HTTP ${rawRes.status}).`);
      }
      return await rawRes.text();
    }

    if (typeof file.content === 'string') {
      return file.content;
    }

    if (file.raw_url) {
      const rawRes = await this.fetchFn(file.raw_url, {
        method: 'GET',
      });
      if (!rawRes.ok) {
        throw new Error(`Gist dosyası indirilemedi (HTTP ${rawRes.status}).`);
      }
      return await rawRes.text();
    }

    return null;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.token) {
      return {
        ok: false,
        message: 'GitHub kişisel erişim belirteci (PAT) girilmedi.',
      };
    }

    try {
      const userRes = await this.fetchFn(`${GITHUB_API_BASE}/user`, {
        method: 'GET',
        headers: this.buildHeaders(),
      });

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

      const userData = (await userRes.json()) as { login?: string };

      if (this.gistId) {
        const gistRes = await this.fetchFn(`${GITHUB_API_BASE}/gists/${this.gistId}`, {
          method: 'GET',
          headers: this.buildHeaders(),
        });
        if (!gistRes.ok) {
          return {
            ok: false,
            message: `Belirtilen Gist bulunamadı veya erişilemiyor (${this.gistId}, HTTP ${gistRes.status}).`,
          };
        }
      }

      const userLabel = userData.login ? `@${userData.login}` : 'GitHub';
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

  async pull(): Promise<{ vault: SyncVault | null; etag?: string }> {
    if (!this.token) {
      throw new Error('GitHub belirteci tanımlı değil.');
    }
    if (!this.gistId) {
      return { vault: null };
    }

    const res = await this.fetchFn(`${GITHUB_API_BASE}/gists/${this.gistId}`, {
      method: 'GET',
      headers: this.buildHeaders(),
    });

    if (res.status === 404) {
      return { vault: null };
    }

    if (!res.ok) {
      throw new Error(`GitHub Gist çekme hatası (HTTP ${res.status}).`);
    }

    const etag = res.headers?.get?.('ETag') ?? undefined;
    const data = (await res.json()) as GistApiResponse;
    const files = data.files ?? {};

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
        etag: etag ?? data.updated_at,
      };
    }

    if (parsedManifest && parsedManifest.partCount > 0) {
      const parts: string[] = [];
      for (let i = 0; i < parsedManifest.partCount; i += 1) {
        const partFile = files[`defterim-part-${i}.json`];
        const partText = await this.readGistFileContent(partFile);
        if (partText === null) {
          throw new Error(`Parçalı Gist verisi eksik (defterim-part-${i}.json).`);
        }
        parts.push(partText);
      }

      const fullJson = parts.join('');
      const assembled = JSON.parse(fullJson) as SyncVault;
      return {
        vault: sanitizeVaultForSync(assembled),
        etag: etag ?? data.updated_at,
      };
    }

    if (parsedSingle && !parsedSingle.chunked && Array.isArray(parsedSingle.pages)) {
      return {
        vault: sanitizeVaultForSync(parsedSingle),
        etag: etag ?? data.updated_at,
      };
    }

    return {
      vault: null,
      etag: etag ?? data.updated_at,
    };
  }

  async push(vault: SyncVault, _etag?: string): Promise<{ remoteId: string; etag?: string }> {
    if (!this.token) {
      throw new Error('GitHub belirteci tanımlı değil.');
    }

    const sanitized = sanitizeVaultForSync(vault);
    const json = JSON.stringify(sanitized);
    const byteLength = new TextEncoder().encode(json).byteLength;

    const files: Record<string, { content: string }> = {};

    if (byteLength <= SINGLE_FILE_BYTE_LIMIT) {
      files[VAULT_FILENAME] = { content: json };
    } else {
      const chunks = splitUtf8SafeChunks(json, CHUNK_BYTE_LIMIT);
      const manifest: ChunkManifest = {
        version: 1,
        partCount: chunks.length,
        exportedAt: sanitized.exportedAt,
        totalBytes: byteLength,
      };

      files[MANIFEST_FILENAME] = { content: JSON.stringify(manifest) };
      files[VAULT_FILENAME] = {
        content: JSON.stringify({
          chunked: true,
          exportedAt: sanitized.exportedAt,
        }),
      };

      chunks.forEach((chunk, index) => {
        files[`defterim-part-${index}.json`] = { content: chunk };
      });
    }

    const isUpdate = Boolean(this.gistId);
    const url = isUpdate ? `${GITHUB_API_BASE}/gists/${this.gistId}` : `${GITHUB_API_BASE}/gists`;
    const method = isUpdate ? 'PATCH' : 'POST';
    const body = isUpdate
      ? { files }
      : {
          description: 'Defterim Not Defteri — Bulut Eşitleme Kasası',
          public: false,
          files,
        };

    const res = await this.fetchFn(url, {
      method,
      headers: this.buildHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`GitHub Gist yükleme hatası (HTTP ${res.status}).`);
    }

    const data = (await res.json()) as GistApiResponse;
    this.gistId = data.id;
    const responseEtag = res.headers?.get?.('ETag') ?? data.updated_at;

    return {
      remoteId: data.id,
      etag: responseEtag,
    };
  }
}
