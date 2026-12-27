import type { Notebook, Page, Section, SyncConfig, ThemeSettings } from '../types/models';

export interface BackgroundPreset {
  id: string;
  label: string;
  hex: string;
  isDark: boolean;
  description: string;
}

export interface SectionAccentPreset {
  id: string;
  label: string;
  hex: string;
}

export interface LatexSnippetTemplate {
  id: string;
  label: string;
  category: 'temel' | 'finans' | 'matematik';
  displayMode: boolean;
  snippet: string;
  description: string;
}

export const BOOT_THEME_STORAGE_KEY = 'defterim.bootTheme';
export const DIRTY_BUFFER_STORAGE_KEY = 'defterim.dirtyBuffer';
export const DEVICE_ID_STORAGE_KEY = 'defterim.deviceId';
export const PENDING_SYNC_STORAGE_KEY = 'defterim.pendingSync';
export const LAST_ACTIVE_PAGE_STORAGE_KEY = 'defterim.lastActivePageId';
export const AUTO_FIX_PASTE_STORAGE_KEY = 'defterim.autoFixPaste';

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'klasik-kagit',
    label: 'Klasik Kâğıt',
    hex: '#FFFFFF',
    isDark: false,
    description: 'Temiz ve parlak beyaz yazı tuvali',
  },
  {
    id: 'sicak-krem',
    label: 'Sıcak Krem',
    hex: '#FAF7F0',
    isDark: false,
    description: 'Göz yormayan sıcak defter kâğıdı',
  },
  {
    id: 'onenote-lavanta',
    label: 'OneNote Lavanta',
    hex: '#F5F0FA',
    isDark: false,
    description: 'Yumuşak mor tonlu OneNote çalışma alanı',
  },
  {
    id: 'adacayi-yesili',
    label: 'Adaçayı Yeşili',
    hex: '#EFF7F1',
    isDark: false,
    description: 'Uzun çalışma oturumları için ferah yeşil',
  },
  {
    id: 'gokyuzu-mavisi',
    label: 'Gökyüzü Mavisi',
    hex: '#EEF4FB',
    isDark: false,
    description: 'Sakin ve odaklanmış mavi ton',
  },
  {
    id: 'yumusak-seftali',
    label: 'Yumuşak Şeftali',
    hex: '#FDF3EB',
    isDark: false,
    description: 'Sıcak ve davetkâr pastel ton',
  },
  {
    id: 'gece-arduvaz',
    label: 'Gece Arduvaz',
    hex: '#1E222B',
    isDark: true,
    description: 'Düşük ışıkta yüksek kontrastlı gece modu',
  },
  {
    id: 'komur-koyu',
    label: 'Kömür Koyu',
    hex: '#14171D',
    isDark: true,
    description: 'Derin koyu tuval ve parlak mürekkep',
  },
];

export const SECTION_ACCENT_PRESETS: SectionAccentPreset[] = [
  { id: 'mor', label: 'OneNote Moru', hex: '#7719AA' },
  { id: 'mavi', label: 'Kobalt Mavi', hex: '#1D6FD8' },
  { id: 'yesil', label: 'Zümrüt Yeşili', hex: '#1E824C' },
  { id: 'turuncu', label: 'Kehribar Turuncu', hex: '#D96B16' },
  { id: 'kirmizi', label: 'Yakut Kırmızı', hex: '#C0392B' },
  { id: 'turkuaz', label: 'Okyanus Turkuaz', hex: '#0E7C86' },
];

export const TURKISH_LATEX_SNIPPETS: LatexSnippetTemplate[] = [
  {
    id: 'eps-formulu',
    label: 'Hisse Başına Kazanç (Kesir)',
    category: 'finans',
    displayMode: true,
    snippet: '$$\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}$$',
    description: 'Türkçe metin ve kesir örneği',
  },
  {
    id: 'tasarruf-denklemi',
    label: 'Tasarruf Denklemi',
    category: 'finans',
    displayMode: true,
    snippet: '$$\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}$$',
    description: 'Temel gelir-gider dengesi',
  },
  {
    id: 'oran-yuzde',
    label: 'Oran ve Yüzde ({,}, \\%)',
    category: 'finans',
    displayMode: true,
    snippet: '$$\\text{Oran} = \\frac{1}{n} = \\frac{1}{5} = 0{,}20 = \\%20$$',
    description: 'Türkçe ondalık virgül ve yüzde gösterimi',
  },
  {
    id: 'anuite-taksit',
    label: 'Anüite Taksit Formülü',
    category: 'finans',
    displayMode: true,
    snippet: '$$A = P \\cdot i \\cdot \\dfrac{(1+i)^n}{(1+i)^n - 1}$$',
    description: 'Eşit taksitli kredi / anüite formülü',
  },
  {
    id: 'satir-ici-kesir',
    label: 'Satır İçi Kesir ($...$)',
    category: 'temel',
    displayMode: false,
    snippet: '$\\frac{\\text{Pay}}{\\text{Payda}}$',
    description: 'Metin akışı içinde kesir ifadesi',
  },
  {
    id: 'toplam-notasyonu',
    label: 'Toplam (Sigma)',
    category: 'matematik',
    displayMode: true,
    snippet: '$$\\sum_{k=1}^{n} x_k = x_1 + x_2 + \\dots + x_n$$',
    description: 'İndisli toplam ifadesi',
  },
  {
    id: 'turev-integral',
    label: 'Türev ve Belirli İntegral',
    category: 'matematik',
    displayMode: true,
    snippet: '$$\\frac{d}{dx} \\int_{a}^{x} f(t)\\,dt = f(x)$$',
    description: 'Analiz temel teoremi şablonu',
  },
];

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  appBackgroundColor: '#FAF7F0',
  sidebarAccentColor: '#7719AA',
  fontSizePx: 16,
  lineWidthMode: 'comfortable',
  updatedAt: 0,
  revision: 1,
};

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  provider: 'none',
  autoSyncIntervalMs: 60000,
  lastSyncedRevision: 0,
  lastSyncedHashes: {},
};

export function createStarterSeed(now = Date.now()): {
  notebook: Notebook;
  section: Section;
  page: Page;
} {
  const notebook: Notebook = {
    id: 'nb-kisisel',
    title: 'Kişisel Notlarım',
    color: '#7719AA',
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };

  const section: Section = {
    id: 'sec-dersler',
    notebookId: notebook.id,
    title: 'Hızlı Başlangıç',
    color: '#1D6FD8',
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };

  const content = [
    '# Defterim’e Hoş Geldiniz',
    '',
    'Bu çalışma alanı **OneNote kalitesinde** zengin metin düzenlemeyi, otomatik **LaTeX** matematik işlemeyi ve güvenilir çevrimdışı yerel kaydı bir araya getirir.',
    '',
    '## Otomatik Türkçe LaTeX Örnekleri',
    '',
    'Satır içi formül: $\\text{Kâr marjı} = \\frac{\\text{Net kâr}}{\\text{Satışlar}}$ ve yüzde gösterimi $\\%20$.',
    '',
    '$$\\text{Hisse başına kazanç} = \\frac{\\text{Net kâr}}{\\text{Hisse sayısı}}$$',
    '',
    '$$\\text{Tasarruf} = \\text{Gelir} - \\text{Gider}$$',
    '',
    '$$\\text{Oran} = \\frac{1}{n} = \\frac{1}{5} = 0{,}20 = \\%20$$',
    '',
    '## Yapılacaklar ve Tablolar',
    '',
    '- [x] Çevrimdışı yerel kayıt aktif',
    '- [ ] Üst şeritten arka plan rengini deneyin',
    '- [ ] İsterseniz `.md` ders notlarınızı içe aktarın',
    '',
    '| Kalem | Açıklama | Oran |',
    '| --- | --- | ---: |',
    '| Gelir | Dönem içi satış toplamı | %100 |',
    '| Tasarruf | Net birikim payı | %20 |',
    '',
    '> **İpucu:** Herhangi bir formülün üzerine tıklayarak ham LaTeX kodunu düzenleyebilir, imleci dışarı çıkararak anında önizlemeye dönebilirsiniz.',
  ].join('\n');

  const page: Page = {
    id: 'page-hos-geldiniz',
    sectionId: section.id,
    title: 'Defterim’e Hoş Geldiniz',
    content,
    pinned: true,
    order: 0,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    contentHash: 'seed-v1',
  };

  return { notebook, section, page };
}
