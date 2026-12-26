import React, { useEffect, useState } from 'react';
import { Check, Palette, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { BACKGROUND_PRESETS, SECTION_ACCENT_PRESETS } from '../constants/presets';
import type { Page, ThemeSettings } from '../types/models';
import { getContrastInk, isValidHexColor, normalizeHexColor } from '../theme/colorUtils';

export interface BackgroundPickerPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  theme: ThemeSettings;
  activePage: Page | null;
  onUpdateTheme: (patch: Partial<ThemeSettings>) => void;
  onUpdatePageBackground: (pageId: string, hexColor: string | undefined) => void;
}

export const BackgroundPickerPopover: React.FC<BackgroundPickerPopoverProps> = ({
  isOpen,
  onClose,
  theme,
  activePage,
  onUpdateTheme,
  onUpdatePageBackground,
}) => {
  const [scope, setScope] = useState<'page' | 'app'>(activePage ? 'page' : 'app');
  const [hexInput, setHexInput] = useState<string>(theme.appBackgroundColor);

  const currentScopedColor =
    scope === 'page' && activePage?.backgroundColor
      ? normalizeHexColor(activePage.backgroundColor, theme.appBackgroundColor)
      : normalizeHexColor(theme.appBackgroundColor);

  useEffect(() => {
    if (!activePage && scope === 'page') {
      setScope('app');
    }
  }, [activePage, scope]);

  useEffect(() => {
    setHexInput(currentScopedColor);
  }, [currentScopedColor, isOpen, scope]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const applyColor = (rawHex: string) => {
    const clean = normalizeHexColor(rawHex, currentScopedColor);
    setHexInput(clean);
    if (scope === 'page' && activePage) {
      onUpdatePageBackground(activePage.id, clean);
    } else {
      onUpdateTheme({ appBackgroundColor: clean });
    }
  };

  const handleHexInputChange = (value: string) => {
    setHexInput(value);
    if (isValidHexColor(value)) {
      const normalized = normalizeHexColor(value);
      if (scope === 'page' && activePage) {
        onUpdatePageBackground(activePage.id, normalized);
      } else {
        onUpdateTheme({ appBackgroundColor: normalized });
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Arka Plan ve Görünüm Özelleştirme"
      data-testid="background-picker-dialog"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'flex-end',
        padding: '60px 16px 16px',
        backgroundColor: 'rgba(15, 23, 42, 0.28)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        style={{
          width: 'min(380px, 94vw)',
          maxHeight: 'calc(100vh - 80px)',
          overflowY: 'auto',
          backgroundColor: 'var(--bg-elevated)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '15px' }}>
            <Palette size={18} style={{ color: 'var(--accent-color)' }} />
            <span>Arka Plan ve Görünüm</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            style={{
              border: 'none',
              background: 'transparent',
              padding: '4px',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Kapsam Seçimi: Bu Sayfa vs Tüm Uygulama */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: activePage ? '1fr 1fr' : '1fr',
            gap: '6px',
            padding: '4px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--code-bg)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          {activePage && (
            <button
              type="button"
              data-testid="bg-scope-page"
              onClick={() => setScope('page')}
              style={{
                border: 'none',
                borderRadius: 'var(--radius-sm)',
                padding: '7px 10px',
                fontSize: '13px',
                fontWeight: 600,
                backgroundColor: scope === 'page' ? 'var(--accent-color)' : 'transparent',
                color: scope === 'page' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
                transition: 'all var(--transition-fast)',
              }}
            >
              Bu Sayfa
            </button>
          )}
          <button
            type="button"
            data-testid="bg-scope-app"
            onClick={() => setScope('app')}
            style={{
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              padding: '7px 10px',
              fontSize: '13px',
              fontWeight: 600,
              backgroundColor: scope === 'app' ? 'var(--accent-color)' : 'transparent',
              color: scope === 'app' ? 'var(--accent-contrast)' : 'var(--text-secondary)',
              transition: 'all var(--transition-fast)',
            }}
          >
            Tüm Uygulama
          </button>
        </div>

        {/* Hazır Arka Plan Paleti */}
        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
            {scope === 'page' ? 'Sayfa Arka Plan Paleti' : 'Varsayılan Uygulama Arka Planı'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
            {BACKGROUND_PRESETS.map((preset) => {
              const isSelected = currentScopedColor === normalizeHexColor(preset.hex);
              const ink = getContrastInk(preset.hex);
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={`${preset.label} — ${preset.description}`}
                  data-testid={`bg-preset-${preset.id}`}
                  onClick={() => applyColor(preset.hex)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 4px',
                    borderRadius: 'var(--radius-md)',
                    border: isSelected
                      ? '2px solid var(--accent-color)'
                      : '1px solid var(--border-subtle)',
                    backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <span
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: preset.hex,
                      border: '1px solid var(--border-strong)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: ink,
                    }}
                  >
                    {isSelected && <Check size={15} strokeWidth={2.5} />}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      lineHeight: 1.2,
                      textAlign: 'center',
                      color: 'var(--text-secondary)',
                      fontWeight: isSelected ? 600 : 400,
                    }}
                  >
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Özel Renk Seçici */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            padding: '10px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <label
            htmlFor="custom-bg-color-picker"
            style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}
          >
            Özel Renk Seç (#RRGGBB)
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              id="custom-bg-color-picker"
              data-testid="custom-bg-color-input"
              type="color"
              value={currentScopedColor}
              onChange={(e) => applyColor(e.target.value)}
              style={{
                width: '40px',
                height: '34px',
                padding: '2px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'transparent',
                cursor: 'pointer',
              }}
            />
            <input
              type="text"
              aria-label="Özel arka plan hex kodu"
              data-testid="custom-bg-hex-input"
              value={hexInput}
              onChange={(e) => handleHexInputChange(e.target.value)}
              placeholder="#FAF7F0"
              maxLength={7}
              style={{
                flex: 1,
                height: '34px',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-elevated)',
                fontFamily: 'var(--font-mono)',
                fontSize: '13px',
              }}
            />
            {scope === 'page' && activePage?.backgroundColor && (
              <button
                type="button"
                data-testid="reset-page-bg-button"
                title="Sayfa rengini uygulama varsayılanına sıfırla"
                onClick={() => onUpdatePageBackground(activePage.id, undefined)}
                style={{
                  height: '34px',
                  padding: '0 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'transparent',
                  fontSize: '12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <RotateCcw size={13} />
                <span>Sıfırla</span>
              </button>
            )}
          </div>
        </div>

        {/* Sol Şerit Vurgu Rengi */}
        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
            Vurgu Rengi (OneNote Şeridi)
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {SECTION_ACCENT_PRESETS.map((accent) => {
              const isSelected =
                normalizeHexColor(theme.sidebarAccentColor) === normalizeHexColor(accent.hex);
              return (
                <button
                  key={accent.id}
                  type="button"
                  title={accent.label}
                  aria-label={accent.label}
                  onClick={() => onUpdateTheme({ sidebarAccentColor: accent.hex })}
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: 'var(--radius-pill)',
                    backgroundColor: accent.hex,
                    border: isSelected ? '2px solid var(--text-primary)' : '1px solid var(--border-subtle)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: getContrastInk(accent.hex),
                  }}
                >
                  {isSelected && <Check size={14} strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Yazı Boyutu ve Satır Genişliği */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            paddingTop: '8px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>
            <SlidersHorizontal size={14} />
            <span>Okuma ve Yazı Tipi</span>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Yazı Boyutu</span>
              <span style={{ fontWeight: 600 }}>{theme.fontSizePx} px</span>
            </div>
            <input
              type="range"
              min={14}
              max={20}
              step={1}
              value={theme.fontSizePx}
              onChange={(e) => onUpdateTheme({ fontSizePx: Number(e.target.value) })}
              style={{ accentColor: 'var(--accent-color)' }}
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button
              type="button"
              onClick={() => onUpdateTheme({ lineWidthMode: 'comfortable' })}
              style={{
                padding: '7px 8px',
                borderRadius: 'var(--radius-sm)',
                border:
                  theme.lineWidthMode === 'comfortable'
                    ? '1px solid var(--accent-color)'
                    : '1px solid var(--border-subtle)',
                backgroundColor:
                  theme.lineWidthMode === 'comfortable' ? 'var(--accent-soft)' : 'transparent',
                fontSize: '12px',
                fontWeight: theme.lineWidthMode === 'comfortable' ? 600 : 400,
              }}
            >
              Rahat Genişlik
            </button>
            <button
              type="button"
              onClick={() => onUpdateTheme({ lineWidthMode: 'wide' })}
              style={{
                padding: '7px 8px',
                borderRadius: 'var(--radius-sm)',
                border:
                  theme.lineWidthMode === 'wide'
                    ? '1px solid var(--accent-color)'
                    : '1px solid var(--border-subtle)',
                backgroundColor:
                  theme.lineWidthMode === 'wide' ? 'var(--accent-soft)' : 'transparent',
                fontSize: '12px',
                fontWeight: theme.lineWidthMode === 'wide' ? 600 : 400,
              }}
            >
              Geniş Tuval
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
