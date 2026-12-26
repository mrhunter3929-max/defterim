import { chromium, expect, test, type BrowserContext, type Download, type Page as PlaywrightPage } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

function resolveChromiumExecutablePath(): string | undefined {
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) {
    return defaultPath;
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const msPlaywrightDir = path.join(localAppData, 'ms-playwright');
  if (fs.existsSync(msPlaywrightDir)) {
    const candidates = fs
      .readdirSync(msPlaywrightDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith('chromium_headless_shell-'))
      .map((d) => path.join(msPlaywrightDir, d.name, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'))
      .filter((p) => fs.existsSync(p))
      .sort()
      .reverse();
    if (candidates.length > 0) {
      return candidates[0];
    }
  }

  const systemBrowsers = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return systemBrowsers.find((p) => fs.existsSync(p));
}

const resolvedExecutablePath = resolveChromiumExecutablePath();
if (resolvedExecutablePath) {
  test.use({
    launchOptions: {
      executablePath: resolvedExecutablePath,
    },
  });
}

const MUSIC_DIR = 'C:\\Users\\windows 11\\Downloads\\Music';
const REF_FINANSAL = 'Finansal Yönetim (7-ci ders) Ders Notu.md';
const REF_MAKRO = 'Makro İktisat [12] Ders Notu.md';
const REF_MUHASEBE = 'Dönem Sonu Muhasebe İşlemleri [10] Ders Notu.md';
const REF_LARGE_52KB = 'İnsan Kaynakları Yönetimi [8] Ders Notu — Performans Değerlendirme.md';

const JUDGE_SCREENSHOT_DIR = path.resolve(process.cwd(), 'test-results', 'judge-screenshots');

function assertCorpusReadable(): {
  allMdPaths: string[];
  finansalPath: string;
  makroPath: string;
  muhasebePath: string;
  large52KbPath: string;
} {
  if (!fs.existsSync(MUSIC_DIR)) {
    throw new Error(`Salt-okunur doğrulama klasörü bulunamadı: ${MUSIC_DIR}`);
  }
  const entries = fs.readdirSync(MUSIC_DIR, { withFileTypes: true });
  const allMdPaths = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
    .map((e) => path.join(MUSIC_DIR, e.name))
    .sort((a, b) => a.localeCompare(b, 'tr'));

  if (allMdPaths.length === 0) {
    throw new Error(`Klasörde hiç .md dosyası okunamadı: ${MUSIC_DIR}`);
  }

  const finansalPath = path.join(MUSIC_DIR, REF_FINANSAL);
  const makroPath = path.join(MUSIC_DIR, REF_MAKRO);
  const muhasebePath = path.join(MUSIC_DIR, REF_MUHASEBE);
  const large52KbPath = path.join(MUSIC_DIR, REF_LARGE_52KB);

  for (const requiredPath of [finansalPath, makroPath, muhasebePath, large52KbPath]) {
    const content = fs.readFileSync(requiredPath, 'utf8');
    if (content.length < 1000) {
      throw new Error(`Örnek ders notu beklenenden kısa veya okunamadı: ${requiredPath}`);
    }
  }

  return { allMdPaths, finansalPath, makroPath, muhasebePath, large52KbPath };
}

async function waitForAppReady(page: PlaywrightPage): Promise<void> {
  await expect(page.getByTestId('defterim-app')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('note-title-input')).toBeVisible({ timeout: 15000 });
}

async function waitForServiceWorkerReady(page: PlaywrightPage): Promise<void> {
  await page.waitForFunction(
    async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      return Boolean(reg.active && navigator.serviceWorker.controller);
    },
    undefined,
    { timeout: 15000 },
  );
}

async function waitForSaveSettled(page: PlaywrightPage, expectedText?: string | RegExp): Promise<void> {
  const badge = page.getByTestId('save-status-badge');
  if (expectedText) {
    await expect(badge).toContainText(expectedText, { timeout: 10000 });
  } else {
    await expect(badge).toHaveText(
      /^(Cihazda kaydedildi|Çevrimdışı — cihazda güvende|Bulutla eşitlendi)$/,
      { timeout: 10000 },
    );
  }
}

async function readDownloadText(download: Download): Promise<string> {
  const stream = await download.createReadStream();
  if (!stream) {
    throw new Error('İndirilen dosya akışı okunamadı.');
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function exportActiveMarkdown(page: PlaywrightPage): Promise<string> {
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
  await page.getByTestId('export-md-btn').click();
  const download = await downloadPromise;
  return readDownloadText(download);
}

async function appendAtEndOfEditor(page: PlaywrightPage, textToAppend: string): Promise<void> {
  const cmContent = page.locator('.cm-content');
  await cmContent.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText(textToAppend);
  await page.keyboard.press('Enter');
}

async function configureAndSyncHttp(
  page: PlaywrightPage,
  endpoint: string,
  token: string,
  options?: { testConnection?: boolean },
): Promise<void> {
  await page.getByTestId('open-sync-settings-button').click();
  const modal = page.getByTestId('sync-settings-modal');
  await expect(modal).toBeVisible();

  await page.getByTestId('sync-provider-http-sync').click();
  await page.getByTestId('http-endpoint-input').fill(endpoint);
  await page.getByTestId('http-token-input').fill(token);

  if (options?.testConnection) {
    await page.getByTestId('test-sync-connection-button').click();
    await expect(page.getByTestId('sync-modal-feedback')).toContainText(
      'HTTP eşitleme sunucusuna erişim doğrulandı',
      { timeout: 10000 },
    );
  }

  await page.getByTestId('modal-sync-now-button').click();
  await expect(page.getByTestId('sync-modal-feedback')).toContainText('Eşitleme tamamlandı', {
    timeout: 15000,
  });
  await waitForSaveSettled(page, 'Bulutla eşitlendi');

  await modal.getByRole('button', { name: 'Kapat' }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('sync-now-button')).toBeVisible();
}

interface MockSyncServerHandle {
  url: string;
  getPutCount: () => number;
  close: () => Promise<void>;
}

async function startMockHttpSyncServer(expectedToken: string): Promise<MockSyncServerHandle> {
  let storedVaultJson: string | null = null;
  let version = 0;
  let putCount = 0;

  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-Match');
    res.setHeader('Access-Control-Expose-Headers', 'ETag');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const auth = req.headers.authorization;
    if (auth !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.url !== '/vault') {
      res.writeHead(404);
      res.end();
      return;
    }

    if (req.method === 'GET') {
      if (!storedVaultJson) {
        res.writeHead(404);
        res.end();
        return;
      }
      const etag = `"v${version}"`;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        ETag: etag,
      });
      res.end(storedVaultJson);
      return;
    }

    if (req.method === 'PUT') {
      const ifMatch = req.headers['if-match'];
      const currentEtag = version > 0 ? `"v${version}"` : undefined;
      if (ifMatch && currentEtag && ifMatch !== currentEtag) {
        res.writeHead(412, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'ETag mismatch' }));
        return;
      }

      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      req.on('end', () => {
        storedVaultJson = Buffer.concat(chunks).toString('utf8');
        version += 1;
        putCount += 1;
        const newEtag = `"v${version}"`;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          ETag: newEtag,
        });
        res.end(JSON.stringify({ remoteId: 'http-vault-1', etag: newEtag }));
      });
      return;
    }

    res.writeHead(405);
    res.end();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Mock HTTP sunucu portu alınamadı.');
  }

  return {
    url: `http://127.0.0.1:${addr.port}/vault`,
    getPutCount: () => putCount,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test.describe('Defterim Uçtan Uca Kabul Testleri', () => {
  test('Test 1 — PWA Kurulabilirlik, Manifest, İkonlar ve Çevrimdışı Soğuk Yeniden Yükleme', async ({
    page,
    context,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/');
    await waitForAppReady(page);

    // 1. Manifest link & valid JSON check
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestHref).toBeTruthy();

    const manifestUrl = new URL(manifestHref!, page.url()).toString();
    const manifestRes = await page.request.get(manifestUrl);
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };

    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBeTruthy();

    const icon192 = manifest.icons.find((i) => i.sizes.includes('192x192') && i.type === 'image/png');
    const icon512 = manifest.icons.find((i) => i.sizes.includes('512x512') && i.type === 'image/png');
    expect(icon192).toBeDefined();
    expect(icon512).toBeDefined();

    for (const [iconEntry, expectedWidth] of [
      [icon192!, 192],
      [icon512!, 512],
    ] as const) {
      const iconUrl = new URL(iconEntry.src, manifestUrl).toString();
      const iconRes = await page.request.get(iconUrl);
      expect(iconRes.status()).toBe(200);
      expect(iconRes.headers()['content-type']).toContain('image/png');

      const naturalWidth = await page.evaluate(async (url) => {
        return new Promise<number>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img.naturalWidth);
          img.onerror = () => reject(new Error(`İkon yüklenemedi: ${url}`));
          img.src = url;
        });
      }, iconUrl);
      expect(naturalWidth).toBe(expectedWidth);
    }

    // 2. Service Worker registration & precache activation
    await waitForServiceWorkerReady(page);
    const cacheKeys = await page.evaluate(async () => caches.keys());
    expect(cacheKeys.length).toBeGreaterThan(0);

    // 3. Offline cold reload + KaTeX rendering
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await waitForAppReady(page);

    await expect(page.getByTestId('online-status-pill')).toContainText('Çevrimdışı');
    await expect(page.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    expect(await page.locator('.katex-error').count()).toBe(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 2 — Zengin Metin ve Gerçek Türkçe LaTeX Gidiş-Dönüşü (Downloads\\Music)', async ({
    page,
  }) => {
    const { finansalPath, makroPath, muhasebePath } = assertCorpusReadable();
    const originalFinansalContent = fs.readFileSync(finansalPath, 'utf8');

    await page.goto('/');
    await waitForAppReady(page);

    // Import 3 real notes via UI file input
    const fileInput = page.getByTestId('page-list-pane').locator('input[type="file"]');
    await fileInput.setInputFiles([finansalPath, makroPath, muhasebePath]);

    // Verify all 3 appear in page list
    await expect(page.getByTestId('page-list-pane')).toContainText('Finansal Yönetim', {
      timeout: 15000,
    });
    await expect(page.getByTestId('page-list-pane')).toContainText('Makro İktisat [12]', {
      timeout: 15000,
    });
    await expect(page.getByTestId('page-list-pane')).toContainText('Dönem Sonu Muhasebe İşlemleri [10]', {
      timeout: 15000,
    });

    // Switch to Bölünmüş mode to verify both CodeMirror live editor & full Markdown+KaTeX preview
    await page.getByRole('tab', { name: 'Bölünmüş' }).click();

    // 2a. Finansal Yönetim
    await page.getByTestId('page-list-pane').getByText('Finansal Yönetim — 7. Ders Notu').first().click();
    const preview = page.getByTestId('markdown-preview-pane');
    await expect(preview.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    expect(await preview.locator('.katex-error').count()).toBe(0);
    await expect(preview).toContainText('Hisse başına kazanç');
    await expect(preview).toContainText('Tasarruf');
    await expect(preview).toContainText('0,20');
    await expect(preview).toContainText('%20');
    expect(await preview.locator('table').count()).toBeGreaterThan(0);

    // 2b. Makro İktisat [12] (ASCII code block preservation + GFM table + KaTeX)
    await page.getByTestId('page-list-pane').getByText('Makro İktisat [12]').first().click();
    await expect(preview.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    expect(await preview.locator('.katex-error').count()).toBe(0);
    const codeBlocksCount = await preview.locator('pre code').count();
    expect(codeBlocksCount).toBeGreaterThan(0);
    const firstCodeBlockText = await preview.locator('pre code').first().textContent();
    expect(firstCodeBlockText).not.toContain('katex');
    expect(await preview.locator('table').count()).toBeGreaterThan(0);

    // 2c. Dönem Sonu Muhasebe İşlemleri [10]
    await page
      .getByTestId('page-list-pane')
      .getByText('Dönem Sonu Muhasebe İşlemleri [10]')
      .first()
      .click();
    await expect(preview.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    expect(await preview.locator('.katex-error').count()).toBe(0);
    expect(await preview.locator('table').count()).toBeGreaterThan(0);

    // 2d. Edit Finansal Yönetim with toolbar rich text + new Turkish LaTeX block, save, reload, verify lossless round-trip
    await page.getByTestId('page-list-pane').getByText('Finansal Yönetim — 7. Ders Notu').first().click();
    await expect(page.getByTestId('note-title-input')).toHaveValue(/Finansal Yönetim/);

    const cmContent = page.locator('.cm-content');
    await cmContent.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');

    // Rich text via toolbar Kalın button
    await page.getByRole('button', { name: 'Kalın' }).click();
    await page.keyboard.insertText('Kalın Doğrulama');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');

    const addedLatex = '$$\\text{Test kârı} = \\frac{100}{4} = \\%25$$';
    await page.keyboard.insertText(addedLatex);
    await page.keyboard.press('Enter');

    await waitForSaveSettled(page, 'Cihazda kaydedildi');

    // Reload and verify raw text + rendered KaTeX are preserved
    await page.reload();
    await waitForAppReady(page);

    await expect(page.getByTestId('note-title-input')).toHaveValue(/Finansal Yönetim/);
    await page.getByRole('tab', { name: 'Bölünmüş' }).click();

    await expect(preview).toContainText('Test kârı');
    await expect(preview).toContainText('Hisse başına kazanç');
    await expect(preview).toContainText('0,20');
    await expect(preview).toContainText('%20');
    expect(await preview.locator('.katex').count()).toBeGreaterThan(5);
    expect(await preview.locator('.katex-error').count()).toBe(0);

    const exportedContent = await exportActiveMarkdown(page);
    expect(exportedContent.startsWith(originalFinansalContent)).toBe(true);
    expect(exportedContent).toContain('**Kalın Doğrulama**');
    expect(exportedContent).toContain(addedLatex);
  });

  test('Test 3 — Anında Arka Plan Rengi Özelleştirme, WCAG Kontrastı ve Kalıcılık', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForAppReady(page);

    const editorRoot = page.locator('.defterim-editor-root');

    // Open background picker
    await page.getByTestId('open-bg-picker-button').click();
    await expect(page.getByTestId('background-picker-dialog')).toBeVisible();

    // Switch to app-wide scope so reload & all pages reflect it too
    await page.getByTestId('bg-scope-app').click();

    // 1. Dark preset: Gece Arduvaz (#1E222B)
    await page.getByTestId('bg-preset-gece-arduvaz').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const darkColors = await editorRoot.evaluate((el) => {
      const style = getComputedStyle(el);
      return { bg: style.backgroundColor, fg: style.color };
    });
    expect(darkColors.bg).toBe('rgb(30, 34, 43)');
    // Light ink on dark background
    expect(darkColors.fg).toBe('rgb(243, 244, 246)');

    // 2. Custom color input: #E8F5E9
    const colorInput = page.getByTestId('custom-bg-color-input');
    await colorInput.fill('#e8f5e9');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    const customLightColors = await editorRoot.evaluate((el) => {
      const style = getComputedStyle(el);
      return { bg: style.backgroundColor, fg: style.color };
    });
    expect(customLightColors.bg).toBe('rgb(232, 245, 233)');
    // Dark ink on light background
    expect(customLightColors.fg).toBe('rgb(30, 36, 48)');

    // Close picker and reload to verify persistence
    await page.getByTestId('background-picker-dialog').getByRole('button', { name: 'Kapat' }).click();
    await page.reload();
    await waitForAppReady(page);

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const persistedBg = await editorRoot.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(persistedBg).toBe('rgb(232, 245, 233)');
  });

  test('Test 4 — Güvenilir Çevrimdışı Yerel Kayıt ve Durum Göstergesi (52 KB Not)', async ({
    page,
    context,
  }) => {
    const { large52KbPath } = assertCorpusReadable();
    const originalLargeContent = fs.readFileSync(large52KbPath, 'utf8');

    await page.goto('/');
    await waitForAppReady(page);
    await waitForServiceWorkerReady(page);

    // Import ~53 KB note
    const fileInput = page.getByTestId('page-list-pane').locator('input[type="file"]');
    await fileInput.setInputFiles(large52KbPath);
    await expect(page.getByTestId('note-title-input')).toHaveValue(/Performans Değerlendirme/, {
      timeout: 15000,
    });
    await waitForSaveSettled(page, 'Cihazda kaydedildi');

    // Go offline
    await context.setOffline(true);
    await expect(page.getByTestId('online-status-pill')).toContainText('Çevrimdışı');

    // Edit the 53 KB note offline
    const offlineMarker = 'Çevrimdışı 52 KB Güvenilir Kayıt İmzası — $$\\text{Kayıt} = \\%100$$';
    await appendAtEndOfEditor(page, offlineMarker);

    // Observe transition to offline saved indicator
    await waitForSaveSettled(page, 'Çevrimdışı — cihazda güvende');

    // Immediately reload while offline and verify zero data loss
    await page.reload({ waitUntil: 'load' });
    await waitForAppReady(page);
    await expect(page.getByTestId('note-title-input')).toHaveValue(/Performans Değerlendirme/);

    const exportedAfterReload = await exportActiveMarkdown(page);
    expect(exportedAfterReload.startsWith(originalLargeContent)).toBe(true);
    expect(exportedAfterReload).toContain(offlineMarker);
  });

  test('Test 5 — 38 Notluk Tam Korpus Performans Bütçesi (Soğuk Açılış < 1000ms, Geçiş < 100ms, Arama < 50ms)', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const { allMdPaths } = assertCorpusReadable();
    expect(allMdPaths.length).toBeGreaterThanOrEqual(38);

    await page.goto('/');
    await waitForAppReady(page);

    // Import all 38 .md notes via multi-file UI import
    const fileInput = page.getByTestId('page-list-pane').locator('input[type="file"]');
    await fileInput.setInputFiles(allMdPaths);

    const pageItems = page.locator('[data-testid^="page-list-item-"]');
    await expect
      .poll(async () => pageItems.count(), { timeout: 60000 })
      .toBeGreaterThanOrEqual(allMdPaths.length + 1);
    await waitForSaveSettled(page, 'Cihazda kaydedildi');

    // 1. Cold reload time (< 1000 ms)
    const coldStartBegin = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByTestId('note-title-input').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('.cm-content').waitFor({ state: 'visible', timeout: 10000 });
    const coldStartMs = Date.now() - coldStartBegin;

    // 2. Note-to-note switching across 10 large notes (< 100 ms avg)
    const targetTitles = [
      'Finansal Yönetim',
      'Makro İktisat [12]',
      'Dönem Sonu Muhasebe İşlemleri [10]',
      'Performans Değerlendirme',
      'Endüstri İlişkileri',
      'İnsan Kaynakları Yönetimi [7]',
    ];

    const switchTargets: Array<{ index: number; expectedSnippet: string }> = [];
    const totalCount = await pageItems.count();
    for (let i = 0; i < totalCount && switchTargets.length < 10; i++) {
      const text = (await pageItems.nth(i).textContent()) || '';
      const matched = targetTitles.find((t) => text.includes(t));
      if (matched || switchTargets.length < 10) {
        const firstLineTitle = text.split('\n')[0]?.trim().slice(0, 18) || '';
        if (firstLineTitle.length >= 4) {
          switchTargets.push({ index: i, expectedSnippet: matched ?? firstLineTitle });
        }
      }
    }
    expect(switchTargets.length).toBeGreaterThanOrEqual(6);

    const switchDurationsMs: number[] = [];
    // Measure actual UI switch-to-paint latency from click event to title & editor paint
    for (const target of switchTargets) {
      const item = pageItems.nth(target.index);
      await item.scrollIntoViewIfNeeded();
      const testId = await item.getAttribute('data-testid');
      await page.evaluate((tid) => {
        const el = document.querySelector(`[data-testid="${tid}"]`);
        const titleInput = document.querySelector('[data-testid="note-title-input"]') as HTMLInputElement | null;
        (window as unknown as { __switchPerf?: Promise<number> }).__switchPerf = new Promise<number>((resolve) => {
          let tStart = performance.now();
          const prevTitle = titleInput?.value ?? '';
          el?.addEventListener(
            'click',
            () => {
              tStart = performance.now();
              const check = () => {
                const curTitle = (document.querySelector('[data-testid="note-title-input"]') as HTMLInputElement | null)?.value ?? '';
                if (curTitle !== prevTitle || performance.now() - tStart > 500) {
                  requestAnimationFrame(() => resolve(performance.now() - tStart));
                } else {
                  requestAnimationFrame(check);
                }
              };
              requestAnimationFrame(check);
            },
            { once: true, capture: true },
          );
        });
      }, testId);
      await item.click();
      const elapsed = await page.evaluate(() => (window as unknown as { __switchPerf: Promise<number> }).__switchPerf);
      await expect(page.locator('.cm-content')).toBeVisible();
      switchDurationsMs.push(elapsed);
    }

    const sortedSwitches = [...switchDurationsMs].sort((a, b) => a - b);
    const avgSwitchMs =
      switchDurationsMs.reduce((acc, v) => acc + v, 0) / switchDurationsMs.length;
    const p95SwitchMs = sortedSwitches[Math.min(sortedSwitches.length - 1, Math.floor(sortedSwitches.length * 0.95))];

    // 3. Turkish search latency (< 50 ms)
    const searchInput = page.getByTestId('page-search-input');
    const searchT0 = await page.evaluate(() => performance.now());
    await searchInput.fill('enflasyon');
    await expect
      .poll(async () => pageItems.count(), { timeout: 5000 })
      .toBeLessThan(totalCount);
    const searchT1 = await page.evaluate(() => performance.now());
    const searchMs = searchT1 - searchT0;

    console.log(
      `[PERF] corpus=${allMdPaths.length} coldStartMs=${coldStartMs} avgSwitchMs=${avgSwitchMs.toFixed(1)} p95SwitchMs=${p95SwitchMs.toFixed(1)} searchMs=${searchMs.toFixed(1)}`,
    );

    expect(coldStartMs).toBeLessThan(1000);
    expect(avgSwitchMs).toBeLessThan(100);
    expect(searchMs).toBeLessThan(50);
  });

  test('Test 6 — Ücretsiz Bulut Eşitleme Entegrasyonu (Yerel HTTP Sunucu + Çakışma Koruması)', async ({
    browser,
  }) => {
    const token = 'defterim-sync-secret-2026';
    const server = await startMockHttpSyncServer(token);

    const contextA: BrowserContext = await browser.newContext();
    const contextB: BrowserContext = await browser.newContext();

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      // Context A: create a new page + change app background color -> push sync
      await pageA.goto('/');
      await waitForAppReady(pageA);

      await pageA.getByTestId('new-page-button').click();
      await expect(pageA.getByTestId('note-title-input')).toHaveValue('Yeni Not', { timeout: 10000 });
      await pageA.getByTestId('note-title-input').fill('Ortak Ders Notu');
      await appendAtEndOfEditor(pageA, 'Başlangıç bulut içeriği: $$\\text{Denge} = Y_0$$');
      await waitForSaveSettled(pageA, 'Cihazda kaydedildi');

      await pageA.getByTestId('open-bg-picker-button').click();
      await pageA.getByTestId('bg-scope-app').click();
      await pageA.getByTestId('bg-preset-adacayi-yesili').click();
      await pageA.getByTestId('background-picker-dialog').getByRole('button', { name: 'Kapat' }).click();

      await configureAndSyncHttp(pageA, server.url, token, { testConnection: true });
      expect(server.getPutCount()).toBeGreaterThanOrEqual(1);

      // Context B: configure same endpoint -> pull sync -> verify note & background color synced cleanly
      await pageB.goto('/');
      await waitForAppReady(pageB);
      await configureAndSyncHttp(pageB, server.url, token);

      await pageB.getByTestId('page-list-pane').getByText('Ortak Ders Notu', { exact: true }).first().click();
      await expect(pageB.getByTestId('note-title-input')).toHaveValue('Ortak Ders Notu');

      const bgB = await pageB
        .locator('.defterim-editor-root')
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bgB).toBe('rgb(239, 247, 241)'); // #EFF7F1 Adaçayı Yeşili

      // Concurrent edit on the same page in both contexts
      await pageA.getByTestId('page-list-pane').getByText('Ortak Ders Notu', { exact: true }).first().click();
      const editA = 'Cihaz A eşzamanlı düzenleme: $$A = P(1+i)^n$$';
      await appendAtEndOfEditor(pageA, editA);
      await waitForSaveSettled(pageA, 'Cihazda kaydedildi');

      const editB = 'Cihaz B eşzamanlı düzenleme: $$B = \\frac{100}{2} = 50$$';
      await appendAtEndOfEditor(pageB, editB);
      await waitForSaveSettled(pageB, 'Cihazda kaydedildi');

      // Sync A first, then Sync B -> B must detect conflict and create Çakışma Kopyası
      await pageA.getByTestId('sync-now-button').click();
      await waitForSaveSettled(pageA, 'Bulutla eşitlendi');

      await pageB.getByTestId('sync-now-button').click();
      await expect(pageB.getByTestId('sync-conflict-banner')).toBeVisible({ timeout: 10000 });
      await expect(pageB.getByTestId('sync-conflict-banner')).toContainText('Çakışma Kopyası');

      const conflictItem = pageB.getByTestId('page-list-pane').getByText(/Çakışma Kopyası/).first();
      await expect(conflictItem).toBeVisible();

      // Verify neither A's edit nor B's edit was lost across the main page + conflict copy
      await pageB.getByTestId('page-list-pane').getByText('Ortak Ders Notu', { exact: true }).first().click();
      const mainText = await exportActiveMarkdown(pageB);

      await conflictItem.click();
      const conflictText = await exportActiveMarkdown(pageB);

      const combined = `${mainText}\n${conflictText}`;
      expect(combined).toContain(editA);
      expect(combined).toContain(editB);
    } finally {
      await contextA.close();
      await contextB.close();
      await server.close();
    }
  });

  test('Test 7 — Görsel Kanıt Ekran Görüntüleri (Agent-as-Judge)', async ({ page }) => {
    const { finansalPath, makroPath, muhasebePath } = assertCorpusReadable();
    fs.mkdirSync(JUDGE_SCREENSHOT_DIR, { recursive: true });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForAppReady(page);

    const fileInput = page.getByTestId('page-list-pane').locator('input[type="file"]');
    await fileInput.setInputFiles([finansalPath, makroPath, muhasebePath]);
    await expect(page.getByTestId('page-list-pane')).toContainText('Finansal Yönetim', {
      timeout: 15000,
    });
    await waitForSaveSettled(page, 'Cihazda kaydedildi');

    // 1. Desktop light theme + rendered LaTeX (Finansal Yönetim, scrolled to Hisse başına kazanç formula)
    await page.getByTestId('page-list-pane').getByText('Finansal Yönetim — 7. Ders Notu').first().click();
    await page.locator('.defterim-editor-scroll').evaluate((el) => {
      el.scrollTop = 3400;
    });
    await expect(page.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    await page.locator('.katex').first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(JUDGE_SCREENSHOT_DIR, '01-desktop-light-latex.png'),
      fullPage: false,
    });

    // 2. Desktop dark background (Gece Arduvaz) + KaTeX contrast
    await page.getByTestId('open-bg-picker-button').click();
    await page.getByTestId('bg-scope-app').click();
    await page.getByTestId('bg-preset-gece-arduvaz').click();
    await page.getByTestId('background-picker-dialog').getByRole('button', { name: 'Kapat' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.katex').first()).toBeVisible({ timeout: 10000 });
    await page.locator('.katex').first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(JUDGE_SCREENSHOT_DIR, '02-desktop-dark-bg.png'),
      fullPage: false,
    });

    // 3. Desktop split view editing + live preview of Turkish LaTeX + GFM table
    await page.getByTestId('open-bg-picker-button').click();
    await page.getByTestId('bg-scope-app').click();
    await page.getByTestId('bg-preset-sicak-krem').click();
    await page.getByTestId('background-picker-dialog').getByRole('button', { name: 'Kapat' }).click();
    await page.getByRole('tab', { name: 'Bölünmüş' }).click();
    const splitPreview = page.getByTestId('markdown-preview-pane');
    await expect(splitPreview).toContainText('Finansal Yönetim');
    await expect(splitPreview.locator('.katex').first()).toBeVisible();
    await splitPreview.locator('.katex').first().scrollIntoViewIfNeeded();
    await page.evaluate(
      () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    const splitBounds = await page.evaluate(() => {
      const cmHost = document.querySelector('.defterim-cm-host') as HTMLElement | null;
      const readPane = document.querySelector('.defterim-read-pane') as HTMLElement | null;
      if (!cmHost || !readPane) {
        throw new Error('Bölünmüş görünüm panelleri bulunamadı');
      }
      const cmHostRect = cmHost.getBoundingClientRect();
      const readRect = readPane.getBoundingClientRect();
      const cmLines = Array.from(cmHost.querySelectorAll('.cm-line')) as HTMLElement[];
      let maxLineRight = 0;
      for (const line of cmLines) {
        const r = line.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
          if (r.right > maxLineRight) maxLineRight = r.right;
        }
      }
      return {
        cmHostRight: cmHostRect.x + cmHostRect.width,
        maxLineRight,
        readPaneLeft: readRect.x,
      };
    });
    expect(splitBounds.cmHostRight).toBeLessThanOrEqual(splitBounds.readPaneLeft + 2);
    expect(splitBounds.maxLineRight).toBeLessThanOrEqual(splitBounds.readPaneLeft + 2);
    await page.screenshot({
      path: path.join(JUDGE_SCREENSHOT_DIR, '03-desktop-split-view.png'),
      fullPage: false,
    });

    // 4. Mobile 390x844 layout with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('tab', { name: 'Canlı' }).click();
    await expect(page.getByTestId('mobile-drawer-toggle')).toBeVisible();
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const drawer = document.querySelector('.defterim-drawer-pane') as HTMLElement | null;
            if (!drawer) return 0;
            const r = drawer.getBoundingClientRect();
            return r.x + r.width;
          }),
        { timeout: 5000 },
      )
      .toBeLessThanOrEqual(1);

    await page.locator('.defterim-editor-scroll').evaluate((el) => {
      el.scrollTop = Math.floor(el.scrollHeight * 0.28);
    });
    await page.evaluate(
      () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
    );
    for (let step = 0; step < 6; step++) {
      const hasInViewKatex = await page.evaluate(() => {
        const katexEls = Array.from(document.querySelectorAll('.cm-content .katex')) as HTMLElement[];
        return katexEls.some((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && r.bottom > 60 && r.top < window.innerHeight - 20;
        });
      });
      if (hasInViewKatex) break;
      await page.locator('.defterim-editor-scroll').evaluate((el) => {
        el.scrollTop += 450;
      });
      await page.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      );
    }
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const katexEls = Array.from(document.querySelectorAll('.cm-content .katex')) as HTMLElement[];
            return katexEls.some((el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && r.bottom > 60 && r.top < window.innerHeight - 20;
            });
          }),
        { timeout: 10000 },
      )
      .toBe(true);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    await page.screenshot({
      path: path.join(JUDGE_SCREENSHOT_DIR, '04-mobile-390x844.png'),
      fullPage: false,
    });
  });

  test('Test 8 — R1 Masaüstü ve Mobil (390x844) Akıllı Yapıştırma, Görsel Hiyerarşi ve Boşluk Eliminasyonu', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const createCleanNewNote = async (title: string) => {
      const mobileToggle = page.getByTestId('mobile-drawer-toggle');
      if (await mobileToggle.isVisible()) {
        await mobileToggle.click();
        await expect(page.locator('.defterim-drawer-pane')).toHaveClass(/is-open/);
      }
      await page.getByTestId('new-page-button').click();
      await expect(page.getByTestId('note-title-input')).toHaveValue('Yeni Not', {
        timeout: 10000,
      });
      await expect(page.locator('.defterim-drawer-pane')).not.toHaveClass(/is-open/);
      await page.getByTestId('note-title-input').fill(title);
      const cmContent = page.locator('.cm-content');
      await cmContent.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');
      await expect(cmContent).toHaveText('');
    };

    const claudeRichHtml = `
      <div>
        <h1>Üst Başlık H1</h1>
        <h2>Bölüm Başlığı H2</h2>
        <h5>Alt Detay H5</h5>
        <p><strong>Önemli:</strong> <mark>Vurgulanmış kavram</mark> ve <a href="https://example.com/not">ders bağlantısı</a>.&nbsp;\u200B</p>
        <div><br></div>
        <div><br></div>
        <p>&nbsp;</p>
        <ul>
          <li><p>Birinci madde işareti</p></li>
          <li><p>İkinci madde işareti</p></li>
        </ul>
        <ol>
          <li>Sıralı adım bir</li>
          <li>Sıralı adım iki</li>
        </ol>
        <hr />
        <pre><div><span>python</span><button aria-label="Copy">Copy</button></div><code>def vad_filter(beam_size=5):
    return beam_size * 2</code></pre>
        <span class="katex-display">
          <span class="katex">
            <span class="katex-mathml">
              <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
                <semantics>
                  <annotation encoding="application/x-tex">\\begin{aligned} \\text{Gelir} &= P \\times Q \\\\ \\text{Kâr} &= \\text{Gelir} - \\text{Maliyet} \\end{aligned}</annotation>
                </semantics>
              </math>
            </span>
            <span class="katex-html" aria-hidden="true">DUPLICATE_KATEX_TEXT</span>
          </span>
        </span>
        <table>
          <thead><tr><th>Değişken</th><th>Değer</th><th>Açıklama</th></tr></thead>
          <tbody>
            <tr><td><code>word_timestamps</code></td><td>100</td><td>Örnek satır</td></tr>
            <tr><td><code>beam_size</code></td><td>5</td><td>Parametre</td></tr>
          </tbody>
        </table>
        <p>Bitiş satırı</p>
      </div>
    `;

    // 1. Desktop (1440x900): paste rich Claude-style HTML via ClipboardEvent('paste')
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForAppReady(page);

    await createCleanNewNote('R1 Masaüstü Akıllı Yapıştırma');

    await page.evaluate((html) => {
      const target = document.querySelector('.cm-content') as HTMLElement | null;
      if (!target) throw new Error('.cm-content bulunamadı');
      target.focus();
      const dt = new DataTransfer();
      dt.setData('text/html', html);
      dt.setData('text/plain', 'plain fallback');
      const evt = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(evt);
    }, claudeRichHtml);

    // Move cursor to the very last line so all prior blocks render in non-active live mode
    await page.locator('.cm-line', { hasText: 'Bitiş satırı' }).first().click();

    // Verify no copy-button or duplicate KaTeX garbage, and snake_case preserved
    const exportedMd = await exportActiveMarkdown(page);
    expect(exportedMd).not.toContain('pythonCopy');
    expect(exportedMd).not.toContain('DUPLICATE_KATEX_TEXT');
    expect(exportedMd).toContain('vad_filter');
    expect(exportedMd).toContain('beam_size');
    expect(exportedMd).toContain('word_timestamps');
    expect(exportedMd).toContain('==Vurgulanmış kavram==');
    expect(exportedMd).not.toMatch(/\n{3,}/);

    // Verify live-preview visual hierarchy, non-active HR hidden, KaTeX rendered, and compact vertical gaps
    await expect(page.locator('.cm-content .katex').first()).toBeVisible({ timeout: 10000 });
    expect(await page.locator('.cm-content .katex-error').count()).toBe(0);

    const liveMetrics = await page.evaluate(() => {
      const cmContent = document.querySelector('.cm-content') as HTMLElement | null;
      if (!cmContent) throw new Error('.cm-content yok');

      const bodyStyle = getComputedStyle(cmContent);
      const lines = Array.from(cmContent.children) as HTMLElement[];

      const h1Line = lines.find((el) => el.textContent?.includes('Üst Başlık H1'));
      const h2Line = lines.find((el) => el.textContent?.includes('Bölüm Başlığı H2'));
      const h5Line = lines.find((el) => el.textContent?.includes('Alt Detay H5'));
      const codeLine = lines.find((el) => el.textContent?.includes('def vad_filter'));
      const boldEl = cmContent.querySelector('strong, .cm-defterim-bold') as HTMLElement | null;
      const markEl = cmContent.querySelector('mark, .cm-defterim-highlight') as HTMLElement | null;
      const linkEl = cmContent.querySelector('a, .cm-defterim-link') as HTMLElement | null;

      // Non-active HR line must not show raw "---" text
      const rawHrLineVisible = lines.some((el) => el.textContent?.trim() === '---');

      // Measure vertical gaps between consecutive visible content blocks
      const visibleBlocks = lines.filter((el) => {
        const text = (el.textContent ?? '').trim();
        return (
          text.length > 0 ||
          Boolean(el.querySelector('.katex, table, hr, [role="separator"], [class*="hr"]')) ||
          el.className.includes('hr')
        );
      });

      let maxGapPx = 0;
      for (let i = 1; i < visibleBlocks.length; i += 1) {
        const prevRect = visibleBlocks[i - 1].getBoundingClientRect();
        const nextRect = visibleBlocks[i].getBoundingClientRect();
        const gap = nextRect.top - prevRect.bottom;
        if (gap > maxGapPx) {
          maxGapPx = gap;
        }
      }

      return {
        bodyColor: bodyStyle.color,
        bodyFontSize: parseFloat(bodyStyle.fontSize),
        h1FontSize: h1Line ? parseFloat(getComputedStyle(h1Line).fontSize) : 0,
        h1Color: h1Line ? getComputedStyle(h1Line).color : '',
        h2FontSize: h2Line ? parseFloat(getComputedStyle(h2Line).fontSize) : 0,
        h2Color: h2Line ? getComputedStyle(h2Line).color : '',
        h5Color: h5Line ? getComputedStyle(h5Line).color : '',
        boldWeight: boldEl ? Number(getComputedStyle(boldEl).fontWeight) : 0,
        markBg: markEl ? getComputedStyle(markEl).backgroundColor : '',
        linkColor: linkEl ? getComputedStyle(linkEl).color : '',
        codeBg: codeLine ? getComputedStyle(codeLine).backgroundColor : '',
        rawHrLineVisible,
        maxGapPx,
        visibleBlockCount: visibleBlocks.length,
      };
    });

    expect(liveMetrics.visibleBlockCount).toBeGreaterThanOrEqual(8);
    expect(liveMetrics.h1FontSize).toBeGreaterThan(liveMetrics.h2FontSize);
    expect(liveMetrics.h2FontSize).toBeGreaterThan(liveMetrics.bodyFontSize);
    expect(liveMetrics.h1Color).not.toBe(liveMetrics.bodyColor);
    expect(liveMetrics.h2Color).not.toBe(liveMetrics.bodyColor);
    expect(liveMetrics.h5Color).not.toBe(liveMetrics.bodyColor);
    expect(liveMetrics.boldWeight).toBeGreaterThanOrEqual(600);
    expect(liveMetrics.markBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(liveMetrics.linkColor).not.toBe(liveMetrics.bodyColor);
    expect(liveMetrics.codeBg).not.toBe('rgba(0, 0, 0, 0)');
    expect(liveMetrics.rawHrLineVisible).toBe(false);
    expect(liveMetrics.maxGapPx).toBeLessThanOrEqual(42);

    // 2. Check Bölünmüş and Okuma modes parity (<mark>, <h5>, links, colored lists, tables, KaTeX)
    await page.getByRole('tab', { name: 'Bölünmüş' }).click();
    const previewPane = page.getByTestId('markdown-preview-pane');
    await expect(previewPane.locator('h5')).toContainText('Alt Detay H5');
    await expect(previewPane.locator('mark')).toContainText('Vurgulanmış kavram');
    await expect(previewPane.locator('a[href="https://example.com/not"]')).toBeVisible();
    await expect(previewPane.locator('hr')).toHaveCount(1);
    await expect(previewPane.locator('table')).toHaveCount(1);
    await expect(previewPane.locator('.katex-display')).toBeVisible();
    expect(await previewPane.locator('.katex-error').count()).toBe(0);
    await expect(previewPane.locator('em')).toHaveCount(0); // snake_case must not become <em>

    await page.getByRole('tab', { name: 'Okuma' }).click();
    await expect(previewPane.locator('mark')).toContainText('Vurgulanmış kavram');
    const readMaxGap = await previewPane.evaluate((el) => {
      const blocks = Array.from(el.children) as HTMLElement[];
      let maxGap = 0;
      for (let i = 1; i < blocks.length; i += 1) {
        const gap =
          blocks[i].getBoundingClientRect().top - blocks[i - 1].getBoundingClientRect().bottom;
        if (gap > maxGap) maxGap = gap;
      }
      return maxGap;
    });
    expect(readMaxGap).toBeLessThanOrEqual(42);

    // 3. Mobile (390x844): simulate mobile beforeinput (insertFromPaste) with HTML + plain fallback
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('tab', { name: 'Canlı' }).click();
    await createCleanNewNote('R1 Mobil Yapıştırma');

    // 3a. Mobile beforeinput with dataTransfer
    await page.evaluate((html) => {
      const target = document.querySelector('.cm-content') as HTMLElement | null;
      if (!target) throw new Error('.cm-content bulunamadı');
      target.focus();
      const dt = new DataTransfer();
      dt.setData('text/html', html);
      dt.setData('text/plain', 'mobil fallback');
      const evt = new InputEvent('beforeinput', {
        inputType: 'insertFromPaste',
        dataTransfer: dt,
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(evt);
    }, claudeRichHtml);

    // 3b. Mobile beforeinput with data string only (no dataTransfer)
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const target = document.querySelector('.cm-content') as HTMLElement | null;
      if (!target) throw new Error('.cm-content bulunamadı');
      target.focus();
      const evt = new InputEvent('beforeinput', {
        inputType: 'insertFromPaste',
        data: 'Mobil pano:\u2028•\u00A0Madde X\n\n\n•\u00A0Madde Y',
        bubbles: true,
        cancelable: true,
      });
      target.dispatchEvent(evt);
    });

    await page.locator('.cm-line', { hasText: 'Madde Y' }).first().click();

    await expect(page.locator('.cm-content')).toContainText('Madde X');
    await expect(page.locator('.cm-content')).toContainText('Madde Y');
    expect(await page.locator('.cm-content .katex-error').count()).toBe(0);

    const mobileExport = await exportActiveMarkdown(page);
    expect(mobileExport).not.toContain('pythonCopy');
    expect(mobileExport).not.toContain('\u2028');
    expect(mobileExport).toContain('- Madde X\n- Madde Y');

    // Zero horizontal overflow on 390x844 in both Canlı and Okuma modes
    const liveOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(liveOverflow.scrollWidth).toBeLessThanOrEqual(liveOverflow.clientWidth + 2);

    await page.getByRole('tab', { name: 'Okuma' }).click();
    await expect(previewPane.locator('.katex').first()).toBeVisible();
    const readOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(readOverflow.scrollWidth).toBeLessThanOrEqual(readOverflow.clientWidth + 2);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 9 — R1 Gerçek Türkçe Ders Notları Yapıştırma ve Önizleme (Downloads\\Music)', async ({
    page,
  }) => {
    const { finansalPath, makroPath, muhasebePath } = assertCorpusReadable();
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForAppReady(page);

    for (const [label, filePath] of [
      ['Finansal', finansalPath],
      ['Makro', makroPath],
      ['Muhasebe', muhasebePath],
    ] as const) {
      const sampleText = fs.readFileSync(filePath, 'utf8').slice(0, 6000);
      await page.getByTestId('new-page-button').click();
      await expect(page.getByTestId('note-title-input')).toHaveValue('Yeni Not', {
        timeout: 10000,
      });
      await page.getByTestId('note-title-input').fill(`Yapıştırma — ${label}`);

      const cmContent = page.locator('.cm-content');
      await cmContent.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Backspace');

      await page.evaluate((plain) => {
        const target = document.querySelector('.cm-content') as HTMLElement | null;
        if (!target) throw new Error('.cm-content bulunamadı');
        target.focus();
        const dt = new DataTransfer();
        dt.setData('text/plain', plain);
        target.dispatchEvent(
          new ClipboardEvent('paste', {
            clipboardData: dt,
            bubbles: true,
            cancelable: true,
          }),
        );
      }, sampleText);

      await page.getByRole('tab', { name: 'Okuma' }).click();
      const preview = page.getByTestId('markdown-preview-pane');
      await expect(preview).toBeVisible();
      expect(await preview.locator('.katex-error').count()).toBe(0);
      await page.getByRole('tab', { name: 'Canlı' }).click();
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('Test 10 — R2 Ctrl+A İki Aşamalı Aşamalı Seçim (Canlı, Okuma ve Dış Arayüz Koruması)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await waitForAppReady(page);

    await page.getByTestId('new-page-button').click();
    await expect(page.getByTestId('note-title-input')).toHaveValue('Yeni Not', { timeout: 10000 });
    await page.getByTestId('note-title-input').fill('R2 Ctrl+A Test Notu');

    const testDoc = [
      '# Başlık Satırı',
      '',
      'Birinci paragraf satırı',
      'İkinci paragraf satırı',
      'Üçüncü paragraf satırı',
      '',
      '- Liste madde bir',
      '- Liste madde iki',
      '  - Alt liste maddesi',
      '',
      '```python',
      'def ilk():',
      '    return 1',
      '',
      'def ikinci():',
      '    return 2',
      '```',
      '',
      'Kapanış paragrafı',
    ].join('\n');

    const cmContent = page.locator('.cm-content');
    await cmContent.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.insertText(testDoc);

    const getSelectionState = () =>
      page.evaluate(() => {
        const sel = window.getSelection();
        const text = sel ? sel.toString() : '';
        const anchorNode = sel?.anchorNode ?? null;
        const focusNode = sel?.focusNode ?? null;

        const isInside = (selector: string): boolean => {
          const el = document.querySelector(selector);
          if (!el) return false;
          const anchorIn = anchorNode ? el.contains(anchorNode) : false;
          const focusIn = focusNode ? el.contains(focusNode) : false;
          return anchorIn || focusIn;
        };

        const intersects = (selector: string): boolean => {
          const el = document.querySelector(selector);
          if (!el || !sel || sel.rangeCount === 0) return false;
          for (let i = 0; i < sel.rangeCount; i += 1) {
            if (sel.getRangeAt(i).intersectsNode(el)) return true;
          }
          return false;
        };

        return {
          text,
          rangeCount: sel?.rangeCount ?? 0,
          inCmContent: isInside('.cm-content'),
          inReadPane: isInside('[data-testid="markdown-preview-pane"]'),
          leaksToSidebar: intersects('[data-testid="notebook-sidebar"]'),
          leaksToPageList: intersects('[data-testid="page-list-pane"]'),
          leaksToRibbon: intersects('.defterim-ribbon'),
          leaksToTopbar: intersects('.defterim-topbar-row'),
        };
      });

    // 1. Live mode — multi-line paragraph: 1st Ctrl+A -> paragraph only, 2nd Ctrl+A -> full note only
    await page.locator('.cm-line', { hasText: 'İkinci paragraf satırı' }).click();
    await page.keyboard.press('Control+a');
    const paraSel1 = await getSelectionState();
    expect(paraSel1.text).toContain('Birinci paragraf satırı');
    expect(paraSel1.text).toContain('İkinci paragraf satırı');
    expect(paraSel1.text).toContain('Üçüncü paragraf satırı');
    expect(paraSel1.text).not.toContain('# Başlık Satırı');
    expect(paraSel1.text).not.toContain('Liste madde bir');
    expect(paraSel1.text).not.toContain('Kapanış paragrafı');

    await page.keyboard.press('Control+a');
    const paraSel2 = await getSelectionState();
    expect(paraSel2.text).toContain('# Başlık Satırı');
    expect(paraSel2.text).toContain('Kapanış paragrafı');
    expect(paraSel2.inCmContent).toBe(true);
    expect(paraSel2.leaksToSidebar).toBe(false);
    expect(paraSel2.leaksToPageList).toBe(false);
    expect(paraSel2.leaksToRibbon).toBe(false);
    expect(paraSel2.leaksToTopbar).toBe(false);

    // 2. Live mode — fenced code block with internal blank line: 1st Ctrl+A -> entire code block
    await page.locator('.cm-line', { hasText: 'return 1' }).click();
    await page.keyboard.press('Control+a');
    const codeSel1 = await getSelectionState();
    expect(codeSel1.text).toContain('def ilk():');
    expect(codeSel1.text).toContain('def ikinci():');
    expect(codeSel1.text).not.toContain('# Başlık Satırı');
    expect(codeSel1.text).not.toContain('Kapanış paragrafı');

    await page.keyboard.press('Control+a');
    const codeSel2 = await getSelectionState();
    expect(codeSel2.text).toContain('# Başlık Satırı');
    expect(codeSel2.text).toContain('Kapanış paragrafı');

    // 3. Live mode — contiguous list block: 1st Ctrl+A -> list block only
    await page.locator('.cm-line', { hasText: 'Liste madde iki' }).click();
    await page.keyboard.press('Control+a');
    const listSel1 = await getSelectionState();
    expect(listSel1.text).toContain('Liste madde bir');
    expect(listSel1.text).toContain('Alt liste maddesi');
    expect(listSel1.text).not.toContain('Birinci paragraf satırı');
    expect(listSel1.text).not.toContain('Kapanış paragrafı');

    // 4. Outer UI / non-input focus guard: Ctrl+A on shell/meta/sidebar must NOT select outer UI
    await page.locator('.defterim-page-meta').click();
    await page.keyboard.press('Control+a');
    const outerGuard = await getSelectionState();
    expect(outerGuard.leaksToSidebar).toBe(false);
    expect(outerGuard.leaksToPageList).toBe(false);
    expect(outerGuard.leaksToRibbon).toBe(false);
    expect(outerGuard.leaksToTopbar).toBe(false);

    // 5. Read mode (Okuma): 1st Ctrl+A -> active block (<p>), 2nd Ctrl+A -> entire <article>, zero UI leak
    await page.getByRole('tab', { name: 'Okuma' }).click();
    const readPane = page.getByTestId('markdown-preview-pane');
    await expect(readPane).toBeVisible();

    const targetPara = readPane.locator('p', { hasText: 'İkinci paragraf satırı' });
    await targetPara.dblclick();

    await page.keyboard.press('Control+a');
    const readSel1 = await getSelectionState();
    expect(readSel1.inReadPane).toBe(true);
    expect(readSel1.text).toContain('Birinci paragraf satırı');
    expect(readSel1.text).toContain('Üçüncü paragraf satırı');
    expect(readSel1.text).not.toContain('Başlık Satırı');
    expect(readSel1.text).not.toContain('Kapanış paragrafı');

    await page.keyboard.press('Control+a');
    const readSel2 = await getSelectionState();
    expect(readSel2.inReadPane).toBe(true);
    expect(readSel2.text).toContain('Başlık Satırı');
    expect(readSel2.text).toContain('Kapanış paragrafı');
    expect(readSel2.leaksToSidebar).toBe(false);
    expect(readSel2.leaksToPageList).toBe(false);
    expect(readSel2.leaksToRibbon).toBe(false);
    expect(readSel2.leaksToTopbar).toBe(false);
  });
});
