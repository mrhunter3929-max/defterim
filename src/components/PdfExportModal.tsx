import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, FileText, FolderOpen, X } from 'lucide-react';
import type { Page } from '../types/models';

export interface PdfExportOptions {
  scope: 'page' | 'section';
  paperStyle: 'onenote-white' | 'current-theme';
  includeHeader: boolean;
}

export interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  activePage: Page | null;
  sectionPages: Page[];
  notebookTitle?: string;
  sectionTitle?: string;
  effectiveBgHex: string;
  onConfirmExport: (options: PdfExportOptions) => void;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  activePage,
  sectionPages,
  notebookTitle,
  sectionTitle,
  effectiveBgHex,
  onConfirmExport,
}) => {
  const [scope, setScope] = useState<'page' | 'section'>('page');
  const [paperStyle, setPaperStyle] = useState<'onenote-white' | 'current-theme'>('onenote-white');
  const [includeHeader, setIncludeHeader] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setScope('page');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const targetPages = useMemo(() => {
    if (scope === 'section') return sectionPages;
    return activePage ? [activePage] : [];
  }, [scope, sectionPages, activePage]);

  const stats = useMemo(() => {
    const words = targetPages.reduce((sum, p) => sum + countWords(p.content), 0);
    const estPages = Math.max(1, Math.ceil(words / 360));
    return { words, estPages };
  }, [targetPages]);

  if (!isOpen || !activePage) return null;

  return (
    <div
      className="defterim-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="PDF Olarak Dışa Aktar"
      data-testid="pdf-export-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="defterim-pdf-modal-card">
        <div className="defterim-pdf-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FileDown size={19} style={{ color: 'var(--accent-color)' }} />
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
              PDF Olarak Kaydet
            </h2>
          </div>
          <button
            type="button"
            className="defterim-modal-close-btn"
            aria-label="PDF penceresini kapat"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="defterim-pdf-modal-body">
          {/* Kapsam */}
          <div className="defterim-pdf-field">
            <label className="defterim-pdf-label">Dışa aktarılacak kapsam</label>
            <div className="defterim-pdf-option-grid">
              <button
                type="button"
                className={`defterim-pdf-option-card ${scope === 'page' ? 'is-active' : ''}`}
                onClick={() => setScope('page')}
              >
                <FileText size={16} />
                <div>
                  <div className="defterim-pdf-opt-title">Aktif Sayfa</div>
                  <div className="defterim-pdf-opt-sub">
                    {activePage.title || 'Adsız Sayfa'}
                  </div>
                </div>
              </button>
              <button
                type="button"
                className={`defterim-pdf-option-card ${scope === 'section' ? 'is-active' : ''}`}
                disabled={sectionPages.length <= 1}
                onClick={() => setScope('section')}
              >
                <FolderOpen size={16} />
                <div>
                  <div className="defterim-pdf-opt-title">
                    Tüm Bölüm ({sectionPages.length} sayfa)
                  </div>
                  <div className="defterim-pdf-opt-sub">
                    {sectionTitle || 'Mevcut Bölüm'}
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Kağıt Stili */}
          <div className="defterim-pdf-field">
            <label className="defterim-pdf-label">Kağıt stili</label>
            <div className="defterim-pdf-option-grid">
              <button
                type="button"
                className={`defterim-pdf-option-card ${paperStyle === 'onenote-white' ? 'is-active' : ''}`}
                onClick={() => setPaperStyle('onenote-white')}
              >
                <span
                  className="defterim-pdf-swatch"
                  style={{ backgroundColor: '#FFFFFF', border: '1px solid #CBD5E1' }}
                />
                <div>
                  <div className="defterim-pdf-opt-title">Temiz Beyaz (OneNote)</div>
                  <div className="defterim-pdf-opt-sub">Baskı ve paylaşım için en iyisi</div>
                </div>
              </button>
              <button
                type="button"
                className={`defterim-pdf-option-card ${paperStyle === 'current-theme' ? 'is-active' : ''}`}
                onClick={() => setPaperStyle('current-theme')}
              >
                <span
                  className="defterim-pdf-swatch"
                  style={{ backgroundColor: effectiveBgHex, border: '1px solid var(--border-strong)' }}
                />
                <div>
                  <div className="defterim-pdf-opt-title">Mevcut Tema Rengi</div>
                  <div className="defterim-pdf-opt-sub">{effectiveBgHex}</div>
                </div>
              </button>
            </div>
          </div>

          {/* Üst Bilgi Seçeneği */}
          <label className="defterim-pdf-checkbox">
            <input
              type="checkbox"
              checked={includeHeader}
              onChange={(e) => setIncludeHeader(e.target.checked)}
            />
            <span>
              OneNote tarzı üst bilgiyi (
              {notebookTitle ? `${notebookTitle} › ` : ''}
              {sectionTitle || 'Bölüm'}, başlık ve tarih) dahil et
            </span>
          </label>

          {/* Özet */}
          <div className="defterim-pdf-summary">
            <span>
              <strong>{targetPages.length}</strong> sayfa ·{' '}
              <strong>{stats.words.toLocaleString('tr-TR')}</strong> kelime · tahmini{' '}
              <strong>~{stats.estPages}</strong> A4 sayfa
            </span>
            <span className="defterim-pdf-hint">
              Açılan ekranda hedef olarak &ldquo;PDF olarak kaydet&rdquo; seçeneğini seçebilirsiniz.
            </span>
          </div>
        </div>

        <div className="defterim-pdf-modal-footer">
          <button type="button" className="defterim-pdf-cancel-btn" onClick={onClose}>
            Vazgeç
          </button>
          <button
            type="button"
            data-testid="confirm-pdf-export-btn"
            className="defterim-pdf-confirm-btn"
            onClick={() => onConfirmExport({ scope, paperStyle, includeHeader })}
          >
            <FileDown size={15} />
            <span>PDF Olarak Kaydet / Yazdır</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default PdfExportModal;
