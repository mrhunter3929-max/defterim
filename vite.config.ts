import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const FONT_EXCLUDED_EXTENSIONS = new Set(['.ttf', '.woff', '.eot', '.otf']);
const PRECACHE_MARKER = '/*__PRECACHE_INJECT__*/';

function collectPrecacheAssets(distDir: string): string[] {
  const assets: string[] = [];

  const walk = (currentDir: string) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }

      const relPosix = path.relative(distDir, fullPath).split(path.sep).join('/');
      if (relPosix === 'sw.js' || relPosix.endsWith('.map')) {
        continue;
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (FONT_EXCLUDED_EXTENSIONS.has(ext)) {
        // KaTeX .ttf/.woff dosyalarını atla; yalnızca .woff2 önbelleğe alınır (~1 MB tasarruf)
        continue;
      }

      const isRootShell = relPosix === 'index.html' || relPosix === 'manifest.webmanifest';
      const isIcon = relPosix.startsWith('icons/');
      const isAsset = relPosix.startsWith('assets/');

      if (isRootShell || isIcon || isAsset) {
        assets.push(`./${relPosix}`);
      }
    }
  };

  if (fs.existsSync(distDir)) {
    walk(distDir);
  }

  assets.sort((a, b) => a.localeCompare(b));
  if (!assets.includes('./')) {
    assets.unshift('./');
  }
  return assets;
}

function swPrecacheInjectorPlugin(): Plugin {
  let outDir = 'dist';

  return {
    name: 'defterim-sw-precache-injector',
    apply: 'build',
    configResolved(resolvedConfig) {
      outDir = path.resolve(resolvedConfig.root, resolvedConfig.build.outDir);
    },
    closeBundle() {
      const swPath = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) {
        return;
      }

      const precacheList = collectPrecacheAssets(outDir);
      const cacheVersion = crypto
        .createHash('sha256')
        .update(precacheList.join('|'))
        .digest('hex')
        .slice(0, 10);
      const injection =
        `self.__CACHE_VERSION__ = ${JSON.stringify(cacheVersion)};\n` +
        `self.__PRECACHE_ASSETS__ = ${JSON.stringify(precacheList, null, 2)};`;
      const swContent = fs.readFileSync(swPath, 'utf8');

      let updated: string;
      if (swContent.includes(PRECACHE_MARKER)) {
        updated = swContent.replace(PRECACHE_MARKER, injection);
      } else {
        updated = `${injection}\n${swContent}`;
      }

      fs.writeFileSync(swPath, updated, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), swPrecacheInjectorPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
  },
});
