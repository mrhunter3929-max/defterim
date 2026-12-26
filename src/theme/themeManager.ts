import {
  BOOT_THEME_STORAGE_KEY,
  DEFAULT_THEME_SETTINGS,
} from '../constants/presets';
import type { BootThemeSnapshot, Page, ThemeSettings } from '../types/models';
import { computeThemeTokens, isValidHexColor, normalizeHexColor } from './colorUtils';

export function resolveEffectiveBackgroundColor(
  theme: ThemeSettings,
  activePage?: Page | null
): string {
  if (activePage?.backgroundColor && isValidHexColor(activePage.backgroundColor)) {
    return normalizeHexColor(activePage.backgroundColor, theme.appBackgroundColor);
  }
  return normalizeHexColor(theme.appBackgroundColor, DEFAULT_THEME_SETTINGS.appBackgroundColor);
}

export function persistBootThemeSnapshot(
  theme: ThemeSettings,
  lastActivePageBackgroundColor?: string
): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  const snapshot: BootThemeSnapshot = {
    appBackgroundColor: normalizeHexColor(
      theme.appBackgroundColor,
      DEFAULT_THEME_SETTINGS.appBackgroundColor
    ),
    sidebarAccentColor: normalizeHexColor(
      theme.sidebarAccentColor,
      DEFAULT_THEME_SETTINGS.sidebarAccentColor
    ),
    ...(lastActivePageBackgroundColor && isValidHexColor(lastActivePageBackgroundColor)
      ? { lastActivePageBackgroundColor: normalizeHexColor(lastActivePageBackgroundColor) }
      : {}),
  };

  try {
    window.localStorage.setItem(BOOT_THEME_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Depolama kotası aşımında arayüz temasını engelleme
  }
}

export function applyThemeToDocument(
  theme: ThemeSettings,
  activePageBackgroundColor?: string
): { effectiveBg: string; isDark: boolean } {
  const effectiveBg =
    activePageBackgroundColor && isValidHexColor(activePageBackgroundColor)
      ? normalizeHexColor(activePageBackgroundColor)
      : normalizeHexColor(theme.appBackgroundColor, DEFAULT_THEME_SETTINGS.appBackgroundColor);

  const tokens = computeThemeTokens(effectiveBg, theme.sidebarAccentColor);
  const clampedFontSize = Math.max(14, Math.min(20, Math.round(theme.fontSizePx || 16)));
  const maxWidth = theme.lineWidthMode === 'wide' ? '1160px' : '820px';

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', tokens.isDark ? 'dark' : 'light');
    root.style.backgroundColor = tokens.effectiveBg;

    for (const [varName, varValue] of Object.entries(tokens.cssVariables)) {
      root.style.setProperty(varName, varValue);
    }

    root.style.setProperty('--editor-font-size', `${clampedFontSize}px`);
    root.style.setProperty('--editor-max-width', maxWidth);

    if (document.body) {
      document.body.style.backgroundColor = tokens.effectiveBg;
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', tokens.effectiveBg);
    }
  }

  persistBootThemeSnapshot(theme, activePageBackgroundColor);

  if (typeof window !== 'undefined' && window.AndroidBridge?.setSystemBarColor) {
    try {
      window.AndroidBridge.setSystemBarColor(tokens.effectiveBg, tokens.isDark);
    } catch {
      // Android köprü hatasını yut
    }
  }

  return { effectiveBg: tokens.effectiveBg, isDark: tokens.isDark };
}
