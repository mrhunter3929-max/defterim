import React, { useEffect, useRef, useState } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  Bold,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Cloud,
  CloudOff,
  Code2,
  Download,
  Eye,
  FileCode2,
  FileDown,
  Italic,
  List,
  ListOrdered,
  Loader2,
  Palette,
  Quote,
  Redo2,
  RotateCcw,
  Sigma,
  Sparkles,
  SplitSquareHorizontal,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { TURKISH_LATEX_SNIPPETS } from '../constants/presets';
import type { CanvasViewMode, Page, SaveState } from '../types/models';
import {
  formatDocumentOrSelection,
  insertBlockMath,
  insertCodeBlock,
  insertInlineMath,
  insertLatexSnippet,
  insertTable,
  redoCmd,
  toggleBlockquote,
  toggleBold,
  toggleBulletList,
  toggleChecklist,
  toggleHeading,
  toggleItalic,
  toggleOrderedList,
  toggleStrike,
  toggleUnderline,
  undoCmd,
} from '../editor/editorCommands';

export interface EditorToolbarProps {
  editorView: EditorView | null;
  page: Page | null;
  backgroundColor: string;
  saveState: SaveState;
  viewMode: CanvasViewMode;
  onViewModeChange: (mode: CanvasViewMode) => void;
  onImportMd: (file: File) => void;
  onExportMd: (page: Page) => void;
  onExportPdf?: (page: Page) => void;
  onOpenBackgroundPicker: () => void;
  onResetPageBackground?: () => void;
  autoFixPaste?: boolean;
  onToggleAutoFixPaste?: () => void;
}

const SAVE_STATE_META: Record<
  SaveState,
  { label: string; tone: 'neutral' | 'working' | 'success' | 'warning' | 'danger' }
> = {
  idle: { label: 'Hazır', tone: 'neutral' },
  saving: { label: 'Kaydediliyor...', tone: 'working' },
  saved_local: { label: 'Cihazda kaydedildi', tone: 'success' },
  offline_saved: { label: 'Çevrimdışı — cihazda güvende', tone: 'warning' },
  syncing: { label: 'Eşitleniyor...', tone: 'working' },
  synced: { label: 'Bulutla eşitlendi', tone: 'success' },
  error: { label: 'Kayıt hatası', tone: 'danger' },
};

function renderSaveIcon(saveState: SaveState) {
  switch (saveState) {
    case 'saving':
    case 'syncing':
      return <Loader2 size={14} className="defterim-spin" aria-hidden="true" />;
    case 'offline_saved':
      return <CloudOff size={14} aria-hidden="true" />;
    case 'synced':
      return <Cloud size={14} aria-hidden="true" />;
    case 'error':
      return <AlertCircle size={14} aria-hidden="true" />;
    case 'saved_local':
    case 'idle':
    default:
      return <CheckCircle2 size={14} aria-hidden="true" />;
  }
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  editorView,
  page,
  backgroundColor,
  saveState,
  viewMode,
  onViewModeChange,
  onImportMd,
  onExportMd,
  onExportPdf,
  onOpenBackgroundPicker,
  onResetPageBackground,
  autoFixPaste = true,
  onToggleAutoFixPaste,
}) => {
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const snippetMenuRef = useRef<HTMLDivElement | null>(null);

  const canEdit = Boolean(page && editorView && viewMode !== 'read');
  const saveMeta = SAVE_STATE_META[saveState];

  useEffect(() => {
    if (!snippetsOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        snippetMenuRef.current &&
        !snippetMenuRef.current.contains(event.target as Node)
      ) {
        setSnippetsOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSnippetsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [snippetsOpen]);

  const runCmd = (fn: (view: EditorView) => boolean) => {
    if (!editorView || !canEdit) return;
    fn(editorView);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onImportMd(file);
    }
    event.target.value = '';
  };

  return (
    <header
      className="defterim-ribbon"
      aria-label="Editör araç çubuğu"
      data-view-mode={viewMode}
    >
      <div className="defterim-ribbon-scroll">
        {/* Geri Al / Yinele */}
        <div className="defterim-ribbon-group" role="group" aria-label="Geçmiş">
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Geri Al (Ctrl+Z)"
            aria-label="Geri Al"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(undoCmd)}
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Yinele (Ctrl+Y)"
            aria-label="Yinele"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(redoCmd)}
          >
            <Redo2 size={16} />
          </button>
        </div>

        <span className="defterim-ribbon-sep" aria-hidden="true" />

        {/* Başlıklar */}
        <div className="defterim-ribbon-group" role="group" aria-label="Başlıklar">
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-text"
            disabled={!canEdit}
            title="Başlık 1"
            aria-label="Başlık 1"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd((v) => toggleHeading(v, 1))}
          >
            B1
          </button>
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-text"
            disabled={!canEdit}
            title="Başlık 2"
            aria-label="Başlık 2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd((v) => toggleHeading(v, 2))}
          >
            B2
          </button>
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-text"
            disabled={!canEdit}
            title="Başlık 3"
            aria-label="Başlık 3"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd((v) => toggleHeading(v, 3))}
          >
            B3
          </button>
        </div>

        <span className="defterim-ribbon-sep" aria-hidden="true" />

        {/* Satır İçi Biçimlendirme */}
        <div className="defterim-ribbon-group" role="group" aria-label="Yazı biçimi">
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Kalın (**metin**)"
            aria-label="Kalın"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleBold)}
          >
            <Bold size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="İtalik (*metin*)"
            aria-label="İtalik"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleItalic)}
          >
            <Italic size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Altı Çizili (<u>metin</u>)"
            aria-label="Altı Çizili"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleUnderline)}
          >
            <Underline size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Üstü Çizili (~~metin~~)"
            aria-label="Üstü Çizili"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleStrike)}
          >
            <Strikethrough size={16} />
          </button>
        </div>

        <span className="defterim-ribbon-sep" aria-hidden="true" />

        {/* Listeler ve Bloklar */}
        <div className="defterim-ribbon-group" role="group" aria-label="Listeler ve bloklar">
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Madde Listesi"
            aria-label="Madde Listesi"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleBulletList)}
          >
            <List size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Numaralı Liste"
            aria-label="Numaralı Liste"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleOrderedList)}
          >
            <ListOrdered size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Onay Listesi"
            aria-label="Onay Listesi"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleChecklist)}
          >
            <CheckSquare size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Alıntı Bloğu"
            aria-label="Alıntı Bloğu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(toggleBlockquote)}
          >
            <Quote size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Kod Bloğu"
            aria-label="Kod Bloğu"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(insertCodeBlock)}
          >
            <Code2 size={16} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!canEdit}
            title="Tablo Ekle"
            aria-label="Tablo Ekle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(insertTable)}
          >
            <Table2 size={16} />
          </button>
        </div>

        <span className="defterim-ribbon-sep" aria-hidden="true" />

        {/* LaTeX Matematik */}
        <div className="defterim-ribbon-group" role="group" aria-label="LaTeX Matematik">
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-latex"
            disabled={!canEdit}
            title="Satır İçi Formül ($...$)"
            aria-label="Satır İçi Formül"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(insertInlineMath)}
          >
            <Sigma size={15} />
            <span>$x$</span>
          </button>
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-latex"
            disabled={!canEdit}
            title="Blok Formül ($$...$$)"
            aria-label="Blok Formül"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(insertBlockMath)}
          >
            <span>$$</span>
          </button>

          <button
            type="button"
            className="defterim-tool-btn defterim-tool-pill"
            disabled={!canEdit}
            title="Metni Düzenle (boşlukları ve formülleri toparla)"
            aria-label="Metni Düzenle"
            data-testid="clean-format-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCmd(formatDocumentOrSelection)}
          >
            <Sparkles size={14} />
            <span className="defterim-hide-sm">Metni Düzenle</span>
          </button>

          {onToggleAutoFixPaste && (
            <button
              type="button"
              className="defterim-tool-btn defterim-tool-pill"
              aria-pressed={autoFixPaste}
              title="Yapıştırırken ders notu bozulmalarını (bölünmüş cümle, boşluk, başlık, tablo, madde, [Denklem], 1.1.) otomatik düzelt (Ham yapıştırma için Ctrl+Shift+V)"
              aria-label={`Otomatik Yapıştırma Düzeltici: ${autoFixPaste ? 'Açık' : 'Kapalı'}`}
              data-testid="toggle-auto-fix-paste"
              style={
                autoFixPaste
                  ? {
                      borderColor: 'var(--accent-color)',
                      backgroundColor: 'color-mix(in srgb, var(--accent-color) 12%, var(--bg-elevated))',
                      color: 'var(--accent-color)',
                      fontWeight: 600,
                    }
                  : {
                      opacity: 0.72,
                    }
              }
              onMouseDown={(e) => e.preventDefault()}
              onClick={onToggleAutoFixPaste}
            >
              <span className="defterim-hide-sm">
                Oto Düzelt: {autoFixPaste ? 'Açık' : 'Kapalı'}
              </span>
              <span style={{ display: 'none' }}>{autoFixPaste ? 'Açık' : 'Kapalı'}</span>
            </button>
          )}

          <div className="defterim-snippet-dropdown" ref={snippetMenuRef}>
            <button
              type="button"
              className="defterim-tool-btn defterim-tool-pill"
              disabled={!canEdit}
              aria-expanded={snippetsOpen}
              aria-haspopup="menu"
              title="Türkçe LaTeX Şablonları"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setSnippetsOpen((prev) => !prev)}
            >
              <span>LaTeX Şablon</span>
              <ChevronDown size={14} />
            </button>
            {snippetsOpen && (
              <div className="defterim-snippet-menu" role="menu" aria-label="Türkçe LaTeX Şablonları">
                <div className="defterim-snippet-header">Türkçe LaTeX Şablonları</div>
                {TURKISH_LATEX_SNIPPETS.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    role="menuitem"
                    className="defterim-snippet-item"
                    onClick={() => {
                      runCmd((v) => insertLatexSnippet(v, tpl.snippet));
                      setSnippetsOpen(false);
                    }}
                  >
                    <div className="defterim-snippet-title">{tpl.label}</div>
                    <div className="defterim-snippet-desc">{tpl.description}</div>
                    <code className="defterim-snippet-code">{tpl.snippet}</code>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sağ Taraf: Arka Plan, İçe/Dışa Aktar, PDF, Görünüm ve Kayıt Durumu */}
      <div className="defterim-ribbon-right">
        <div className="defterim-ribbon-group defterim-mobile-hide-dup">
          <button
            type="button"
            className="defterim-tool-btn defterim-tool-pill"
            onClick={onOpenBackgroundPicker}
            title="Arka Plan Rengini Değiştir"
            aria-label="Arka Plan Rengi"
            data-testid="open-bg-picker-btn"
          >
            <span
              className="defterim-color-swatch-dot"
              style={{ backgroundColor }}
              aria-hidden="true"
            />
            <Palette size={15} />
            <span className="defterim-hide-sm">Arka Plan</span>
          </button>

          {page?.backgroundColor && onResetPageBackground && (
            <button
              type="button"
              className="defterim-tool-btn"
              onClick={onResetPageBackground}
              title="Sayfaya özel arka plan rengini sıfırla"
              aria-label="Sayfa arka planını sıfırla"
            >
              <RotateCcw size={14} />
            </button>
          )}
        </div>

        <div className="defterim-ribbon-group">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            style={{ display: 'none' }}
            onChange={handleFileChange}
            aria-hidden="true"
            data-testid="import-md-input"
          />
          <button
            type="button"
            className="defterim-tool-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Markdown (.md) İçe Aktar"
            aria-label="Markdown İçe Aktar"
            data-testid="import-md-btn"
          >
            <Upload size={15} />
          </button>
          <button
            type="button"
            className="defterim-tool-btn"
            disabled={!page}
            onClick={() => page && onExportMd(page)}
            title="Markdown (.md) Dışa Aktar"
            aria-label="Markdown Dışa Aktar"
            data-testid="export-md-btn"
          >
            <Download size={15} />
          </button>
          {onExportPdf && (
            <button
              type="button"
              className="defterim-tool-btn defterim-tool-pill"
              disabled={!page}
              onClick={() => page && onExportPdf(page)}
              title="PDF Olarak Kaydet / Yazdır"
              aria-label="PDF Olarak Kaydet"
              data-testid="export-pdf-btn"
            >
              <FileDown size={15} />
              <span>PDF</span>
            </button>
          )}
        </div>

        <div className="defterim-view-switcher" role="tablist" aria-label="Editör görünüm modu">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'live'}
            className={`defterim-view-tab ${viewMode === 'live' ? 'is-active' : ''}`}
            onClick={() => onViewModeChange('live')}
            title="Canlı Zengin Editör"
          >
            <FileCode2 size={14} />
            <span>Canlı</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'split'}
            className={`defterim-view-tab defterim-split-tab ${viewMode === 'split' ? 'is-active' : ''}`}
            onClick={() => onViewModeChange('split')}
            title="Bölünmüş Görünüm (Editör + Önizleme)"
          >
            <SplitSquareHorizontal size={14} />
            <span>Bölünmüş</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'read'}
            className={`defterim-view-tab ${viewMode === 'read' ? 'is-active' : ''}`}
            onClick={() => onViewModeChange('read')}
            title="Okuma Modu"
          >
            <Eye size={14} />
            <span>Okuma</span>
          </button>
        </div>

        <div
          className={`defterim-save-badge defterim-mobile-hide-dup tone-${saveMeta.tone}`}
          role="status"
          aria-live="polite"
          data-testid="save-state-badge"
          data-save-state={saveState}
        >
          {renderSaveIcon(saveState)}
          <span>{saveMeta.label}</span>
        </div>
      </div>
    </header>
  );
};
