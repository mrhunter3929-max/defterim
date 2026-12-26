export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ComputedThemeTokens {
  isDark: boolean;
  effectiveBg: string;
  accentHex: string;
  accentContrast: string;
  cssVariables: Record<string, string>;
}

const HEX_6_RE = /^#?([0-9a-fA-F]{6})$/;
const HEX_3_RE = /^#?([0-9a-fA-F]{3})$/;

export function isValidHexColor(value: string | undefined | null): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return HEX_6_RE.test(trimmed) || HEX_3_RE.test(trimmed);
}

export function normalizeHexColor(value: string | undefined | null, fallback = '#FAF7F0'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const match6 = HEX_6_RE.exec(trimmed);
  if (match6) {
    return `#${match6[1].toUpperCase()}`;
  }
  const match3 = HEX_3_RE.exec(trimmed);
  if (match3) {
    const [r, g, b] = match3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function hexToRgb(hex: string): RgbColor {
  const clean = normalizeHexColor(hex);
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const t = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function isDarkColor(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.35;
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lA = getRelativeLuminance(hexA);
  const lB = getRelativeLuminance(hexB);
  const lighter = Math.max(lA, lB);
  const darker = Math.min(lA, lB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getContrastInk(backgroundHex: string): string {
  const darkInk = '#1E2430';
  const lightInk = '#FFFFFF';
  return getContrastRatio(backgroundHex, lightInk) >= getContrastRatio(backgroundHex, darkInk)
    ? lightInk
    : darkInk;
}

export function computeThemeTokens(
  backgroundHex: string,
  sidebarAccentHex: string
): ComputedThemeTokens {
  const effectiveBg = normalizeHexColor(backgroundHex, '#FAF7F0');
  const accentHex = normalizeHexColor(sidebarAccentHex, '#7719AA');
  const isDark = isDarkColor(effectiveBg);
  const accentContrast = getContrastInk(accentHex);

  if (isDark) {
    const bgElevated = mixHex(effectiveBg, '#FFFFFF', 0.07);
    const bgSidebar = mixHex(effectiveBg, '#000000', 0.22);
    const bgPagelist = mixHex(effectiveBg, '#000000', 0.12);
    const activeTint = mixHex(accentHex, '#FFFFFF', 0.28);

    return {
      isDark: true,
      effectiveBg,
      accentHex,
      accentContrast,
      cssVariables: {
        '--bg-canvas': effectiveBg,
        '--bg-surface': 'rgba(255, 255, 255, 0.06)',
        '--bg-elevated': bgElevated,
        '--bg-sidebar': bgSidebar,
        '--bg-pagelist': bgPagelist,
        '--bg-hover': 'rgba(255, 255, 255, 0.08)',
        '--bg-active': hexToRgba(activeTint, 0.24),
        '--text-primary': '#F3F4F6',
        '--text-secondary': '#D1D5DB',
        '--text-muted': '#9CA3AF',
        '--border-subtle': 'rgba(255, 255, 255, 0.12)',
        '--border-strong': 'rgba(255, 255, 255, 0.22)',
        '--accent-color': accentHex,
        '--accent-contrast': accentContrast,
        '--accent-soft': hexToRgba(activeTint, 0.18),
        '--katex-ink': '#F3F4F6',
        '--code-bg': 'rgba(255, 255, 255, 0.08)',
        '--blockquote-bg': hexToRgba(activeTint, 0.10),
        '--table-header-bg': 'rgba(255, 255, 255, 0.07)',
      },
    };
  }

  const bgSidebar = mixHex(effectiveBg, accentHex, 0.055);
  const bgPagelist = mixHex(effectiveBg, '#FFFFFF', 0.42);
  const bgElevated = mixHex(effectiveBg, '#FFFFFF', 0.85);

  return {
    isDark: false,
    effectiveBg,
    accentHex,
    accentContrast,
    cssVariables: {
      '--bg-canvas': effectiveBg,
      '--bg-surface': 'rgba(255, 255, 255, 0.72)',
      '--bg-elevated': bgElevated,
      '--bg-sidebar': bgSidebar,
      '--bg-pagelist': bgPagelist,
      '--bg-hover': hexToRgba(accentHex, 0.08),
      '--bg-active': hexToRgba(accentHex, 0.14),
      '--text-primary': '#1E2430',
      '--text-secondary': '#374151',
      '--text-muted': '#6B7280',
      '--border-subtle': 'rgba(15, 23, 42, 0.10)',
      '--border-strong': 'rgba(15, 23, 42, 0.18)',
      '--accent-color': accentHex,
      '--accent-contrast': accentContrast,
      '--accent-soft': hexToRgba(accentHex, 0.12),
      '--katex-ink': '#1E2430',
      '--code-bg': 'rgba(15, 23, 42, 0.055)',
      '--blockquote-bg': hexToRgba(accentHex, 0.055),
      '--table-header-bg': 'rgba(15, 23, 42, 0.045)',
    },
  };
}
