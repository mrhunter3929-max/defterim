import type {
  ExportMarkdownFileFn,
  ImportedMarkdownNote,
  ImportMarkdownFileFn,
} from '../types/contracts';
import type { Page } from '../types/models';

export function deriveTitleFromMarkdown(content: string, fallbackFileName: string): string {
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let fenceChar = '';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!inFence) {
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        inFence = true;
        fenceChar = trimmed.slice(0, 3);
        continue;
      }
      const match = /^#\s+(.+?)\s*#*\s*$/.exec(rawLine);
      if (match && match[1].trim().length > 0) {
        return match[1].trim();
      }
    } else if (trimmed.startsWith(fenceChar)) {
      inFence = false;
      fenceChar = '';
    }
  }

  const stripped = fallbackFileName
    .replace(/\.(md|markdown|txt)$/i, '')
    .trim();
  return stripped.length > 0 ? stripped : 'Adsız Not';
}

function readFileAsTextFallback(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error('Dosya okuma arayüzü bu ortamda kullanılamıyor.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Dosya okunamadı.'));
    };
    reader.readAsText(file, 'utf-8');
  });
}

export const importMarkdownFile: ImportMarkdownFileFn = async (
  file: File,
): Promise<ImportedMarkdownNote> => {
  const content =
    typeof file.text === 'function' ? await file.text() : await readFileAsTextFallback(file);

  const title = deriveTitleFromMarkdown(content, file.name);
  const sizeBytes =
    typeof file.size === 'number' && file.size > 0
      ? file.size
      : new TextEncoder().encode(content).byteLength;

  return {
    title,
    content,
    fileName: file.name,
    sizeBytes,
  };
};

export function sanitizeFileName(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');

  const base = cleaned.length > 0 ? cleaned : 'Adsız Not';
  return base.toLocaleLowerCase('tr-TR').endsWith('.md') ? base : `${base}.md`;
}

export const exportMarkdownFile: ExportMarkdownFileFn = (page: Page): void => {
  const filename = sanitizeFileName(page.title || 'Adsız Not');
  const mimeType = 'text/markdown;charset=utf-8';

  if (typeof window !== 'undefined' && window.AndroidBridge) {
    window.AndroidBridge.saveExportedFile(filename, mimeType, page.content);
    return;
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }

  const blob = new Blob([page.content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
};

export function sanitizePdfJobTitle(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return cleaned.length > 0 ? cleaned : 'Adsız Not';
}

export function exportNoteToPdf(page: Page): void {
  const title = sanitizePdfJobTitle(page.title || 'Adsız Not');

  if (typeof window !== 'undefined' && typeof window.AndroidBridge?.exportPdf === 'function') {
    window.AndroidBridge.exportPdf(title);
    return;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const previousTitle = document.title;
  document.title = title;

  let restored = false;
  const restoreTitle = () => {
    if (restored) return;
    restored = true;
    document.title = previousTitle;
    window.removeEventListener('afterprint', restoreTitle);
  };

  window.addEventListener('afterprint', restoreTitle);
  window.print();
  window.setTimeout(restoreTitle, 1500);
}
