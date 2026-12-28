import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  FileDown,
  Loader2,
  Menu,
  Palette,
  RefreshCw,
  Search,
  Settings2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { SaveState, SyncConflict, SyncProviderType } from '../types/models';

export interface StatusAndSyncBarProps {
  saveState: SaveState;
  saveDetail?: string;
  isOnline: boolean;
  pendingSyncCount: number;
  lastSyncedAt?: number;
  syncProvider: SyncProviderType;
  conflicts: SyncConflict[];
  activeNotebookTitle?: string;
  activeSectionTitle?: string;
  activePageTitle?: string;
  effectiveBgHex: string;
  isMobileDrawerOpen: boolean;
  onToggleMobileDrawer: () => void;
  onSyncNow: () => void;
  onOpenSyncSettings: () => void;
  onOpenBackgroundPicker: () => void;
  onOpenSearch: () => void;
  onOpenPdfExport: () => void;
  canExportPdf: boolean;
  onDismissConflict: (conflictCopyId: string) => void;
  onSelectPage: (pageId: string) => void;
}

function getSaveStatusPresentation(
  saveState: SaveState,
  isOnline: boolean,
  saveDetail?: string,
): {
  label: string;
  color: string;
  bgColor: string;
  icon: React.ReactNode;
} {
  switch (saveState) {
    case 'saving':
      return {
        label: 'Kaydediliyor...',
        color: 'var(--status-info)',
        bgColor: 'rgba(29, 78, 216, 0.10)',
        icon: <Loader2 size={14} className="defterim-spin" />,
      };
    case 'offline_saved':
      return {
        label: 'Çevrimdışı — cihazda güvende',
        color: 'var(--status-warning)',
        bgColor: 'rgba(180, 83, 9, 0.12)',
        icon: <CloudOff size={14} />,
      };
    case 'syncing':
      return {
        label: saveDetail?.trim() || 'Bulutla eşitleniyor...',
        color: 'var(--status-info)',
        bgColor: 'rgba(29, 78, 216, 0.10)',
        icon: <RefreshCw size={14} className="defterim-spin" />,
      };
    case 'synced':
      return {
        label: 'Bulutla eşitlendi',
        color: 'var(--status-success)',
        bgColor: 'rgba(21, 128, 61, 0.12)',
        icon: <Cloud size={14} />,
      };
    case 'error':
      return {
        label: 'Kayıt / eşitleme uyarısı',
        color: 'var(--status-danger)',
        bgColor: 'rgba(185, 28, 28, 0.12)',
        icon: <AlertTriangle size={14} />,
      };
    case 'saved_local':
    case 'idle':
    default:
      if (!isOnline) {
        return {
          label: 'Çevrimdışı — cihazda güvende',
          color: 'var(--status-warning)',
          bgColor: 'rgba(180, 83, 9, 0.12)',
          icon: <CloudOff size={14} />,
        };
      }
      return {
        label: 'Cihazda kaydedildi',
        color: 'var(--status-success)',
        bgColor: 'rgba(21, 128, 61, 0.12)',
        icon: <CheckCircle2 size={14} />,
      };
  }
}

export const StatusAndSyncBar: React.FC<StatusAndSyncBarProps> = ({
  saveState,
  saveDetail,
  isOnline,
  pendingSyncCount,
  lastSyncedAt,
  syncProvider,
  conflicts,
  activeNotebookTitle,
  activeSectionTitle,
  activePageTitle,
  effectiveBgHex,
  isMobileDrawerOpen,
  onToggleMobileDrawer,
  onSyncNow,
  onOpenSyncSettings,
  onOpenBackgroundPicker,
  onOpenSearch,
  onOpenPdfExport,
  canExportPdf,
  onDismissConflict,
  onSelectPage,
}) => {
  const badge = getSaveStatusPresentation(saveState, isOnline, saveDetail);

  const lastSyncedLabel = lastSyncedAt
    ? new Intl.DateTimeFormat('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(lastSyncedAt))
    : null;

  return (
    <header
      style={{
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        borderBottom: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
      }}
    >
      <div
        className="defterim-topbar-row"
        style={{
          height: 'var(--topbar-height)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: '0 12px',
          minWidth: 0,
        }}
      >
        {/* Sol: Çekmece düğmesi + OneNote ekmek kırıntısı */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
          <button
            type="button"
            data-testid="mobile-drawer-toggle"
            aria-label={isMobileDrawerOpen ? 'Gezinti panelini kapat' : 'Not defterleri ve sayfaları aç'}
            aria-expanded={isMobileDrawerOpen}
            onClick={onToggleMobileDrawer}
            className="defterim-mobile-only-btn"
            style={{
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: 'var(--radius-sm)',
              width: '34px',
              height: '34px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Menu size={18} />
          </button>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              minWidth: 0,
              overflow: 'hidden',
              fontSize: '13px',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '24px',
                height: '24px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-color)',
                color: 'var(--accent-contrast)',
                fontWeight: 800,
                fontSize: '13px',
                flexShrink: 0,
              }}
            >
              Σ
            </span>
            <span className="defterim-brand-text" style={{ fontWeight: 700, flexShrink: 0 }}>Defterim</span>
            {activeNotebookTitle && (
              <span
                className="defterim-hide-mobile"
                style={{
                  color: 'var(--text-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                / {activeNotebookTitle}
                {activeSectionTitle ? ` / ${activeSectionTitle}` : ''}
                {activePageTitle ? ` / ${activePageTitle}` : ''}
              </span>
            )}
          </div>
        </div>

        {/* Sağ: Kayıt durumu rozeti, Çevrimiçi/Çevrimdışı hapı ve hızlı eylemler */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            data-testid="save-status-badge"
            role="status"
            aria-live="polite"
            title={saveDetail || badge.label}
            onClick={saveState === 'error' ? onOpenSyncSettings : undefined}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: 'var(--radius-pill)',
              border: 'none',
              cursor: saveState === 'error' ? 'pointer' : 'default',
              backgroundColor: badge.bgColor,
              color: badge.color,
              fontSize: '12px',
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            {badge.icon}
            <span className="defterim-save-label-text">{badge.label}</span>
          </button>

          <div
            data-testid="online-status-pill"
            title={
              isOnline
                ? lastSyncedLabel
                  ? `Çevrimiçi — Son eşitleme: ${lastSyncedLabel}`
                  : 'Çevrimiçi'
                : 'Çevrimdışı — tüm değişiklikler cihazda güvende'
            }
            className="defterim-hide-xs"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 9px',
              borderRadius: 'var(--radius-pill)',
              border: '1px solid var(--border-subtle)',
              fontSize: '12px',
              fontWeight: 500,
              color: isOnline ? 'var(--status-success)' : 'var(--status-warning)',
              backgroundColor: 'var(--bg-surface)',
              whiteSpace: 'nowrap',
            }}
          >
            {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}</span>
            {pendingSyncCount > 0 && (
              <span
                data-testid="pending-sync-badge"
                style={{
                  marginLeft: '2px',
                  padding: '0 5px',
                  borderRadius: 'var(--radius-pill)',
                  backgroundColor: 'var(--accent-color)',
                  color: 'var(--accent-contrast)',
                  fontSize: '11px',
                  fontWeight: 700,
                }}
              >
                {pendingSyncCount}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="open-search-button"
            title="Notlarda Ara (Ctrl+K)"
            aria-label="Notlarda Ara"
            onClick={onOpenSearch}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '32px',
              padding: '0 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Search size={14} />
            <span className="defterim-hide-xs">Ara</span>
          </button>

          <button
            type="button"
            data-testid="topbar-pdf-button"
            title="PDF Olarak Kaydet / Yazdır"
            aria-label="PDF Olarak Kaydet"
            disabled={!canExportPdf}
            onClick={onOpenPdfExport}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '32px',
              padding: '0 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(220, 38, 38, 0.48)',
              backgroundColor: 'rgba(220, 38, 38, 0.14)',
              color: '#EF4444',
              fontSize: '12px',
              fontWeight: 700,
              opacity: canExportPdf ? 1 : 0.45,
            }}
          >
            <FileDown size={14} />
            <span>PDF</span>
          </button>

          <button
            type="button"
            data-testid="open-bg-picker-button"
            title="Arka Plan ve Görünüm"
            aria-label="Arka Plan ve Görünüm"
            onClick={onOpenBackgroundPicker}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              height: '32px',
              padding: '0 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            <span
              style={{
                width: '14px',
                height: '14px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: effectiveBgHex,
                border: '1px solid var(--border-strong)',
                flexShrink: 0,
              }}
            />
            <Palette size={14} />
            <span className="defterim-hide-mobile">Arka Plan</span>
          </button>

          {syncProvider !== 'none' && (
            <button
              type="button"
              data-testid="sync-now-button"
              onClick={onSyncNow}
              disabled={saveState === 'syncing' || !isOnline}
              title={isOnline ? 'Bulutla şimdi eşitle' : 'Çevrimdışıyken eşitlenemez'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                height: '32px',
                padding: '0 10px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: 'var(--accent-color)',
                color: 'var(--accent-contrast)',
                fontSize: '12px',
                fontWeight: 600,
                opacity: saveState === 'syncing' || !isOnline ? 0.65 : 1,
              }}
            >
              <RefreshCw size={13} className={saveState === 'syncing' ? 'defterim-spin' : undefined} />
              <span className="defterim-hide-mobile">Şimdi Eşitle</span>
            </button>
          )}

          <button
            type="button"
            data-testid="open-sync-settings-button"
            title="Bulut Eşitleme ve Yedekleme Ayarları"
            aria-label="Bulut Eşitleme ve Yedekleme Ayarları"
            onClick={onOpenSyncSettings}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              height: '32px',
              padding: '0 9px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-surface)',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            <Settings2 size={14} />
            <span className="defterim-hide-mobile">Bulut</span>
          </button>
        </div>
      </div>

      {/* Çakışma Bildirim Şeridi */}
      {conflicts.length > 0 && (
        <div
          data-testid="sync-conflict-banner"
          role="alert"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '8px 14px',
            backgroundColor: 'rgba(180, 83, 9, 0.14)',
            borderTop: '1px solid rgba(180, 83, 9, 0.35)',
            fontSize: '12.5px',
          }}
        >
          {conflicts.map((conflict) => (
            <div
              key={conflict.conflictCopyId}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <AlertTriangle size={15} style={{ color: 'var(--status-warning)', flexShrink: 0 }} />
                <span>
                  <strong>{conflict.originalTitle}</strong> için eşitleme çakışması saptandı. Veri kaybını önlemek için
                  kopya oluşturuldu:
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPage(conflict.conflictCopyId)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--accent-color)',
                    fontWeight: 700,
                    textDecoration: 'underline',
                    padding: 0,
                  }}
                >
                  {conflict.conflictCopyTitle}
                </button>
              </div>
              <button
                type="button"
                aria-label="Çakışma uyarısını kapat"
                onClick={() => onDismissConflict(conflict.conflictCopyId)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  padding: '2px',
                  color: 'var(--text-muted)',
                  display: 'inline-flex',
                }}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      )}
    </header>
  );
};
