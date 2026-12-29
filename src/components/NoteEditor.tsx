import React, { useEffect, useMemo, useRef, useState } from 'react';
import 'katex/dist/katex.min.css';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  isolateHistory,
} from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { Annotation, EditorState, Transaction, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { ChevronDown, ChevronUp, FileDown, FileText, Search, Upload, X } from 'lucide-react';
import type { NoteEditorProps } from '../types/contracts';
import {
  insertBlockMath,
  insertInlineMath,
  oneNoteSelectAll,
  redoCmd,
  toggleBold,
  toggleItalic,
  undoCmd,
} from '../editor/editorCommands';
import { livePreviewExtension, openDiagramLightbox } from '../editor/livePreviewPlugin';
import { renderMarkdownWithLatex } from '../editor/markdownRenderer';
import { AUTO_FIX_PASTE_STORAGE_KEY } from '../constants/presets';
import { processSmartPaste, processSmartPasteInput } from '../editor/smartPaste';
import { findMatchesInText, normalizeSearchQuery, normalizeTurkish } from '../utils/searchEngine';
import { EditorToolbar } from './EditorToolbar';

const programmaticSyncAnnotation = Annotation.define<boolean>();

const EDITOR_SCOPED_CSS = `
.defterim-editor-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  background-color: var(--bg-canvas);
  color: var(--text-primary);
}

.defterim-ribbon {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.4rem 0.85rem;
  background-color: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  backdrop-filter: blur(8px);
  flex-wrap: wrap;
  z-index: 15;
}

.defterim-ribbon-scroll {
  display: flex;
  align-items: center;
  gap: 0.28rem;
  flex-wrap: wrap;
  min-width: 0;
}

.defterim-ribbon-right {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
  margin-left: auto;
}

.defterim-ribbon-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.defterim-ribbon-sep {
  width: 1px;
  height: 20px;
  background-color: var(--border-subtle);
  margin: 0 0.22rem;
}

.defterim-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  height: 30px;
  min-width: 30px;
  padding: 0 0.45rem;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-primary);
  font-size: 0.82rem;
  font-weight: 500;
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
}

.defterim-tool-btn:hover:not(:disabled) {
  background-color: var(--bg-hover);
  border-color: var(--border-subtle);
}

.defterim-tool-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.defterim-tool-text {
  font-weight: 700;
  font-size: 0.78rem;
  letter-spacing: -0.02em;
}

.defterim-tool-latex {
  font-family: var(--font-mono);
  font-size: 0.76rem;
  font-weight: 600;
}

.defterim-tool-pill {
  padding: 0 0.6rem;
  border-color: var(--border-subtle);
  background-color: var(--bg-elevated);
}

.defterim-color-swatch-dot {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  border: 1px solid var(--border-strong);
  flex-shrink: 0;
}

.defterim-snippet-dropdown {
  position: relative;
}

.defterim-snippet-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  width: min(360px, 86vw);
  max-height: 380px;
  overflow-y: auto;
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
  padding: 0.4rem;
  z-index: 60;
}

.defterim-snippet-header {
  font-size: 0.74rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  padding: 0.35rem 0.55rem 0.45rem;
  border-bottom: 1px solid var(--border-subtle);
  margin-bottom: 0.35rem;
}

.defterim-snippet-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.18rem;
  width: 100%;
  text-align: left;
  padding: 0.5rem 0.6rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-primary);
  transition: background-color var(--transition-fast);
}

.defterim-snippet-item:hover {
  background-color: var(--bg-hover);
}

.defterim-snippet-title {
  font-size: 0.85rem;
  font-weight: 600;
}

.defterim-snippet-desc {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.defterim-snippet-code {
  display: block;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 0.72rem;
  color: var(--accent-color);
  background-color: var(--code-bg);
  padding: 0.16rem 0.35rem;
  border-radius: var(--radius-xs);
  margin-top: 0.15rem;
}

.defterim-view-switcher {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: var(--radius-sm);
  background-color: var(--code-bg);
  border: 1px solid var(--border-subtle);
}

.defterim-view-tab {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 26px;
  padding: 0 0.55rem;
  border: 0;
  border-radius: calc(var(--radius-sm) - 2px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}

.defterim-view-tab.is-active {
  background-color: var(--bg-elevated);
  color: var(--accent-color);
  box-shadow: var(--shadow-xs);
}

.defterim-save-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  height: 28px;
  padding: 0 0.65rem;
  border-radius: var(--radius-pill);
  font-size: 0.76rem;
  font-weight: 600;
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-elevated);
  white-space: nowrap;
}

.defterim-save-badge.tone-success {
  color: var(--status-success);
}

.defterim-save-badge.tone-warning {
  color: var(--status-warning);
}

.defterim-save-badge.tone-working {
  color: var(--status-info);
}

.defterim-save-badge.tone-danger {
  color: var(--status-danger);
}

.defterim-save-badge.tone-neutral {
  color: var(--text-muted);
}

@keyframes defterimSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.defterim-spin {
  animation: defterimSpin 0.9s linear infinite;
}

.defterim-editor-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 1.5rem 1.75rem 3rem;
}

.defterim-page-paper {
  margin: 0 auto;
  width: 100%;
  transition: max-width var(--transition-normal);
}

.defterim-page-header {
  padding-bottom: 0.85rem;
  margin-bottom: 1.1rem;
  border-bottom: 1px solid var(--border-subtle);
}

.defterim-title-input {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font-size: clamp(1.5rem, 2.5vw, 2rem);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.02em;
  padding: 0.15rem 0;
  outline: none;
}

.defterim-title-input::placeholder {
  color: var(--text-muted);
}

.defterim-page-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-top: 0.35rem;
  font-size: 0.78rem;
  color: var(--text-muted);
}

.defterim-canvas-body {
  display: flex;
  gap: 1.5rem;
  align-items: stretch;
}

.defterim-canvas-body.is-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 1.5rem;
}

.defterim-cm-host {
  flex: 1;
  min-width: 0;
  max-width: 100%;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

.defterim-cm-mount {
  width: 100%;
  min-width: 0;
  max-width: 100%;
  min-height: 360px;
}

.defterim-read-pane {
  flex: 1;
  min-width: 0;
  max-width: 100%;
  overflow-x: hidden;
}

.defterim-canvas-body.is-split .defterim-read-pane {
  padding-left: 1.25rem;
  border-left: 1px solid var(--border-subtle);
}

.defterim-math-block {
  display: block;
  margin: 0.9em 0;
  overflow-x: auto;
  overflow-y: hidden;
  max-width: 100%;
  -webkit-overflow-scrolling: touch;
}

.defterim-math-inline {
  display: inline-block;
  vertical-align: baseline;
  max-width: 100%;
}

.defterim-task-item {
  list-style: none;
  margin-left: -1.35em;
}

.defterim-read-checkbox {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: 1.5px solid var(--border-strong);
  margin-right: 0.35rem;
  font-size: 11px;
  font-weight: 700;
  vertical-align: middle;
}

.defterim-read-checkbox.is-checked {
  background-color: var(--accent-color);
  border-color: var(--accent-color);
  color: var(--accent-contrast);
}

.defterim-empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 2.5rem 1.5rem;
  color: var(--text-muted);
  gap: 0.75rem;
}

.defterim-empty-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.55rem 1rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-strong);
  background-color: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;
  font-size: 0.88rem;
}

@media (max-width: 900px) {
  .defterim-editor-scroll {
    padding: 1rem 0.95rem 2.5rem;
  }

  .defterim-canvas-body.is-split {
    grid-template-columns: 1fr;
  }

  .defterim-canvas-body.is-split .defterim-read-pane {
    padding-left: 0;
    padding-top: 1.25rem;
    border-left: 0;
    border-top: 1px solid var(--border-subtle);
  }

  .defterim-hide-sm {
    display: none;
  }
}
`;

function formatTurkishDateTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const READ_BLOCK_SELECTOR =
  'li, blockquote, pre, table, .defterim-math-block, h1, h2, h3, h4, h5, h6, p';

function isNativeTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.closest('.cm-content')) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

function findOuterReadBlock(node: Node | null, root: HTMLElement): HTMLElement | null {
  let curr: Node | null = node;
  let outerBlock: HTMLElement | null = null;
  while (curr && curr !== root) {
    if (curr instanceof HTMLElement && curr.matches(READ_BLOCK_SELECTOR)) {
      outerBlock = curr;
    }
    curr = curr.parentNode;
  }
  return outerBlock;
}

function selectElementContents(el: HTMLElement, selection: Selection): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

function selectAllInReadPane(article: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;

  if (selection.rangeCount === 0 || selection.anchorNode === article) {
    selectElementContents(article, selection);
    return;
  }

  const currentRange = selection.getRangeAt(0);
  if (
    !article.contains(currentRange.startContainer) ||
    !article.contains(currentRange.endContainer)
  ) {
    selectElementContents(article, selection);
    return;
  }

  const outerBlock = findOuterReadBlock(currentRange.commonAncestorContainer, article);
  if (!outerBlock) {
    selectElementContents(article, selection);
    return;
  }

  const blockRange = document.createRange();
  blockRange.selectNodeContents(outerBlock);

  let coversBlock = false;
  if (!currentRange.collapsed) {
    try {
      const startsBeforeOrAt =
        currentRange.compareBoundaryPoints(Range.START_TO_START, blockRange) <= 0;
      const endsAfterOrAt =
        currentRange.compareBoundaryPoints(Range.END_TO_END, blockRange) >= 0;
      if (startsBeforeOrAt && endsAfterOrAt) {
        coversBlock = true;
      }
    } catch {
      coversBlock = false;
    }

    if (!coversBlock) {
      const blockText = (outerBlock.textContent ?? '').trim();
      const selText = selection.toString().trim();
      if (
        blockText.length > 0 &&
        selText === blockText &&
        outerBlock.contains(currentRange.commonAncestorContainer)
      ) {
        coversBlock = true;
      }
    }
  }

  if (coversBlock) {
    selectElementContents(article, selection);
  } else {
    selectElementContents(outerBlock, selection);
  }
}

export const NoteEditor: React.FC<NoteEditorProps> = ({
  page,
  backgroundColor,
  fontSizePx,
  lineWidthMode,
  saveState,
  viewMode,
  findRequest,
  onClearFind,
  onContentChange,
  onTitleChange,
  onBackgroundChange,
  onViewModeChange,
  onImportMd,
  onExportMd,
  onExportPdf,
  onOpenBackgroundPicker,
}) => {
  const cmContainerRef = useRef<HTMLDivElement | null>(null);
  const readPaneRef = useRef<HTMLElement | null>(null);
  const editorViewRef = useRef<EditorView | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [editorViewState, setEditorViewState] = useState<EditorView | null>(null);

  const [isFindOpen, setIsFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findActiveIndex, setFindActiveIndex] = useState(0);
  const [autoFixPaste, setAutoFixPaste] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUTO_FIX_PASTE_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const activePageIdRef = useRef<string | null>(page?.id ?? null);
  const lastSyncedPageIdRef = useRef<string | null>(null);
  const pageStatesRef = useRef<Map<string, EditorState>>(new Map());
  const onContentChangeRef = useRef(onContentChange);
  const openFindBarRef = useRef<() => void>(() => {});
  const autoFixPasteRef = useRef(autoFixPaste);
  const shiftPasteAtRef = useRef<number>(0);

  activePageIdRef.current = page?.id ?? null;
  onContentChangeRef.current = onContentChange;
  autoFixPasteRef.current = autoFixPaste;

  const handleToggleAutoFixPaste = () => {
    setAutoFixPaste((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_FIX_PASTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  };
  openFindBarRef.current = () => {
    if (!activePageIdRef.current) return;
    setIsFindOpen(true);
    window.setTimeout(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }, 10);
  };

  const [debouncedContent, setDebouncedContent] = useState<string>(page?.content ?? '');
  const debouncedPageIdRef = useRef<string | null>(page?.id ?? null);

  useEffect(() => {
    if (viewMode !== 'split') {
      debouncedPageIdRef.current = null;
      return;
    }
    const content = page?.content ?? '';
    const pid = page?.id ?? null;
    if (debouncedPageIdRef.current !== pid) {
      debouncedPageIdRef.current = pid;
      setDebouncedContent(content);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedContent(content);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [page?.id, page?.content, viewMode]);

  const extensions = useMemo<Extension[]>(
    () => [
      history({ minDepth: 200, newGroupDelay: 400 }),
      markdown(),
      EditorView.lineWrapping,
      keymap.of([
        {
          key: 'Mod-f',
          run: () => {
            openFindBarRef.current();
            return true;
          },
        },
        {
          key: 'Mod-a',
          run: (v) => oneNoteSelectAll(v),
        },
        {
          key: 'Mod-b',
          run: (v) => toggleBold(v),
        },
        {
          key: 'Mod-i',
          run: (v) => toggleItalic(v),
        },
        {
          key: 'Mod-m',
          run: (v) => insertInlineMath(v),
        },
        {
          key: 'Mod-Shift-m',
          run: (v) => insertBlockMath(v),
        },
        indentWithTab,
        ...defaultKeymap,
        ...historyKeymap,
      ]),
      livePreviewExtension(),
      EditorView.domEventHandlers({
        paste(event, view) {
          const isPlainShortcut = Date.now() - shiftPasteAtRef.current < 500;
          shiftPasteAtRef.current = 0;
          if (isPlainShortcut || !autoFixPasteRef.current) return false;
          if (!event.clipboardData) return false;
          const cleaned = processSmartPaste(event.clipboardData);
          if (cleaned === null) return false;
          event.preventDefault();
          view.dispatch({
            ...view.state.replaceSelection(cleaned),
            scrollIntoView: true,
            userEvent: 'input.paste',
            annotations: isolateHistory.of('full'),
          });
          return true;
        },
        beforeinput(event, view) {
          const isPlainShortcut = Date.now() - shiftPasteAtRef.current < 500;
          if (isPlainShortcut || !autoFixPasteRef.current) return false;
          if (
            event.inputType !== 'insertFromPaste' &&
            event.inputType !== 'insertFromPasteAsQuotation'
          ) {
            return false;
          }
          const cleaned = processSmartPasteInput(event.dataTransfer, event.data);
          if (cleaned === null) return false;
          event.preventDefault();
          view.dispatch({
            ...view.state.replaceSelection(cleaned),
            scrollIntoView: true,
            userEvent: 'input.paste',
            annotations: isolateHistory.of('full'),
          });
          return true;
        },
      }),
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        const isProgrammatic = update.transactions.some((tr) =>
          tr.annotation(programmaticSyncAnnotation),
        );
        if (isProgrammatic) return;
        const pid = activePageIdRef.current;
        if (pid) {
          onContentChangeRef.current(pid, update.state.doc.toString());
        }
      }),
    ],
    [],
  );

  const extensionsRef = useRef(extensions);
  extensionsRef.current = extensions;

  // Mount / destroy CodeMirror EditorView when a page is active
  useEffect(() => {
    if (!page) {
      if (editorViewRef.current) {
        editorViewRef.current.destroy();
        editorViewRef.current = null;
        setEditorViewState(null);
      }
      lastSyncedPageIdRef.current = null;
      return;
    }

    if (!cmContainerRef.current) return;

    if (!editorViewRef.current) {
      const startState = EditorState.create({
        doc: page.content,
        extensions: extensionsRef.current,
      });
      const view = new EditorView({
        state: startState,
        parent: cmContainerRef.current,
      });
      editorViewRef.current = view;
      lastSyncedPageIdRef.current = page.id;
      setEditorViewState(view);
    }
  }, [Boolean(page)]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (editorViewRef.current) {
        editorViewRef.current.destroy();
        editorViewRef.current = null;
      }
    };
  }, []);

  // Synchronize page switches and external updates (e.g. cloud sync) without firing onContentChange
  useEffect(() => {
    const view = editorViewRef.current;
    if (!view || !page) return;

    if (lastSyncedPageIdRef.current !== page.id) {
      const prevId = lastSyncedPageIdRef.current;
      if (prevId) {
        const cache = pageStatesRef.current;
        cache.delete(prevId);
        cache.set(prevId, view.state);
        while (cache.size > 20) {
          const oldestKey = cache.keys().next().value;
          if (oldestKey === undefined) break;
          cache.delete(oldestKey);
        }
      }

      lastSyncedPageIdRef.current = page.id;
      const cachedState = pageStatesRef.current.get(page.id);
      if (cachedState) {
        view.setState(cachedState);
        const cachedDoc = cachedState.doc.toString();
        if (cachedDoc !== page.content) {
          view.dispatch({
            changes: { from: 0, to: cachedDoc.length, insert: page.content },
            annotations: [
              programmaticSyncAnnotation.of(true),
              Transaction.addToHistory.of(false),
            ],
          });
        }
      } else {
        const freshState = EditorState.create({
          doc: page.content,
          extensions: extensionsRef.current,
        });
        view.setState(freshState);
      }

      if (viewMode === 'split') {
        setDebouncedContent(page.content);
      }
      return;
    }

    const currentDoc = view.state.doc.toString();
    if (currentDoc !== page.content) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: page.content },
        annotations: [
          programmaticSyncAnnotation.of(true),
          Transaction.addToHistory.of(false),
        ],
      });
    }
  }, [page?.id, page?.content]);

  const renderedHtml = useMemo(() => {
    if (!page || viewMode === 'live') return '';
    const source =
      viewMode === 'read' || debouncedPageIdRef.current !== page.id
        ? page.content
        : debouncedContent;
    return renderMarkdownWithLatex(source);
  }, [page?.id, page?.content, debouncedContent, viewMode]);

  // Enhance <pre> blocks in read/split preview with a fullscreen "⤢ Büyüt" button
  useEffect(() => {
    if (viewMode === 'live') return;
    const article = readPaneRef.current;
    if (!article) return;
    const preElements = article.querySelectorAll('pre');
    preElements.forEach((pre) => {
      if (pre.classList.contains('defterim-read-pre-enhanced')) return;
      pre.classList.add('defterim-read-pre-enhanced');
      const codeEl = pre.querySelector('code');
      const codeText = (codeEl?.textContent ?? pre.textContent ?? '').replace(/\n+$/, '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'defterim-read-expand-btn';
      btn.textContent = '⤢ Büyüt';
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openDiagramLightbox(codeText, '');
      });
      pre.appendChild(btn);
    });
  }, [viewMode, renderedHtml]);

  const maxWidth =
    viewMode === 'split'
      ? '1320px'
      : lineWidthMode === 'wide'
        ? '1120px'
        : '820px';

  const wordCount = useMemo(() => (page ? countWords(page.content) : 0), [page?.content]);

  // Open In-Note Find Bar when triggered by global SearchModal
  useEffect(() => {
    if (!findRequest || !findRequest.query) return;
    setIsFindOpen(true);
    setFindQuery(findRequest.query);
    setFindActiveIndex(Math.max(0, findRequest.matchIndex));
  }, [findRequest?.nonce]);

  const findMatches = useMemo(() => {
    if (!isFindOpen || !page || !findQuery.trim()) return [];
    return findMatchesInText(page.content, findQuery, 500);
  }, [isFindOpen, page?.id, page?.content, findQuery]);

  const safeFindIndex = findMatches.length > 0 ? findActiveIndex % findMatches.length : 0;

  const clearReadPaneSearchMarks = () => {
    const article = readPaneRef.current;
    if (!article) return;
    const oldMarks = article.querySelectorAll('mark.defterim-search-mark');
    oldMarks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });
  };

  const closeFindBar = () => {
    clearReadPaneSearchMarks();
    const view = editorViewRef.current;
    if (view && view.state.selection.main.from !== view.state.selection.main.to) {
      view.dispatch({
        selection: { anchor: view.state.selection.main.head },
      });
    }
    setIsFindOpen(false);
    setFindQuery('');
    setFindActiveIndex(0);
    onClearFind?.();
  };

  // Allow pressing Escape from anywhere on the page to close the find bar and clear highlights
  useEffect(() => {
    if (!isFindOpen) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        closeFindBar();
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [isFindOpen]);

  // Clear DOM search marks in read pane when closed or query empty
  useEffect(() => {
    const article = readPaneRef.current;
    if (!article) return;

    // Remove existing search marks
    const oldMarks = article.querySelectorAll('mark.defterim-search-mark');
    oldMarks.forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });

    if (!isFindOpen || viewMode === 'live') return;
    const normQ = normalizeSearchQuery(findQuery);
    if (!normQ) return;

    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.katex') || parent.closest('script') || parent.closest('style')) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      },
    });

    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      textNodes.push(current as Text);
      current = walker.nextNode();
    }

    let createdCount = 0;
    const allMarks: HTMLElement[] = [];

    for (const textNode of textNodes) {
      if (createdCount >= 500) break;
      const raw = textNode.nodeValue || '';
      const normRaw = normalizeTurkish(raw);
      let pos = 0;
      const frag = document.createDocumentFragment();
      let foundAny = false;

      while (pos <= normRaw.length - normQ.length && createdCount < 500) {
        const idx = normRaw.indexOf(normQ, pos);
        if (idx === -1) break;
        foundAny = true;
        if (idx > pos) {
          frag.appendChild(document.createTextNode(raw.slice(pos, idx)));
        }
        const mark = document.createElement('mark');
        mark.className = 'defterim-search-mark';
        mark.textContent = raw.slice(idx, idx + normQ.length);
        frag.appendChild(mark);
        allMarks.push(mark);
        createdCount += 1;
        pos = idx + Math.max(1, normQ.length);
      }

      if (foundAny) {
        if (pos < raw.length) {
          frag.appendChild(document.createTextNode(raw.slice(pos)));
        }
        textNode.parentNode?.replaceChild(frag, textNode);
      }
    }

    if (allMarks.length > 0) {
      const targetMark = allMarks[safeFindIndex % allMarks.length];
      targetMark.classList.add('is-active');
      if (viewMode === 'read' && typeof targetMark.scrollIntoView === 'function') {
        targetMark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [isFindOpen, findQuery, safeFindIndex, viewMode, renderedHtml]);

  // Select and scroll to active match inside CodeMirror (live / split modes)
  useEffect(() => {
    if (!isFindOpen || viewMode === 'read') return;
    const view = editorViewRef.current;
    if (!view || findMatches.length === 0) return;
    const match = findMatches[safeFindIndex];
    if (!match) return;
    if (match.end <= view.state.doc.length) {
      view.dispatch({
        selection: { anchor: match.start, head: match.end },
        effects: EditorView.scrollIntoView(match.start, { y: 'center' }),
      });
    }
  }, [isFindOpen, findMatches, safeFindIndex, viewMode, page?.id]);

  const stepFindMatch = (delta: number) => {
    if (findMatches.length === 0) return;
    setFindActiveIndex((prev) => (prev + delta + findMatches.length) % findMatches.length);
  };

  return (
    <section
      className="defterim-editor-root"
      style={
        {
          backgroundColor,
          '--editor-font-size': `${fontSizePx}px`,
          '--editor-max-width': maxWidth,
        } as React.CSSProperties
      }
      aria-label="Not düzenleyici"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'v') {
          shiftPasteAtRef.current = Date.now();
          return;
        }
        if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
          if (page) {
            event.preventDefault();
            event.stopPropagation();
            setIsFindOpen(true);
            window.setTimeout(() => {
              findInputRef.current?.focus();
              findInputRef.current?.select();
            }, 10);
          }
          return;
        }
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')
        ) {
          if (isNativeTextInput(event.target)) {
            return;
          }
          const targetEl = event.target instanceof HTMLElement ? event.target : null;
          if (targetEl?.closest('.cm-content')) {
            return;
          }
          const view = editorViewRef.current;
          if (view && page && viewMode !== 'read') {
            event.preventDefault();
            event.stopPropagation();
            if (event.key.toLowerCase() === 'y' || event.shiftKey) {
              redoCmd(view);
            } else {
              undoCmd(view);
            }
          }
          return;
        }
        if (event.defaultPrevented) return;
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'a') {
          return;
        }
        if (isNativeTextInput(event.target)) {
          return;
        }

        const targetEl = event.target instanceof HTMLElement ? event.target : null;
        const readPaneEl = readPaneRef.current;

        if (viewMode === 'read') {
          if (readPaneEl) {
            event.preventDefault();
            event.stopPropagation();
            selectAllInReadPane(readPaneEl);
          }
          return;
        }

        if (viewMode === 'split' && readPaneEl && targetEl && readPaneEl.contains(targetEl)) {
          event.preventDefault();
          event.stopPropagation();
          selectAllInReadPane(readPaneEl);
          return;
        }

        const view = editorViewRef.current;
        if (view) {
          event.preventDefault();
          event.stopPropagation();
          view.focus();
          oneNoteSelectAll(view);
        }
      }}
    >
      <style>{EDITOR_SCOPED_CSS}</style>

      <EditorToolbar
        editorView={editorViewState}
        page={page}
        backgroundColor={backgroundColor}
        saveState={saveState}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        onImportMd={onImportMd}
        onExportMd={onExportMd}
        onExportPdf={onExportPdf}
        onOpenBackgroundPicker={onOpenBackgroundPicker}
        onResetPageBackground={
          page?.backgroundColor
            ? () => onBackgroundChange(page.id, undefined)
            : undefined
        }
        autoFixPaste={autoFixPaste}
        onToggleAutoFixPaste={handleToggleAutoFixPaste}
      />

      {isFindOpen && page && (
        <div
          className="defterim-find-bar"
          data-testid="in-note-find-bar"
          role="search"
          aria-label="Not içinde bul"
        >
          <Search size={14} className="defterim-find-icon" aria-hidden="true" />
          <input
            ref={findInputRef}
            type="text"
            autoComplete="off"
            data-testid="in-note-find-input"
            className="defterim-find-input"
            placeholder="Bu notta bul..."
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closeFindBar();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                stepFindMatch(e.shiftKey ? -1 : 1);
              }
            }}
          />
          <span className="defterim-find-count" data-testid="in-note-find-count">
            {findMatches.length > 0 ? `${safeFindIndex + 1} / ${findMatches.length}` : '0 / 0'}
          </span>
          <button
            type="button"
            className="defterim-find-btn"
            aria-label="Önceki eşleşme"
            title="Önceki (Shift+Enter)"
            disabled={findMatches.length === 0}
            onClick={() => stepFindMatch(-1)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            className="defterim-find-btn"
            aria-label="Sonraki eşleşme"
            title="Sonraki (Enter)"
            disabled={findMatches.length === 0}
            onClick={() => stepFindMatch(1)}
          >
            <ChevronDown size={15} />
          </button>
          <button
            type="button"
            className="defterim-find-close-btn"
            data-testid="in-note-find-close-btn"
            aria-label="Aramayı kapat ve vurguları temizle"
            title="Aramayı kapat ve sarı vurguları temizle (Esc)"
            onClick={closeFindBar}
          >
            <X size={14} />
            <span>Kapat</span>
          </button>
        </div>
      )}

      {!page ? (
        <div className="defterim-empty-state">
          <FileText size={42} strokeWidth={1.5} aria-hidden="true" />
          <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-primary)' }}>
            Henüz seçili bir sayfa yok
          </h2>
          <p style={{ margin: 0, maxWidth: '420px', fontSize: '0.92rem' }}>
            Sol panelden yeni bir sayfa oluşturabilir veya mevcut bir <code>.md</code> ders notunu içeri aktarabilirsiniz.
          </p>
          <label className="defterim-empty-btn" style={{ cursor: 'pointer' }}>
            <Upload size={16} />
            <span>Markdown (.md) İçe Aktar</span>
            <input
              type="file"
              accept=".md,.markdown,.txt"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportMd(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      ) : (
        <div className="defterim-editor-scroll">
          <div className="defterim-page-paper" style={{ maxWidth }}>
            <div className="defterim-page-header">
              <input
                type="text"
                className="defterim-title-input"
                value={page.title}
                placeholder="Adsız Sayfa"
                aria-label="Sayfa başlığı"
                data-testid="note-title-input"
                onChange={(e) => onTitleChange(page.id, e.target.value)}
              />
              <div className="defterim-page-meta-row">
                <div className="defterim-page-meta">
                  <span>Son güncelleme: {formatTurkishDateTime(page.updatedAt)}</span>
                  <span>·</span>
                  <span>{wordCount} kelime</span>
                  {page.backgroundColor && (
                    <>
                      <span>·</span>
                      <span>Sayfa rengi: {page.backgroundColor}</span>
                    </>
                  )}
                </div>
                <div className="defterim-page-quick-actions">
                  <button
                    type="button"
                    data-testid="page-header-find-btn"
                    className="defterim-find-cta-btn"
                    title="Bu notta ara (Ctrl+F)"
                    onClick={() => {
                      setIsFindOpen(true);
                      window.setTimeout(() => {
                        findInputRef.current?.focus();
                        findInputRef.current?.select();
                      }, 10);
                    }}
                  >
                    <Search size={14} />
                    <span>Notta Ara</span>
                  </button>
                  {onExportPdf && (
                    <button
                      type="button"
                      data-testid="page-header-pdf-btn"
                      className="defterim-pdf-cta-btn"
                      title="Bu notu veya tüm bölümü PDF olarak kaydet"
                      onClick={() => onExportPdf(page)}
                    >
                      <FileDown size={14} />
                      <span>PDF İndir</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div
              className={`defterim-canvas-body ${viewMode === 'split' ? 'is-split' : ''}`}
            >
              <div
                className="defterim-cm-host"
                style={{ display: viewMode === 'read' ? 'none' : 'flex' }}
                data-testid="codemirror-editor-host"
              >
                <div ref={cmContainerRef} className="defterim-cm-mount" />
              </div>

              {viewMode !== 'live' && (
                <article
                  ref={readPaneRef}
                  className="defterim-read-pane note-prose"
                  data-testid="markdown-preview-pane"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.defaultPrevented) return;
                    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
                      e.preventDefault();
                      e.stopPropagation();
                      selectAllInReadPane(e.currentTarget);
                    }
                  }}
                  // Sanitized via DOMPurify in renderMarkdownWithLatex + KaTeX trust: false
                  dangerouslySetInnerHTML={{ __html: renderedHtml }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default NoteEditor;
