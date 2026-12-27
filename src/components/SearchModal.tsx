import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Search, X } from 'lucide-react';
import type { Notebook, Page, Section } from '../types/models';
import { searchAllPages } from '../utils/searchEngine';

export interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: Page[];
  sections: Section[];
  notebooks: Notebook[];
  activePageId: string | null;
  initialQuery?: string;
  onSelectResult: (pageId: string, query: string, matchIndex: number) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  pages,
  sections,
  notebooks,
  activePageId,
  initialQuery = '',
  onSelectResult,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialQuery) setQuery(initialQuery);
    setSelectedIdx(0);
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(t);
  }, [isOpen, initialQuery]);

  const effectiveScopePageId = scope === 'current' && activePageId ? activePageId : null;

  const results = useMemo(() => {
    if (!isOpen) return [];
    return searchAllPages(pages, sections, notebooks, query, {
      scopePageId: effectiveScopePageId,
      maxSnippetsPerPage: 3,
    });
  }, [isOpen, pages, sections, notebooks, query, effectiveScopePageId]);

  const totalMatchesAcrossAll = useMemo(
    () => results.reduce((sum, r) => sum + r.totalMatches + (r.titleMatched && r.totalMatches === 0 ? 1 : 0), 0),
    [results],
  );

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, scope]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        if (results.length === 0) return;
        e.preventDefault();
        setSelectedIdx((prev) => (prev + 1) % results.length);
      } else if (e.key === 'ArrowUp') {
        if (results.length === 0) return;
        e.preventDefault();
        setSelectedIdx((prev) => (prev - 1 + results.length) % results.length);
      } else if (e.key === 'Enter') {
        if (results.length === 0) return;
        e.preventDefault();
        const chosen = results[selectedIdx] ?? results[0];
        if (chosen) {
          onSelectResult(chosen.page.id, query.trim(), 0);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, onSelectResult, query, results, selectedIdx]);

  if (!isOpen) return null;

  const trimmedQuery = query.trim();

  return (
    <div
      className="defterim-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Notlarda Ara"
      data-testid="search-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="defterim-search-modal-card">
        {/* Başlık ve arama kutusu */}
        <div className="defterim-search-modal-header">
          <div className="defterim-search-input-wrap">
            <Search size={18} className="defterim-search-icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              data-testid="global-search-input"
              className="defterim-search-input"
              placeholder="Tüm notlarda ara... (ör. amortisman, 128, bilanço)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            {query && (
              <button
                type="button"
                aria-label="Aramayı temizle"
                className="defterim-search-clear-btn"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="defterim-modal-close-btn"
            aria-label="Arama penceresini kapat"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {/* Kapsam seçici + Özet */}
        <div className="defterim-search-meta-bar">
          <div className="defterim-search-scope-group" role="tablist" aria-label="Arama kapsamı">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`defterim-scope-pill ${scope === 'all' ? 'is-active' : ''}`}
              onClick={() => setScope('all')}
            >
              Tüm Notlar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'current'}
              disabled={!activePageId}
              className={`defterim-scope-pill ${scope === 'current' ? 'is-active' : ''}`}
              onClick={() => setScope('current')}
            >
              Bu Not
            </button>
          </div>
          <div className="defterim-search-summary" aria-live="polite">
            {trimmedQuery
              ? results.length > 0
                ? `${results.length} notta ${totalMatchesAcrossAll} eşleşme`
                : 'Sonuç bulunamadı'
              : 'Ctrl+K ile istediğiniz an açabilirsiniz'}
          </div>
        </div>

        {/* Sonuçlar */}
        <div className="defterim-search-results" data-testid="global-search-results">
          {!trimmedQuery ? (
            <div className="defterim-search-empty">
              <Search size={32} strokeWidth={1.5} aria-hidden="true" />
              <p>Başlık, hesap kodu, formül veya herhangi bir kelime yazın.</p>
              <span>Türkçe karakter duyarsızdır (örn. &ldquo;yonetim&rdquo; → &ldquo;Yönetim&rdquo;).</span>
            </div>
          ) : results.length === 0 ? (
            <div className="defterim-search-empty">
              <FileText size={32} strokeWidth={1.5} aria-hidden="true" />
              <p>&ldquo;{trimmedQuery}&rdquo; için eşleşme bulunamadı.</p>
              {scope === 'current' && (
                <button
                  type="button"
                  className="defterim-empty-btn"
                  onClick={() => setScope('all')}
                >
                  Tüm Notlarda Ara
                </button>
              )}
            </div>
          ) : (
            results.map((item, rIdx) => {
              const isSelected = rIdx === selectedIdx;
              return (
                <div
                  key={item.page.id}
                  className={`defterim-search-result-card ${isSelected ? 'is-selected' : ''}`}
                  data-testid="search-result-item"
                  onMouseEnter={() => setSelectedIdx(rIdx)}
                >
                  <button
                    type="button"
                    className="defterim-search-result-head"
                    onClick={() => {
                      onSelectResult(item.page.id, trimmedQuery, 0);
                      onClose();
                    }}
                  >
                    <div className="defterim-search-result-title-col">
                      <span className="defterim-search-result-title">
                        {item.page.title || 'Adsız Sayfa'}
                      </span>
                      <span className="defterim-search-result-crumb">
                        {item.notebookTitle} › {item.sectionTitle}
                      </span>
                    </div>
                    <span className="defterim-search-match-badge">
                      {item.totalMatches > 0 ? `${item.totalMatches} eşleşme` : 'Başlık'}
                    </span>
                  </button>

                  {item.snippets.length > 0 && (
                    <div className="defterim-search-snippets">
                      {item.snippets.map((snip, sIdx) => (
                        <button
                          key={`${item.page.id}-${snip.start}`}
                          type="button"
                          className="defterim-search-snippet"
                          onClick={() => {
                            onSelectResult(item.page.id, trimmedQuery, sIdx);
                            onClose();
                          }}
                        >
                          <span>{snip.snippetBefore}</span>
                          <mark className="defterim-search-mark is-active">
                            {snip.matchText}
                          </mark>
                          <span>{snip.snippetAfter}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default SearchModal;
