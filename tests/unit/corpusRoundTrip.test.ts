import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeContentHash, createDefterimStorage } from '../../src/storage/db';
import { importMarkdownFile } from '../../src/storage/importExport';
import type { Notebook, Page, Section } from '../../src/types/models';

const CORPUS_DIR = 'C:\\Users\\windows 11\\Downloads\\Music';

function deleteDb(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase('defterim-db');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

describe('Corpus Round-Trip Persistence (38 Real Turkish Markdown Notes)', () => {
  beforeEach(async () => {
    localStorage.clear();
    await deleteDb();
  });

  it('imports, persists to IndexedDB, and reloads every .md note bit-for-bit', async () => {
    let entries: string[];
    try {
      entries = readdirSync(CORPUS_DIR);
    } catch (error) {
      throw new Error(
        `Korpus dizini okunamadı (${CORPUS_DIR}). BypassSandbox ile çalıştırın: ${String(error)}`,
      );
    }

    const mdFiles = entries
      .filter((name) => name.toLocaleLowerCase('tr-TR').endsWith('.md'))
      .sort((a, b) => a.localeCompare(b, 'tr-TR'));

    if (mdFiles.length === 0) {
      throw new Error(`Korpus dizininde hiç .md dosyası bulunamadı: ${CORPUS_DIR}`);
    }

    expect(mdFiles.length).toBeGreaterThanOrEqual(30);

    const storage1 = createDefterimStorage();
    await storage1.init();

    const now = Date.now();
    const notebook: Notebook = {
      id: 'nb-corpus',
      title: 'Ders Notları Korpusu',
      color: '#7719AA',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };
    const section: Section = {
      id: 'sec-corpus',
      notebookId: notebook.id,
      title: 'Tüm Dersler',
      color: '#1D6FD8',
      order: 0,
      createdAt: now,
      updatedAt: now,
      revision: 0,
    };

    await storage1.saveNotebook(notebook);
    await storage1.saveSection(section);

    const originals = new Map<string, { content: string; fileName: string }>();

    for (let i = 0; i < mdFiles.length; i += 1) {
      const fileName = mdFiles[i];
      const fullPath = join(CORPUS_DIR, fileName);
      const stat = statSync(fullPath);
      expect(stat.isFile()).toBe(true);
      expect(stat.size).toBeGreaterThan(1024);

      const originalBuffer = readFileSync(fullPath);
      const originalContent = originalBuffer.toString('utf8');

      // Import via File + importMarkdownFile to verify lossless import path too
      const file = new File([originalBuffer], fileName, {
        type: 'text/markdown;charset=utf-8',
      });
      const imported = await importMarkdownFile(file);
      expect(imported.content).toBe(originalContent);

      const pageId = `corpus-page-${i}`;
      const page: Page = {
        id: pageId,
        sectionId: section.id,
        title: imported.title,
        content: imported.content,
        pinned: false,
        order: i,
        createdAt: now + i,
        updatedAt: now + i,
        revision: 0,
        contentHash: '',
      };

      await storage1.savePage(page);
      originals.set(pageId, { content: originalContent, fileName });
    }

    await storage1.flush();

    // Reload from a brand-new StorageService instance backed by the same IndexedDB
    const storage2 = createDefterimStorage();
    await storage2.init();

    const reloadedPages = await storage2.getPages(section.id);
    expect(reloadedPages).toHaveLength(mdFiles.length);

    for (const [pageId, { content: originalContent, fileName }] of originals.entries()) {
      const reloaded = await storage2.getPage(pageId);
      expect(reloaded, `Sayfa IndexedDB'de bulunamadı: ${fileName}`).not.toBeNull();
      expect(
        reloaded?.content === originalContent,
        `Bit düzeyinde eşitlik bozuldu: ${fileName}`,
      ).toBe(true);
      expect(reloaded?.contentHash).toBe(computeContentHash(originalContent));
    }

    // Verify fast Turkish search across all 38 notes
    const searchStart = performance.now();
    const matches = await storage2.searchPages('iktisat');
    const searchElapsedMs = performance.now() - searchStart;
    expect(matches.length).toBeGreaterThan(0);
    expect(searchElapsedMs).toBeLessThan(500);
  });
});
