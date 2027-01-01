import { useEffect, useRef } from 'react';

/**
 * The phone's Back button closes the menu, dialog, viewer or selection on top instead of leaving the chat.
 * Each open layer adds a history entry. A layer closed any other way leaves its entry behind, and Back steps over it.
 */
let nextId = Date.now();
const open: Array<{ id: number; close: () => void }> = [];
let owed = false; // Back landed on closed layers and still has its real step to do
let current: number | null = null; // the layer entry the browser is on, if any
const isDemo = () => !!(window as any).__WZ_DEMO__;
const ovOf = (s: any): number | null => (s && typeof s.ov === 'number' ? s.ov : null);

if (typeof window !== 'undefined') {
  current = ovOf(history.state);
  window.addEventListener('hashchange', () => { current = ovOf(history.state); });
  window.addEventListener('popstate', (e) => {
    const left = current; const here = ovOf(e.state); current = here;
    const hashMove = lastHash !== location.hash; lastHash = location.hash;
    const top = open[open.length - 1];
    if (top && top.id === left && here !== left) { open.pop(); top.close(); if (here === null || open.some((o) => o.id === here)) return; }
    if (here !== null && !open.some((o) => o.id === here)) { if (left !== null && !(top && top.id === left)) owed = true; current = null; history.back(); return; } // an entry whose layer is already closed
    if (here === null && !hashMove && ((left !== null && !(top && top.id === left)) || owed)) { owed = false; history.back(); return; }
    owed = false; // left a stale entry: do the step that was meant
  });
}
let lastHash = typeof location !== 'undefined' ? location.hash : '';

export function useBackClose(onClose: () => void, active = true) {
  const fn = useRef(onClose); fn.current = onClose;
  useEffect(() => {
    if (!active || isDemo()) return;
    const id = nextId++; lastHash = location.hash;
    history.pushState({ ov: id }, ''); current = id; open.push({ id, close: () => fn.current() });
    return () => { const i = open.findIndex((o) => o.id === id); if (i >= 0) open.splice(i, 1); };
  }, [active]);
}
