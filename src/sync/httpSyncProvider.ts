import type { CloudSyncProvider, SyncVault } from '../types/models';
import { fetchTextWithTimeout } from './compression';
import { sanitizeVaultForSync } from './githubGistProvider';

const HTTP_TIMEOUT_MS = 45_000;

export interface HttpSyncProviderOptions {
  endpoint: string;
  authToken?: string;
  fetchFn?: typeof fetch;
}

export class HttpSyncProvider implements CloudSyncProvider {
  readonly type = 'http-sync' as const;
  private endpoint: string;
  private authToken?: string;
  private fetchFn: typeof fetch;

  constructor(options: HttpSyncProviderOptions) {
    this.endpoint = options.endpoint.trim();
    this.authToken = options.authToken?.trim() || undefined;
    this.fetchFn = options.fetchFn ?? globalThis.fetch.bind(globalThis);
  }

  private buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extra,
    };
    if (this.authToken) {
      headers.Authorization = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    if (!this.endpoint) {
      return {
        ok: false,
        message: 'HTTP eşitleme uç noktası (URL) belirtilmedi.',
      };
    }

    try {
      const { response: res } = await fetchTextWithTimeout(
        this.fetchFn,
        this.endpoint,
        {
          method: 'GET',
          cache: 'no-store',
          headers: this.buildHeaders(),
        },
        HTTP_TIMEOUT_MS,
        'Bağlantı testi',
      );

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          message: 'HTTP eşitleme yetkilendirmesi başarısız (401/403).',
        };
      }

      if (res.status === 404 || res.ok) {
        return {
          ok: true,
          message: 'HTTP eşitleme sunucusuna erişim doğrulandı.',
        };
      }

      return {
        ok: false,
        message: `HTTP eşitleme sunucusu hata döndürdü (HTTP ${res.status}).`,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        message: `HTTP bağlantı hatası: ${detail}`,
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
    if (!this.endpoint) {
      throw new Error('HTTP eşitleme uç noktası tanımlı değil.');
    }

    options?.onProgress?.('1/2 Sunucudan notlar alınıyor...');

    const extraHeaders: Record<string, string> = {};
    if (options?.ifNoneMatch) {
      extraHeaders['If-None-Match'] = options.ifNoneMatch;
    }

    const { response: res, text: rawText } = await fetchTextWithTimeout(
      this.fetchFn,
      this.endpoint,
      {
        method: 'GET',
        cache: 'no-store',
        headers: this.buildHeaders(extraHeaders),
      },
      HTTP_TIMEOUT_MS,
      'Buluttan indirme',
    );

    if (res.status === 304) {
      return {
        vault: null,
        etag: options?.ifNoneMatch,
        notModified: true,
      };
    }

    if (res.status === 404 || res.status === 204) {
      return { vault: null };
    }

    if (!res.ok) {
      throw new Error(`HTTP çekme hatası (HTTP ${res.status}).`);
    }

    const headerEtag = res.headers?.get?.('ETag') ?? undefined;
    if (!rawText || !rawText.trim()) {
      return { vault: null, etag: headerEtag };
    }

    const parsed = JSON.parse(rawText) as unknown;

    if (parsed && typeof parsed === 'object' && 'vault' in parsed) {
      const envelope = parsed as { vault: SyncVault | null; etag?: string };
      return {
        vault: envelope.vault ? sanitizeVaultForSync(envelope.vault) : null,
        etag: envelope.etag ?? headerEtag,
      };
    }

    return {
      vault: sanitizeVaultForSync(parsed as SyncVault),
      etag: headerEtag,
    };
  }

  async push(
    vault: SyncVault,
    etag?: string,
    options?: {
      forceFull?: boolean;
      onProgress?: (detail: string) => void;
    },
  ): Promise<{ remoteId: string; etag?: string }> {
    if (!this.endpoint) {
      throw new Error('HTTP eşitleme uç noktası tanımlı değil.');
    }

    options?.onProgress?.('Sunucuya yükleniyor...');

    const sanitized = sanitizeVaultForSync(vault);
    const extraHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (etag) {
      extraHeaders['If-Match'] = etag;
    }

    const { response: res, text } = await fetchTextWithTimeout(
      this.fetchFn,
      this.endpoint,
      {
        method: 'PUT',
        headers: this.buildHeaders(extraHeaders),
        body: JSON.stringify(sanitized),
      },
      HTTP_TIMEOUT_MS,
      'Buluta yükleme',
    );

    if (res.status === 412 || res.status === 409) {
      throw new Error('Uzak sunucuda daha yeni bir değişiklik var (ETag uyuşmazlığı).');
    }

    if (!res.ok) {
      throw new Error(`HTTP yükleme hatası (HTTP ${res.status}).`);
    }

    const responseEtag = res.headers?.get?.('ETag') ?? undefined;
    let bodyRemoteId: string | undefined;
    let bodyEtag: string | undefined;

    try {
      if (text && text.trim()) {
        const data = JSON.parse(text) as { remoteId?: string; id?: string; etag?: string };
        bodyRemoteId = data.remoteId ?? data.id;
        bodyEtag = data.etag;
      }
    } catch {
      // Non-JSON 200/204 responses are valid for PUT
    }

    return {
      remoteId: bodyRemoteId ?? this.endpoint,
      etag: bodyEtag ?? responseEtag,
    };
  }
}
