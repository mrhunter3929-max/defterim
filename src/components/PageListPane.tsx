import React, { useMemo, useRef } from 'react';
import { FilePlus2, FileUp, Pin, Search, Trash2, X } from 'lucide-react';
import type { Page, Section } from '../types/models';

export interface PageListPaneProps {
  pages: Page[];
  activePageId: string | null;
  activeSection: Section | null;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: () => void;
  onDeletePage: (pageId: string) => void;
  onTogglePinPage: (pageId: string) => void;
  onImportMdFiles: (files: FileList) => void;
}

function buildPagePreview(content: string): string {
  if (!content) return 'Boş sayfa';
  const snippet = content
    .slice(0, 320)
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\$\$[\s\S]*?\$\$/g, '[Formül]')
    .replace(/\$[^$\n]+\$/g, '[Formül]')
    .replace(/[*_`>#~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return snippet ? snippet.slice(0, 92) : 'Boş sayfa';
}

function formatTurkishUpdatedAt(ts: number): string {
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 45) return 'Az önce';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} dk önce`;

  const date = new Date(ts);
  const today = new Date();
  if (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  ) {
    return new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(date);
}

export const PageListPane: React.FC<PageListPaneProps> = ({
  pages,
  activePageId,
  activeSection,
  searchQuery,
  onSearchChange,
  onSelectPage,
  onCreatePage,
  onDeletePage,
  onTogglePinPage,
  onImportMdFiles,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedPages = useMemo(() => {
    return [...pages].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt || a.order - b.order;
    });
  }, [pages]);

  return (
    <section
      aria-label="Sayfa Listesi"
      data-testid="page-list-pane"
      style={{
        width: 'var(--pagelist-width)',
        minWidth: '170px',
        height: '100%',
        backgroundColor: 'var(--bg-pagelist)',
        borderRight: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      {/* Üst Başlık ve + Yeni Sayfa */}
      <div
        style={{
          padding: '10px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <span
              style={{
                width: '8px',
                height: '8px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: activeSection?.color || 'var(--accent-color)',
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontWeight: 700,
                fontSize: '13.5px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {searchQuery.trim()
                ? 'Arama Sonuçları'
                : activeSection?.title || 'Sayfalar'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,text/markdown,text/plain"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportMdFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              title="Markdown (.md) İçe Aktar"
              aria-label="Markdown içe aktar"
              onClick={() => fileInputRef.current?.click()}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-elevated)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileUp size={14} />
            </button>
            <button
              type="button"
              data-testid="new-page-button"
              onClick={onCreatePage}
              style={{
                height: '28px',
                padding: '0 9px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                backgroundColor: 'var(--accent-color)',
                color: 'var(--accent-contrast)',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <FilePlus2 size={13} />
              <span>Yeni Sayfa</span>
            </button>
          </div>
        </div>

        {/* Türkçe Anlık Arama */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: '9px',
              color: 'var(--text-muted)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            data-testid="page-search-input"
            aria-label="Sayfalarda ara"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Sayfalarda ara..."
            style={{
              width: '100%',
              height: '32px',
              padding: '0 28px 0 30px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
              fontSize: '12.5px',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Aramayı temizle"
              onClick={() => onSearchChange('')}
              style={{
                position: 'absolute',
                right: '6px',
                border: 'none',
                background: 'transparent',
                padding: '2px',
                color: 'var(--text-muted)',
                display: 'inline-flex',
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Sayfa Kartları */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '6px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        {sortedPages.length === 0 ? (
          <div
            style={{
              padding: '24px 12px',
              textAlign: 'center',
              fontSize: '12.5px',
              color: 'var(--text-muted)',
            }}
          >
            {searchQuery.trim()
              ? 'Aramanızla eşleşen sayfa bulunamadı.'
              : 'Bu bölümde henüz sayfa yok. “+ Yeni Sayfa” ile başlayın.'}
          </div>
        ) : (
          sortedPages.map((page) => {
            const isActive = page.id === activePageId;
            return (
              <div
                key={page.id}
                data-testid={`page-list-item-${page.id}`}
                onClick={() => onSelectPage(page.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPage(page.id);
                  }
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  padding: '9px 10px',
                  borderRadius: 'var(--radius-md)',
                  border: isActive
                    ? '1px solid var(--accent-color)'
                    : '1px solid transparent',
                  backgroundColor: isActive ? 'var(--bg-active)' : 'transparent',
                  cursor: 'pointer',
                  transition: 'background-color var(--transition-fast)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                    {page.backgroundColor && (
                      <span
                        title={`Sayfa rengi: ${page.backgroundColor}`}
                        style={{
                          width: '9px',
                          height: '9px',
                          borderRadius: 'var(--radius-pill)',
                          backgroundColor: page.backgroundColor,
                          border: '1px solid var(--border-strong)',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span
                      style={{
                        fontWeight: isActive ? 700 : 600,
                        fontSize: '13px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {page.title || 'Başlıksız Sayfa'}
                    </span>
                  </div>

                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      title={page.pinned ? 'Sabitlemeyi kaldır' : 'Sayfayı sabitle'}
                      aria-label={page.pinned ? 'Sabitlemeyi kaldır' : 'Sayfayı sabitle'}
                      onClick={() => onTogglePinPage(page.id)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: '3px',
                        color: page.pinned ? 'var(--accent-color)' : 'var(--text-muted)',
                        opacity: page.pinned ? 1 : 0.65,
                      }}
                    >
                      <Pin size={12} />
                    </button>
                    <button
                      type="button"
                      title="Sayfayı sil"
                      aria-label={`${page.title || 'Başlıksız Sayfa'} sil`}
                      onClick={() => onDeletePage(page.id)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        padding: '3px',
                        color: 'var(--text-muted)',
                        opacity: 0.65,
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '11.5px',
                    color: 'var(--text-muted)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {buildPagePreview(page.content)}
                </div>

                <div style={{ fontSize: '10.5px', color: 'var(--text-muted)', opacity: 0.85 }}>
                  {formatTurkishUpdatedAt(page.updatedAt)}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
};
