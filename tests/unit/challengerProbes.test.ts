import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLatexCache,
  findMathSpans,
  renderLatex,
} from '../../src/editor/latexEngine';
import { renderMarkdownWithLatex } from '../../src/editor/markdownRenderer';
import { computeContentHash, createDefterimStorage } from '../../src/storage/db';
import { createSaveManager } from '../../src/storage/persistence';
import { GitHubGistProvider } from '../../src/sync/githubGistProvider';
import { createSyncService } from '../../src/sync/syncEngine';
import type {
  Notebook,
  Page,
  SaveState,
  Section,
  SyncConfig,
  SyncVault,
} from '../../src/types/models';

const PROJECT_ROOT = resolve(__dirname, '../..');
const CORPUS_DIR = 'C:\\Users\\windows 11\\Downloads\\Music';
const DIST_DIR = join(PROJECT_ROOT, 'dist');
const ANDROID_ASSETS_PUBLIC_DIR = join(
  PROJECT_ROOT,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'public',
);
const APK_PATH = join(PROJECT_ROOT, 'android', 'release', 'defterim-debug.apk');

function deleteDb(): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = indexedDB.deleteDatabase('defterim-db');
    req.onsuccess = () => resolvePromise();
    req.onerror = () => rejectPromise(req.error);
  });
}

function loadAllCorpusFiles(): Array<{ fileName: string; content: string; sizeBytes: number }> {
  const entries = readdirSync(CORPUS_DIR)
    .filter((name) => name.toLocaleLowerCase('tr-TR').endsWith('.md'))
    .sort((a, b) => a.localeCompare(b, 'tr-TR'));

  if (entries.length < 38) {
    throw new Error(`Beklenen 38 .md dosyası yerine ${entries.length} bulundu: ${CORPUS_DIR}`);
  }

  return entries.map((fileName) => {
    const fullPath = join(CORPUS_DIR, fileName);
    const buf = readFileSync(fullPath);
    return {
      fileName,
      content: buf.toString('utf8'),
      sizeBytes: buf.byteLength,
    };
  });
}

function walkFilesRelative(rootDir: string): string[] {
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        results.push(relative(rootDir, fullPath).replace(/\\/g, '/'));
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

function parseZipEntries(buffer: Buffer): Array<{
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
}> {
  // Locate End of Central Directory (EOCD) signature 0x06054b50
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Geçersiz ZIP/APK: EOCD imzası bulunamadı.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (centralDirOffset + centralDirSize > buffer.length) {
    throw new Error('Geçersiz ZIP/APK: Central Directory taşması.');
  }

  const entries: Array<{
    name: string;
    compressionMethod: number;
    compressedSize: number;
    uncompressedSize: number;
  }> = [];

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Geçersiz ZIP Central Directory kaydı (index ${i}).`);
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);

    const name = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString('utf8');

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
    });

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

describe('Gate 2 Challenger Probes — Adversarial, Stress, Sync & Build Integrity', () => {
  beforeEach(async () => {
    clearLatexCache();
    localStorage.clear();
    await deleteDb();
  });

  describe('1. Adversarial Turkish + LaTeX + Markdown Edge Cases', () => {
    it('keeps escaped \\$ as literal text next to real $x$ math', () => {
      const md = 'Fiyat \\$50 iken $x = 50$ olur.';
      const spans = findMathSpans(md);
      expect(spans).toHaveLength(1);
      expect(spans[0].source).toBe('x = 50');

      const html = renderMarkdownWithLatex(md);
      expect(html).toContain('$50');
      expect(html).toContain('class="defterim-math-inline"');
      expect(html).toContain('class="katex"');
      expect(html).not.toContain('katex-error');
    });

    it('rejects currency traps ($ 100, $ 200, $100-$200) without opening math', () => {
      const spaced = 'Bütçe $ 100 ile $ 200 arası';
      expect(findMathSpans(spaced)).toHaveLength(0);

      const adjacent = 'Bütçe $100 ile $200 arası';
      expect(findMathSpans(adjacent)).toHaveLength(0);

      const hyphenated = 'Bütçe $100-$200 arası';
      expect(findMathSpans(hyphenated)).toHaveLength(0);

      const html = renderMarkdownWithLatex(`${spaced}\n\n${adjacent}\n\n${hyphenated}`);
      expect(html).not.toContain('class="katex"');
      expect(html).toContain('$ 100 ile $ 200');
    });

    it('renders math inside GFM table cells with pipes, <br>, and > blockquotes cleanly', () => {
      const md = [
        '| İfade | Sonuç |',
        '| --- | --- |',
        '| $|x|$ | $\\frac{a}{b}$<br>$\\text{Net kâr} > 0$ |',
        '',
        '> **Not:** Değer $y_1 < y_2$ iken:',
        '>',
        '> $$',
        '> \\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}',
        '> $$',
      ].join('\n');

      const spans = findMathSpans(md);
      expect(spans).toHaveLength(5);
      expect(spans[0].source).toBe('|x|');
      expect(spans[1].source).toBe('\\frac{a}{b}');

      const html = renderMarkdownWithLatex(md);
      expect(html).toContain('<table>');
      expect(html).toContain('<td>');
      expect(html).toContain('<br>');
      expect(html).toContain('<blockquote>');
      expect(html).not.toContain('katex-error');
      // Pipe inside $|x|$ must not fracture the 2-column table row into extra <td> cells
      const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/);
      expect(tbodyMatch).not.toBeNull();
      const tdMatches = tbodyMatch?.[1].match(/<td\b/g) ?? [];
      expect(tdMatches).toHaveLength(2);
    });

    it('never parses $$...$$ or $...$ inside ``` or ~~~ fenced code blocks', () => {
      const md = [
        '```markdown',
        '$$\\frac{1}{2}$$',
        'Fiyat $x + y$ değildir.',
        '```',
        '',
        '~~~tex',
        '$$\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}$$',
        '$a^2 + b^2 = c^2$',
        '~~~',
        '',
        '> ```',
        '> $quoted_code$',
        '> ```',
      ].join('\n');

      expect(findMathSpans(md)).toHaveLength(0);
      const html = renderMarkdownWithLatex(md);
      expect(html).not.toContain('class="katex"');
      expect(html).toContain('<pre><code');
      expect(html).toContain('$$\\frac{1}{2}$$');
    });

    it('never throws on malformed/incomplete LaTeX (throwOnError: false)', () => {
      const malformedBlock = '$$\\frac{1}{$$';
      const undefinedMacro = '$\\undefinedmacro$';

      expect(() => renderLatex('\\frac{1}{', true)).not.toThrow();
      expect(() => renderLatex('\\undefinedmacro', false)).not.toThrow();
      expect(() => renderMarkdownWithLatex(`${malformedBlock}\n\n${undefinedMacro}`)).not.toThrow();

      const blockRes = renderLatex('\\frac{1}{', true);
      expect(blockRes.error).toBe(true);
      expect(blockRes.html).toContain('katex-error');

      // KaTeX throwOnError: false renders undefined macros in errorColor (#cc0000) without throwing
      const macroRes = renderLatex('\\undefinedmacro', false);
      expect(macroRes.html).toContain('katex');
      expect(macroRes.html).toContain('#cc0000');

      const html = renderMarkdownWithLatex(`${malformedBlock}\n\n${undefinedMacro}`);
      expect(html).toContain('katex-error');
      expect(html).toContain('#cc0000');
    });

    it('neutralizes XSS payloads in Markdown and inside LaTeX (trust: false + DOMPurify)', () => {
      const xssMd = [
        '<img src=x onerror=alert(1)>',
        '<script>alert(1)</script>',
        '<svg onload=alert(1)></svg>',
        '[tıkla](javascript:alert(1))',
        '<a href="javascript:alert(1)">kötü</a>',
        'Formül içinde: $\\href{javascript:alert(1)}{x}$',
      ].join('\n\n');

      const html = renderMarkdownWithLatex(xssMd);
      const container = document.createElement('div');
      container.innerHTML = html;

      expect(container.querySelectorAll('script, svg, iframe, object, embed, form')).toHaveLength(0);

      for (const el of Array.from(container.querySelectorAll('*'))) {
        for (const attr of Array.from(el.attributes)) {
          expect(attr.name.toLowerCase().startsWith('on')).toBe(false);
          if (attr.name === 'href' || attr.name === 'src') {
            expect(attr.value.trim().toLowerCase()).not.toMatch(/^javascript:/);
          }
        }
      }

      // KaTeX trust: false must NOT produce an <a> tag for \href{javascript:...}
      expect(container.querySelectorAll('.defterim-math-inline a')).toHaveLength(0);
    });
  });

  describe('2. Large-Corpus Stress & Search Performance (38 Real Notes)', () => {
    it('loads all 38 Turkish .md notes, renders all via renderMarkdownWithLatex, searches Turkish chars in <50ms, and survives rapid edits + QuotaExceededError', async () => {
      const files = loadAllCorpusFiles();
      expect(files.length).toBeGreaterThanOrEqual(38);

      const storage = createDefterimStorage();
      await storage.init();

      const now = Date.now();
      const notebook: Notebook = {
        id: 'nb-stress',
        title: 'Stres Test Defteri',
        color: '#7719AA',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 0,
      };
      const section: Section = {
        id: 'sec-stress',
        notebookId: notebook.id,
        title: '38 Ders Notu',
        color: '#1D6FD8',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 0,
      };
      await storage.saveNotebook(notebook);
      await storage.saveSection(section);

      for (let i = 0; i < files.length; i += 1) {
        const f = files[i];
        const html = renderMarkdownWithLatex(f.content);
        expect(html.length).toBeGreaterThan(0);
        expect(html).not.toContain('katex-error');

        await storage.savePage({
          id: `stress-page-${i}`,
          sectionId: section.id,
          title: f.fileName.replace(/\.md$/i, ''),
          content: f.content,
          pinned: false,
          order: i,
          createdAt: now + i,
          updatedAt: now + i,
          revision: 0,
          contentHash: '',
        });
      }
      await storage.flush();

      // Turkish case-insensitive search (İ/i, I/ı, ş, ğ, ü, ö, ç) in < 50 ms
      const queries = ['İKTİSAT', 'iktisat', 'ışık', 'İŞLEM', 'şüpheli', 'değerleme', 'yönetim', 'üretim', 'çözüm', 'ölçek'];
      for (const q of queries) {
        const start = performance.now();
        const results = await storage.searchPages(q);
        const elapsed = performance.now() - start;
        expect(elapsed, `Arama süresi (${q}): ${elapsed.toFixed(2)}ms`).toBeLessThan(50);

        if (q === 'İKTİSAT' || q === 'iktisat') {
          expect(results.some((p) => p.title.toLocaleLowerCase('tr-TR').includes('iktisat'))).toBe(true);
        }
        if (q === 'İŞLEM') {
          expect(results.some((p) => p.title.includes('İşlem') || p.content.includes('işlem'))).toBe(true);
        }
      }

      // Verify specific İ/i and I/ı Turkish case folding distinction
      await storage.savePage({
        id: 'turkish-case-probe',
        sectionId: section.id,
        title: 'ISINMA ve İSTANBUL Testi',
        content: 'Ilık su ve İstanbul boğazı şğüöç',
        pinned: false,
        order: 99,
        createdAt: now + 100,
        updatedAt: now + 100,
        revision: 0,
        contentHash: '',
      });
      await storage.flush();

      const istanbulMatches = await storage.searchPages('istanbul');
      expect(istanbulMatches.some((p) => p.id === 'turkish-case-probe')).toBe(true);

      const ilikMatches = await storage.searchPages('ILIK');
      expect(ilikMatches.some((p) => p.id === 'turkish-case-probe')).toBe(true);

      // Rapid consecutive edits + flush() + reload with zero data loss
      const states: SaveState[] = [];
      const saveManager = createSaveManager(storage, (st) => states.push(st), 40);

      const targetPage = (await storage.getPage('stress-page-0'))!;
      let latestContent = targetPage.content;
      for (let step = 0; step < 30; step += 1) {
        latestContent = `${targetPage.content}\n\nEk ${step}: $\\text{Kâr}_{${step}} = 0{,}${step}$`;
        saveManager.schedulePageSave({
          ...targetPage,
          content: latestContent,
          updatedAt: Date.now() + step,
        });
      }
      await saveManager.flush();
      expect(states[states.length - 1]).toBe('saved_local');

      // Reload from fresh StorageService instance
      const reloadedStorage = createDefterimStorage();
      await reloadedStorage.init();
      const reloadedPage = await reloadedStorage.getPage('stress-page-0');
      expect(reloadedPage?.content).toBe(latestContent);
      expect(reloadedPage?.contentHash).toBe(computeContentHash(latestContent));

      // QuotaExceededError mock on localStorage must NOT crash typing or saving
      const setItemSpy = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        });

      try {
        const quotaContent = `${latestContent}\n\nQuota sonrasındaki güvenli düzenleme: $x = 42$`;
        expect(() => {
          saveManager.schedulePageSave({
            ...reloadedPage!,
            content: quotaContent,
            updatedAt: Date.now() + 500,
          });
        }).not.toThrow();

        await expect(saveManager.flush()).resolves.toBeUndefined();

        const afterQuota = await reloadedStorage.getPage('stress-page-0');
        expect(afterQuota?.content).toBe(quotaContent);
      } finally {
        setItemSpy.mockRestore();
      }
    });
  });

  describe('3. Sync Race / Chunking / Security Probes', () => {
    it('chunks >1.5 MB vault of all 38 Turkish notes on GitHub Gist push, handles truncated=true + raw_url on pull, and never leaks tokens', async () => {
      const files = loadAllCorpusFiles();
      const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);
      expect(totalBytes).toBeGreaterThan(1_300_000);

      const now = 100_000;
      const notebook: Notebook = {
        id: 'nb-gist-38',
        title: 'Büyük Kasa',
        color: '#7719AA',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const section: Section = {
        id: 'sec-gist-38',
        notebookId: notebook.id,
        title: 'Dersler',
        color: '#1D6FD8',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };

      const pages: Page[] = files.map((f, idx) => ({
        id: `gist-page-${idx}`,
        sectionId: section.id,
        title: f.fileName.replace(/\.md$/i, ''),
        content: f.content,
        pinned: false,
        order: idx,
        createdAt: now + idx,
        updatedAt: now + idx,
        revision: 1,
        contentHash: computeContentHash(f.content),
      }));

      const vaultWithInjectedSecrets = {
        schemaVersion: 1 as const,
        deviceId: 'probe-device',
        exportedAt: now + 1000,
        vaultRevision: 5,
        notebooks: [notebook],
        sections: [section],
        pages,
        theme: {
          appBackgroundColor: '#FAF7F0',
          sidebarAccentColor: '#7719AA',
          fontSizePx: 16,
          lineWidthMode: 'comfortable' as const,
          updatedAt: now,
          revision: 1,
        },
        githubToken: 'ghp_LEAK_PROBE_TOKEN_12345',
        httpAuthToken: 'http_LEAK_PROBE_TOKEN_67890',
      } as SyncVault;

      let uploadedFiles: Record<string, { content: string }> = {};
      const encoder = new TextEncoder();

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);

        if (url === 'https://api.github.com/gists' && init?.method === 'POST') {
          const payloadStr = String(init.body);
          expect(payloadStr).not.toContain('ghp_LEAK_PROBE_TOKEN_12345');
          expect(payloadStr).not.toContain('http_LEAK_PROBE_TOKEN_67890');
          expect(payloadStr).not.toContain('ghp_AUTH_HEADER_SECRET');

          const body = JSON.parse(payloadStr) as {
            public: boolean;
            files: Record<string, { content: string }>;
          };
          expect(body.public).toBe(false);
          uploadedFiles = body.files;

          return new Response(JSON.stringify({ id: 'gist-38-id', files: uploadedFiles }), {
            status: 201,
            headers: { ETag: '"etag-38-1"' },
          });
        }

        // Simulate GitHub API returning truncated: true with raw_url for large part files
        if (url === 'https://api.github.com/gists/gist-38-id' && init?.method === 'GET') {
          const apiFiles: Record<string, unknown> = {};
          for (const [name, fileObj] of Object.entries(uploadedFiles)) {
            const isPart = name.startsWith('defterim-part-');
            apiFiles[name] = {
              filename: name,
              truncated: isPart,
              content: isPart ? fileObj.content.slice(0, 64) : fileObj.content,
              raw_url: `https://gist.githubusercontent.com/raw/${name}`,
            };
          }
          return new Response(JSON.stringify({ id: 'gist-38-id', files: apiFiles }), {
            status: 200,
            headers: { ETag: '"etag-38-1"' },
          });
        }

        if (url.startsWith('https://gist.githubusercontent.com/raw/')) {
          const fileName = url.replace('https://gist.githubusercontent.com/raw/', '');
          const fileObj = uploadedFiles[fileName];
          if (!fileObj) {
            return new Response('Not Found', { status: 404 });
          }
          return new Response(fileObj.content, { status: 200 });
        }

        return new Response('Not Found', { status: 404 });
      });

      const provider = new GitHubGistProvider({
        token: 'ghp_AUTH_HEADER_SECRET',
        fetchFn: fetchMock as unknown as typeof fetch,
      });

      const pushRes = await provider.push(vaultWithInjectedSecrets);
      expect(pushRes.remoteId).toBe('gist-38-id');
      expect(uploadedFiles['defterim-manifest.json']).toBeDefined();
      expect(uploadedFiles['defterim-part-0.json']).toBeDefined();
      expect(uploadedFiles['defterim-part-1.json']).toBeDefined();

      for (const [, fileObj] of Object.entries(uploadedFiles)) {
        expect(encoder.encode(fileObj.content).byteLength).toBeLessThan(850 * 1024);
      }

      const pullRes = await provider.pull();
      expect(pullRes.vault).not.toBeNull();
      expect(pullRes.vault?.pages).toHaveLength(files.length);

      for (let i = 0; i < files.length; i += 1) {
        expect(pullRes.vault?.pages[i].content).toBe(files[i].content);
      }
    });

    it('handles 3-way sync: fast-forward, conflict copy, and non-resurrecting tombstones', async () => {
      const storage = createDefterimStorage();
      await storage.init();

      const now = 10_000;
      const notebook: Notebook = {
        id: 'nb-3way',
        title: 'Defter',
        color: '#7719AA',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const section: Section = {
        id: 'sec-3way',
        notebookId: notebook.id,
        title: 'Bölüm',
        color: '#1D6FD8',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const page: Page = {
        id: 'page-3way',
        sectionId: section.id,
        title: 'Makro Notu',
        content: 'İlk içerik $Y = C + I$',
        pinned: false,
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        contentHash: computeContentHash('İlk içerik $Y = C + I$'),
      };

      await storage.saveNotebook(notebook);
      await storage.saveSection(section);
      const saved = await storage.savePage(page);

      const syncConfig: SyncConfig = {
        provider: 'http-sync',
        httpEndpoint: 'https://sync.probe.local/vault',
        httpAuthToken: 'secret-probe-bearer',
        githubToken: 'ghp-secret-probe-token',
        autoSyncIntervalMs: 60_000,
        lastSyncedRevision: 1,
        lastSyncedHashes: {
          [page.id]: computeContentHash(page.content),
        },
        lastEtag: '"e1"',
      };
      await storage.saveSyncConfig(syncConfig);

      let remoteVault: SyncVault = {
        schemaVersion: 1,
        deviceId: 'device-b',
        exportedAt: now + 1000,
        vaultRevision: 2,
        notebooks: [notebook],
        sections: [section],
        pages: [
          {
            ...saved,
            content: 'Uzak güncelleme $Y = C + I + G$',
            updatedAt: now + 1000,
            revision: 2,
            contentHash: computeContentHash('Uzak güncelleme $Y = C + I + G$'),
          },
        ],
        theme: {
          appBackgroundColor: '#FAF7F0',
          sidebarAccentColor: '#7719AA',
          fontSizePx: 16,
          lineWidthMode: 'comfortable',
          updatedAt: now,
          revision: 1,
        },
      };
      let etag = '"e2"';

      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'GET') {
          return new Response(JSON.stringify({ vault: remoteVault, etag }), {
            status: 200,
            headers: { ETag: etag },
          });
        }
        if (init?.method === 'PUT') {
          const bodyStr = String(init.body);
          expect(bodyStr).not.toContain('secret-probe-bearer');
          expect(bodyStr).not.toContain('ghp-secret-probe-token');
          remoteVault = JSON.parse(bodyStr) as SyncVault;
          etag = `"e${remoteVault.vaultRevision}"`;
          return new Response(JSON.stringify({ remoteId: 'ok', etag }), {
            status: 200,
            headers: { ETag: etag },
          });
        }
        return new Response('Method Not Allowed', { status: 405 });
      });

      const syncService = createSyncService(storage, {
        fetchFn: fetchMock as unknown as typeof fetch,
      });

      // A) Remote-only edit -> fast-forward without false conflict copy
      const ffResult = await syncService.syncNow('manual');
      expect(ffResult.conflicts).toHaveLength(0);
      expect(ffResult.pulled).toBe(1);
      const afterFf = await storage.getPages();
      expect(afterFf).toHaveLength(1);
      expect(afterFf[0].content).toBe('Uzak güncelleme $Y = C + I + G$');

      // B) Concurrent edit on both sides -> Çakışma Kopyası created
      await storage.savePage({
        ...afterFf[0],
        content: 'Yerel eşzamanlı düzenleme',
        updatedAt: now + 5000,
      });
      remoteVault = {
        ...remoteVault,
        vaultRevision: remoteVault.vaultRevision + 1,
        pages: [
          {
            ...remoteVault.pages[0],
            content: 'Uzak eşzamanlı düzenleme',
            updatedAt: now + 6000,
            contentHash: computeContentHash('Uzak eşzamanlı düzenleme'),
          },
        ],
      };

      const conflictResult = await syncService.syncNow('manual');
      expect(conflictResult.conflicts).toHaveLength(1);
      expect(conflictResult.conflicts[0].conflictCopyTitle).toContain('Çakışma Kopyası');

      const pagesAfterConflict = await storage.getPages();
      expect(pagesAfterConflict).toHaveLength(2);

      // C) Delete tombstone -> deleted note does NOT resurrect on re-sync
      const conflictCopyId = conflictResult.conflicts[0].conflictCopyId;
      await storage.deletePage(conflictCopyId);
      const syncAfterDelete = await syncService.syncNow('manual');
      expect(syncAfterDelete.conflicts).toHaveLength(0);

      // Re-sync again: tombstone must remain deleted locally and remotely
      const resync = await syncService.syncNow('manual');
      expect(resync.conflicts).toHaveLength(0);
      const activePages = await storage.getPages();
      expect(activePages.some((p) => p.id === conflictCopyId)).toBe(false);
      expect(remoteVault.pages.find((p) => p.id === conflictCopyId)?.deletedAt).toBeTruthy();
    });

    it('serializes overlapping concurrent syncNow() calls without duplicate conflict copies', async () => {
      const storage = createDefterimStorage();
      await storage.init();

      const now = 20_000;
      const notebook: Notebook = {
        id: 'nb-race',
        title: 'Yarış Defteri',
        color: '#7719AA',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const section: Section = {
        id: 'sec-race',
        notebookId: notebook.id,
        title: 'Bölüm',
        color: '#1D6FD8',
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const page: Page = {
        id: 'page-race',
        sectionId: section.id,
        title: 'Ortak Sayfa',
        content: 'Taban içerik',
        pinned: false,
        order: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
        contentHash: computeContentHash('Taban içerik'),
      };

      await storage.saveNotebook(notebook);
      await storage.saveSection(section);
      const saved = await storage.savePage(page);

      await storage.saveSyncConfig({
        provider: 'http-sync',
        httpEndpoint: 'https://sync.race.local/vault',
        httpAuthToken: 'race-token',
        autoSyncIntervalMs: 60_000,
        lastSyncedRevision: 1,
        lastSyncedHashes: {
          [page.id]: computeContentHash('Taban içerik'),
        },
        lastEtag: '"r1"',
      });

      // Local edit
      await storage.savePage({
        ...saved,
        content: 'Yerel yarış düzenlemesi',
        updatedAt: now + 1000,
      });

      // Remote edit
      let remoteVault: SyncVault = {
        schemaVersion: 1,
        deviceId: 'remote-dev',
        exportedAt: now + 2000,
        vaultRevision: 2,
        notebooks: [notebook],
        sections: [section],
        pages: [
          {
            ...saved,
            content: 'Uzak yarış düzenlemesi',
            updatedAt: now + 2000,
            revision: 2,
            contentHash: computeContentHash('Uzak yarış düzenlemesi'),
          },
        ],
        theme: {
          appBackgroundColor: '#FAF7F0',
          sidebarAccentColor: '#7719AA',
          fontSizePx: 16,
          lineWidthMode: 'comfortable',
          updatedAt: now,
          revision: 1,
        },
      };

      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'GET') {
          await new Promise((r) => setTimeout(r, 15));
          return new Response(JSON.stringify({ vault: remoteVault, etag: '"r2"' }), {
            status: 200,
            headers: { ETag: '"r2"' },
          });
        }
        if (init?.method === 'PUT') {
          remoteVault = JSON.parse(String(init.body)) as SyncVault;
          return new Response(JSON.stringify({ remoteId: 'ok', etag: '"r3"' }), {
            status: 200,
            headers: { ETag: '"r3"' },
          });
        }
        return new Response('Method Not Allowed', { status: 405 });
      });

      const syncService = createSyncService(storage, {
        fetchFn: fetchMock as unknown as typeof fetch,
      });

      const [resA, resB] = await Promise.all([
        syncService.syncNow('auto'),
        syncService.syncNow('manual'),
      ]);

      const totalConflicts = resA.conflicts.length + resB.conflicts.length;
      const pagesAfter = await storage.getPages();
      expect(totalConflicts).toBe(1);
      expect(pagesAfter).toHaveLength(2);
    });
  });

  describe('4. Built PWA & APK Integrity Probes', () => {
    it('verifies dist/sw.js precache manifest exists, every asset exists in dist/, and zero .ttf/.woff fonts are precached', () => {
      const swPath = join(DIST_DIR, 'sw.js');
      expect(existsSync(swPath)).toBe(true);

      const swContent = readFileSync(swPath, 'utf8');
      expect(swContent).toContain('self.__PRECACHE_ASSETS__');

      const match = swContent.match(/self\.__PRECACHE_ASSETS__\s*=\s*(\[[\s\S]*?\]);/);
      expect(match).not.toBeNull();

      const assets = JSON.parse(match![1]) as string[];
      expect(assets.length).toBeGreaterThan(5);

      const woff2Precached = assets.filter((a) => a.toLowerCase().endsWith('.woff2'));
      expect(woff2Precached.length).toBeGreaterThan(0);

      const bloatedFonts = assets.filter((a) =>
        /\.(ttf|woff|eot|otf)$/i.test(a),
      );
      expect(bloatedFonts).toEqual([]);

      for (const asset of assets) {
        if (asset === './') continue;
        const cleanRel = asset.replace(/^\.\//, '');
        const target = join(DIST_DIR, cleanRel);
        expect(existsSync(target), `Precache dosyası dist/ içinde yok: ${asset}`).toBe(true);
      }
    });

    it('verifies android/release/defterim-debug.apk is a valid ZIP with required entries and assets/public/ matches dist/', () => {
      expect(existsSync(APK_PATH)).toBe(true);
      const stat = statSync(APK_PATH);
      expect(stat.size).toBeGreaterThan(100_000);

      const apkBuf = readFileSync(APK_PATH);
      const zipEntries = parseZipEntries(apkBuf);
      const entryNames = new Set(zipEntries.map((e) => e.name));

      expect(entryNames.has('AndroidManifest.xml')).toBe(true);
      expect(entryNames.has('classes.dex')).toBe(true);
      expect(entryNames.has('resources.arsc')).toBe(true);
      expect(entryNames.has('assets/public/index.html')).toBe(true);

      const apkKatexWoff2 = zipEntries.filter(
        (e) =>
          e.name.startsWith('assets/public/assets/') &&
          e.name.toLowerCase().endsWith('.woff2'),
      );
      expect(apkKatexWoff2.length).toBeGreaterThan(0);

      // Compare dist/ (excluding sw.js and .map) against android/app/src/main/assets/public/ AND APK assets/public/
      const distFiles = walkFilesRelative(DIST_DIR).filter(
        (rel) => rel !== 'sw.js' && !rel.endsWith('.map'),
      );
      const androidPublicFiles = walkFilesRelative(ANDROID_ASSETS_PUBLIC_DIR);
      const apkPublicFiles = zipEntries
        .filter((e) => e.name.startsWith('assets/public/'))
        .map((e) => e.name.slice('assets/public/'.length))
        .sort();

      expect(androidPublicFiles).toEqual(distFiles);
      expect(apkPublicFiles).toEqual(distFiles);
    });
  });
});
