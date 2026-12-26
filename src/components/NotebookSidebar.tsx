import React, { useState } from 'react';
import {
  BookOpen,
  Cloud,
  Edit3,
  FolderPlus,
  MonitorDown,
  Palette,
  Plus,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { SECTION_ACCENT_PRESETS } from '../constants/presets';
import type { Notebook, Section } from '../types/models';

export interface NotebookSidebarProps {
  notebooks: Notebook[];
  sections: Section[];
  activeNotebookId: string | null;
  activeSectionId: string | null;
  canInstallPwa: boolean;
  isStandalonePwa: boolean;
  onSelectNotebook: (notebookId: string) => void;
  onCreateNotebook: (title: string, color: string) => void;
  onRenameNotebook: (notebookId: string, newTitle: string) => void;
  onDeleteNotebook: (notebookId: string) => void;
  onSelectSection: (sectionId: string) => void;
  onCreateSection: (notebookId: string, title: string, color: string) => void;
  onRenameSection: (sectionId: string, newTitle: string, newColor?: string) => void;
  onDeleteSection: (sectionId: string) => void;
  onOpenBackgroundPicker: () => void;
  onOpenSyncSettings: () => void;
  onInstallPwa: () => void;
}

export const NotebookSidebar: React.FC<NotebookSidebarProps> = ({
  notebooks,
  sections,
  activeNotebookId,
  activeSectionId,
  canInstallPwa,
  isStandalonePwa,
  onSelectNotebook,
  onCreateNotebook,
  onRenameNotebook,
  onDeleteNotebook,
  onSelectSection,
  onCreateSection,
  onRenameSection,
  onDeleteSection,
  onOpenBackgroundPicker,
  onOpenSyncSettings,
  onInstallPwa,
}) => {
  const [creatingNotebook, setCreatingNotebook] = useState(false);
  const [newNotebookTitle, setNewNotebookTitle] = useState('');
  const [editingNotebookId, setEditingNotebookId] = useState<string | null>(null);
  const [editingNotebookTitle, setEditingNotebookTitle] = useState('');

  const [creatingSection, setCreatingSection] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionColor, setNewSectionColor] = useState(SECTION_ACCENT_PRESETS[1].hex);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionTitle, setEditingSectionTitle] = useState('');
  const [editingSectionColor, setEditingSectionColor] = useState('');

  const [showInstallHelp, setShowInstallHelp] = useState(false);

  const activeSections = sections
    .filter((s) => s.notebookId === activeNotebookId)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

  const sortedNotebooks = [...notebooks].sort(
    (a, b) => a.order - b.order || a.createdAt - b.createdAt
  );

  const submitNewNotebook = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newNotebookTitle.trim();
    if (!trimmed) return;
    const color = SECTION_ACCENT_PRESETS[sortedNotebooks.length % SECTION_ACCENT_PRESETS.length].hex;
    onCreateNotebook(trimmed, color);
    setNewNotebookTitle('');
    setCreatingNotebook(false);
  };

  const submitRenameNotebook = (notebookId: string) => {
    const trimmed = editingNotebookTitle.trim();
    if (trimmed) {
      onRenameNotebook(notebookId, trimmed);
    }
    setEditingNotebookId(null);
  };

  const submitNewSection = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSectionTitle.trim();
    if (!trimmed || !activeNotebookId) return;
    onCreateSection(activeNotebookId, trimmed, newSectionColor);
    setNewSectionTitle('');
    setCreatingSection(false);
  };

  const submitRenameSection = (sectionId: string) => {
    const trimmed = editingSectionTitle.trim();
    if (trimmed) {
      onRenameSection(sectionId, trimmed, editingSectionColor || undefined);
    }
    setEditingSectionId(null);
  };

  const handleInstallClick = () => {
    if (canInstallPwa) {
      onInstallPwa();
    } else {
      setShowInstallHelp((prev) => !prev);
    }
  };

  return (
    <aside
      aria-label="Not Defterleri ve Bölümler"
      data-testid="notebook-sidebar"
      style={{
        width: 'var(--sidebar-width)',
        minWidth: '150px',
        height: '100%',
        backgroundColor: 'var(--bg-sidebar)',
        borderRight: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      {/* Not Defterleri */}
      <div
        style={{
          padding: '10px 10px 8px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <BookOpen size={13} />
            <span>Not Defterleri</span>
          </span>
          <button
            type="button"
            data-testid="new-notebook-button"
            title="Yeni Not Defteri"
            aria-label="Yeni Not Defteri"
            onClick={() => setCreatingNotebook((v) => !v)}
            style={{
              border: 'none',
              background: 'transparent',
              padding: '3px',
              borderRadius: 'var(--radius-xs)',
              color: 'var(--accent-color)',
              display: 'inline-flex',
            }}
          >
            <Plus size={16} />
          </button>
        </div>

        {creatingNotebook && (
          <form onSubmit={submitNewNotebook} style={{ display: 'flex', gap: '4px' }}>
            <input
              type="text"
              autoFocus
              value={newNotebookTitle}
              onChange={(e) => setNewNotebookTitle(e.target.value)}
              placeholder="Not defteri adı..."
              style={{
                flex: 1,
                minWidth: 0,
                height: '28px',
                padding: '0 8px',
                borderRadius: 'var(--radius-xs)',
                border: '1px solid var(--accent-color)',
                backgroundColor: 'var(--bg-elevated)',
                fontSize: '12.5px',
              }}
            />
            <button
              type="submit"
              aria-label="Oluştur"
              style={{
                border: 'none',
                borderRadius: 'var(--radius-xs)',
                backgroundColor: 'var(--accent-color)',
                color: 'var(--accent-contrast)',
                padding: '0 8px',
                fontSize: '12px',
              }}
            >
              <Check size={14} />
            </button>
          </form>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '150px', overflowY: 'auto' }}>
          {sortedNotebooks.map((nb) => {
            const isActive = nb.id === activeNotebookId;
            const isEditing = editingNotebookId === nb.id;
            return (
              <div
                key={nb.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 6px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: isActive ? 'var(--bg-active)' : 'transparent',
                }}
              >
                {isEditing ? (
                  <div style={{ display: 'flex', flex: 1, gap: '4px', minWidth: 0 }}>
                    <input
                      type="text"
                      autoFocus
                      value={editingNotebookTitle}
                      onChange={(e) => setEditingNotebookTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitRenameNotebook(nb.id);
                        if (e.key === 'Escape') setEditingNotebookId(null);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height: '24px',
                        padding: '0 6px',
                        borderRadius: 'var(--radius-xs)',
                        border: '1px solid var(--accent-color)',
                        backgroundColor: 'var(--bg-elevated)',
                        fontSize: '12.5px',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => submitRenameNotebook(nb.id)}
                      aria-label="Kaydet"
                      style={{ border: 'none', background: 'transparent', padding: '2px' }}
                    >
                      <Check size={13} />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectNotebook(nb.id)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: 'none',
                        background: 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '7px',
                        textAlign: 'left',
                        padding: '2px 0',
                        fontSize: '13px',
                        fontWeight: isActive ? 700 : 500,
                      }}
                    >
                      <span
                        style={{
                          width: '9px',
                          height: '9px',
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor: nb.color || 'var(--accent-color)',
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {nb.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      title="Yeniden Adlandır"
                      aria-label={`${nb.title} yeniden adlandır`}
                      onClick={() => {
                        setEditingNotebookId(nb.id);
                        setEditingNotebookTitle(nb.title);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: '2px',
                        color: 'var(--text-muted)',
                        opacity: 0.75,
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                    {sortedNotebooks.length > 1 && (
                      <button
                        type="button"
                        title="Not Defterini Sil"
                        aria-label={`${nb.title} sil`}
                        onClick={() => onDeleteNotebook(nb.id)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: '2px',
                          color: 'var(--text-muted)',
                          opacity: 0.75,
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Renkli OneNote Bölümleri */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          padding: '10px',
          gap: '8px',
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
            }}
          >
            Bölümler
          </span>
          <button
            type="button"
            data-testid="new-section-button"
            title="Yeni Bölüm Ekle"
            aria-label="Yeni Bölüm Ekle"
            onClick={() => setCreatingSection((v) => !v)}
            style={{
              border: 'none',
              background: 'transparent',
              padding: '3px',
              borderRadius: 'var(--radius-xs)',
              color: 'var(--accent-color)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              fontSize: '12px',
            }}
          >
            <FolderPlus size={15} />
          </button>
        </div>

        {creatingSection && (
          <form
            onSubmit={submitNewSection}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '8px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <input
              type="text"
              autoFocus
              value={newSectionTitle}
              onChange={(e) => setNewSectionTitle(e.target.value)}
              placeholder="Bölüm adı..."
              style={{
                height: '28px',
                padding: '0 8px',
                borderRadius: 'var(--radius-xs)',
                border: '1px solid var(--accent-color)',
                backgroundColor: 'transparent',
                fontSize: '12.5px',
              }}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
              <div style={{ display: 'flex', gap: '4px' }}>
                {SECTION_ACCENT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={p.label}
                    onClick={() => setNewSectionColor(p.hex)}
                    style={{
                      width: '16px',
                      height: '16px',
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: p.hex,
                      border:
                        newSectionColor === p.hex
                          ? '2px solid var(--text-primary)'
                          : '1px solid transparent',
                    }}
                  />
                ))}
              </div>
              <button
                type="submit"
                style={{
                  border: 'none',
                  borderRadius: 'var(--radius-xs)',
                  backgroundColor: 'var(--accent-color)',
                  color: 'var(--accent-contrast)',
                  padding: '3px 8px',
                  fontSize: '11.5px',
                  fontWeight: 600,
                }}
              >
                Ekle
              </button>
            </div>
          </form>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {activeSections.map((section) => {
            const isActive = section.id === activeSectionId;
            const isEditing = editingSectionId === section.id;

            return (
              <div
                key={section.id}
                data-testid={`section-tab-${section.id}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  borderRadius: 'var(--radius-sm)',
                  borderLeft: `4px solid ${section.color || 'var(--accent-color)'}`,
                  backgroundColor: isActive ? 'var(--bg-active)' : 'var(--bg-surface)',
                  padding: '5px 8px',
                  transition: 'background-color var(--transition-fast)',
                }}
              >
                {isEditing ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <input
                        type="text"
                        autoFocus
                        value={editingSectionTitle}
                        onChange={(e) => setEditingSectionTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') submitRenameSection(section.id);
                          if (e.key === 'Escape') setEditingSectionId(null);
                        }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: '24px',
                          padding: '0 6px',
                          borderRadius: 'var(--radius-xs)',
                          border: '1px solid var(--accent-color)',
                          backgroundColor: 'var(--bg-elevated)',
                          fontSize: '12.5px',
                        }}
                      />
                      <button
                        type="button"
                        aria-label="Kaydet"
                        onClick={() => submitRenameSection(section.id)}
                        style={{ border: 'none', background: 'transparent', padding: '2px' }}
                      >
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="İptal"
                        onClick={() => setEditingSectionId(null)}
                        style={{ border: 'none', background: 'transparent', padding: '2px' }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      {SECTION_ACCENT_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setEditingSectionColor(p.hex)}
                          style={{
                            width: '14px',
                            height: '14px',
                            borderRadius: 'var(--radius-pill)',
                            backgroundColor: p.hex,
                            border:
                              editingSectionColor === p.hex
                                ? '2px solid var(--text-primary)'
                                : '1px solid transparent',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onSelectSection(section.id)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: 'none',
                        background: 'transparent',
                        textAlign: 'left',
                        padding: '2px 0',
                        fontSize: '13px',
                        fontWeight: isActive ? 700 : 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {section.title}
                    </button>
                    <button
                      type="button"
                      title="Bölümü Düzenle"
                      aria-label={`${section.title} düzenle`}
                      onClick={() => {
                        setEditingSectionId(section.id);
                        setEditingSectionTitle(section.title);
                        setEditingSectionColor(section.color);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: '2px',
                        color: 'var(--text-muted)',
                        opacity: 0.75,
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                    {activeSections.length > 1 && (
                      <button
                        type="button"
                        title="Bölümü Sil"
                        aria-label={`${section.title} sil`}
                        onClick={() => onDeleteSection(section.id)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: '2px',
                          color: 'var(--text-muted)',
                          opacity: 0.75,
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Alt Hızlı İşlemler */}
      <div
        style={{
          padding: '10px',
          borderTop: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <button
          type="button"
          onClick={onOpenBackgroundPicker}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            fontSize: '12.5px',
            fontWeight: 600,
            textAlign: 'left',
          }}
        >
          <Palette size={15} style={{ color: 'var(--accent-color)' }} />
          <span>Arka Plan &amp; Görünüm</span>
        </button>

        <button
          type="button"
          onClick={onOpenSyncSettings}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '7px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface)',
            fontSize: '12.5px',
            fontWeight: 600,
            textAlign: 'left',
          }}
        >
          <Cloud size={15} style={{ color: 'var(--accent-color)' }} />
          <span>Bulut Eşitleme</span>
        </button>

        {!isStandalonePwa && !window.AndroidBridge && (
          <button
            type="button"
            data-testid="pwa-install-button"
            onClick={handleInstallClick}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '7px 10px',
              borderRadius: 'var(--radius-sm)',
              border: canInstallPwa
                ? '1px solid var(--accent-color)'
                : '1px solid var(--border-subtle)',
              backgroundColor: canInstallPwa ? 'var(--accent-soft)' : 'var(--bg-surface)',
              fontSize: '12.5px',
              fontWeight: 600,
              textAlign: 'left',
            }}
          >
            <MonitorDown size={15} style={{ color: 'var(--accent-color)' }} />
            <span>PC Uygulaması Kurulumu</span>
          </button>
        )}

        {showInstallHelp && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              fontSize: '11.5px',
              lineHeight: 1.45,
              color: 'var(--text-secondary)',
            }}
          >
            Edge veya Chrome adres çubuğundaki <strong>“Uygulamayı yükle”</strong> simgesini tıklayarak
            Defterim’i masaüstünüze çevrimdışı uygulama olarak kurabilirsiniz.
          </div>
        )}
      </div>
    </aside>
  );
};
