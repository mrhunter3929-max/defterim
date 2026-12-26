import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const distDir = path.join(projectRoot, 'dist');
const androidAssetsPublicDir = path.join(
  projectRoot,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'public'
);

function syncAndroidAssets() {
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distDir) || !fs.existsSync(indexHtmlPath)) {
    throw new Error(
      `Web derleme çıktısı bulunamadı: "${indexHtmlPath}" mevcut değil. Önce "npm run build" çalıştırın.`
    );
  }

  // Eski dosyaları temizle
  fs.rmSync(androidAssetsPublicDir, { recursive: true, force: true });
  fs.mkdirSync(androidAssetsPublicDir, { recursive: true });

  let copiedFiles = 0;

  function copyRecursive(srcDir, destDir) {
    const entries = fs.readdirSync(srcDir, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);

      if (entry.isDirectory()) {
        fs.mkdirSync(destPath, { recursive: true });
        copyRecursive(srcPath, destPath);
      } else if (entry.isFile()) {
        // Kaynak haritalarını (.map) APK boyutunu şişirmemek için hariç tut
        if (entry.name.endsWith('.map')) {
          continue;
        }
        // Service worker APK içinde kullanılmaz; yalnızca web PWA için
        if (srcDir === distDir && entry.name === 'sw.js') {
          continue;
        }
        fs.copyFileSync(srcPath, destPath);
        copiedFiles += 1;
      }
    }
  }

  copyRecursive(distDir, androidAssetsPublicDir);

  if (!fs.existsSync(path.join(androidAssetsPublicDir, 'index.html'))) {
    throw new Error('Eşitleme sonrası android assets/public/index.html doğrulanamadı.');
  }

  console.log(
    `[sync-android-assets] ${copiedFiles} dosya başarıyla kopyalandı -> ${androidAssetsPublicDir}`
  );
}

try {
  syncAndroidAssets();
} catch (error) {
  console.error('[sync-android-assets] HATA:', error instanceof Error ? error.message : error);
  process.exit(1);
}
