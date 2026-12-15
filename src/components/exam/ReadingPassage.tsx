"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { ReadingData } from "./types";

type Passage = ReadingData["passages"][number];

/**
 * The passage text. Memoised with stable props so React never re-renders it:
 * highlights are added straight to the DOM and must survive parent updates.
 */
const PassageText = memo(function PassageText({ passage }: { passage: Passage }) {
  return (
    <article className="mx-auto max-w-3xl">
      <h2 className="text-xl font-bold">{passage.title}</h2>
      {passage.subtitle && <p className="mt-1 text-sm italic text-exam-subtle">{passage.subtitle}</p>}
      <div className="mt-5 space-y-4 text-base leading-[1.75]">
        {passage.paragraphs.map((para, i) => (
          <p key={i} className={passage.labelled ? "grid grid-cols-[1.75rem_1fr]" : ""}>
            {passage.labelled && <span className="font-bold">{String.fromCharCode(65 + i)}</span>}
            <span>{para}</span>
          </p>
        ))}
      </div>
    </article>
  );
}, (a, b) => a.passage.title === b.passage.title && a.passage.paragraphs.join("\n") === b.passage.paragraphs.join("\n"));

type Toolbar = { x: number; y: number; below: boolean } & ({ kind: "add" } | { kind: "remove"; mark: HTMLElement });

export function ReadingPassage({ passage, storageKey }: { passage: Passage; storageKey: string }) {
  const rootRef = useRef<HTMLDivElement>(null);

  // Highlights are kept in this browser, so they are still there after a reload or a visit to another section.
  useEffect(() => {
    const article = rootRef.current?.querySelector("article");
    if (!article) return;
    try {
      const kept = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as [number, number][];
      for (const [start, end] of kept) {
        const range = rangeAt(article, start, end);
        if (range) highlightRange(range, article);
      }
    } catch {}
  }, [storageKey]);

  function keepHighlights() {
    const article = rootRef.current?.querySelector("article");
    if (article) localStorage.setItem(storageKey, JSON.stringify(highlightOffsets(article)));
  }

  const [toolbar, setToolbar] = useState<Toolbar | null>(null);
  // On touch screens the phone's own copy/select menu sits above a selection, so the toolbar goes below it.
  const lastPointer = useRef<string>("mouse");

  const positionFor = useCallback((rect: DOMRect) => {
    const root = rootRef.current!.getBoundingClientRect();
    const below = lastPointer.current === "touch";
    return {
      x: rect.left - root.left + rect.width / 2,
      y: (below ? rect.bottom - root.top + 8 : rect.top - root.top - 8) + rootRef.current!.scrollTop,
      below,
    };
  }, []);

  // A selection made by mouse, long-press or keyboard all end up here (mouseup alone misses touch).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSelection = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const root = rootRef.current;
        const sel = window.getSelection();
        if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) return;
        const range = sel.getRangeAt(0);
        if (!root.contains(range.commonAncestorContainer)) return;
        setToolbar({ kind: "add", ...positionFor(range.getBoundingClientRect()) });
      }, 250);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, [positionFor]);

  // Esc or a tap outside the passage closes the toolbar.
  useEffect(() => {
    if (!toolbar) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setToolbar(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setToolbar(null);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [toolbar]);

  function handlePointerUp(e: React.PointerEvent) {
    lastPointer.current = e.pointerType;
    const root = rootRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return; // the selection listener shows the Highlight button
    const mark = (e.target as HTMLElement).closest("mark.exam-hl") as HTMLElement | null;
    if (mark && root.contains(mark)) {
      setToolbar({ kind: "remove", mark, ...positionFor(mark.getBoundingClientRect()) });
      return;
    }
    setToolbar(null);
  }

  // Highlights can be reached with Tab and opened with Enter or Space.
  function handleKeyDown(e: React.KeyboardEvent) {
    const mark = (e.target as HTMLElement).closest("mark.exam-hl") as HTMLElement | null;
    if (mark && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      setToolbar({ kind: "remove", mark, ...positionFor(mark.getBoundingClientRect()) });
    }
  }

  function addHighlight() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && rootRef.current) highlightRange(sel.getRangeAt(0), rootRef.current);
    sel?.removeAllRanges();
    keepHighlights();
    setToolbar(null);
  }

  function removeHighlight(mark: HTMLElement) {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
    keepHighlights();
    setToolbar(null);
  }

  function clearAll() {
    rootRef.current?.querySelectorAll("mark.exam-hl").forEach((m) => removeHighlight(m as HTMLElement));
  }

  const toolButton = "inline-flex min-h-10 items-center rounded-md px-3 font-medium hover:bg-exam-muted";

  return (
    <div
      ref={rootRef}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
      onScroll={() => setToolbar(null)}
      className="exam-scroll relative h-full overflow-y-auto px-5 py-6 sm:px-8"
    >
      <PassageText passage={passage} />

      {toolbar && (
        <div
          role="toolbar"
          aria-label="Highlight tools"
          style={{ left: toolbar.x, top: toolbar.y }}
          className={`absolute z-20 flex -translate-x-1/2 gap-1 rounded-lg border border-exam-border bg-exam-panel p-1 text-sm shadow-lg ${
            toolbar.below ? "" : "-translate-y-full"
          }`}
          onPointerUp={(e) => e.stopPropagation()}
        >
          {toolbar.kind === "add" ? (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={addHighlight}
              className={toolButton}
            >
              <span className="mr-1.5 inline-block size-3 rounded-sm bg-[var(--exam-highlight)] align-middle ring-1 ring-exam-border" />
              Highlight
            </button>
          ) : (
            <>
              <button type="button" onClick={() => removeHighlight(toolbar.mark)} className={toolButton}>
                Remove highlight
              </button>
              <button type="button" onClick={clearAll} className={toolButton}>
                Clear all
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Where each highlight starts and ends, counted in characters of the article's text. */
function highlightOffsets(article: HTMLElement): [number, number][] {
  const offsets: [number, number][] = [];
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  let at = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest("mark.exam-hl")) offsets.push([at, at + node.length]);
    at += node.length;
  }
  return offsets;
}

/** The same place again as a range (null when the text has become shorter). */
function rangeAt(article: HTMLElement, start: number, end: number): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
  let at = 0;
  let begun = false;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!begun && start < at + node.length) {
      range.setStart(node, start - at);
      begun = true;
    }
    if (begun && end <= at + node.length) {
      range.setEnd(node, end - at);
      return range;
    }
    at += node.length;
  }
  return null;
}

/** Wrap every text node touched by the range in <mark class="exam-hl">. */
function highlightRange(range: Range, root: HTMLElement) {
  if (!root.contains(range.commonAncestorContainer)) return;
  const container =
    range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentNode!
      : range.commonAncestorContainer;

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      range.intersectsNode(node) && node.textContent?.trim()
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });

  // Collect first: we mutate the DOM below.
  const targets: { node: Text; start: number; end: number }[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest("mark.exam-hl, h2, [role=toolbar]")) continue;
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start < end) targets.push({ node, start, end });
  }

  for (const { node, start, end } of targets) {
    let piece = node;
    if (start > 0) piece = piece.splitText(start);
    if (end - start < piece.length) piece.splitText(end - start);
    const mark = document.createElement("mark");
    mark.className = "exam-hl";
    mark.tabIndex = 0;
    piece.parentNode!.insertBefore(mark, piece);
    mark.appendChild(piece);
  }
}
