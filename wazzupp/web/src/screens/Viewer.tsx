import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getToken } from '../lib/api.ts';
import { toast, useStore } from '../lib/store.ts';
import type { MediaInfo, Msg } from '../lib/types.ts';
import { loadMessages, markOpened } from '../lib/actions.ts';
import { useMedia } from '../lib/mediaCache.ts';
import { clock, dayLabel } from '../lib/format.ts';
import { useBackClose } from '../lib/backclose.ts';
import { Icon } from '../ui/Icon.tsx';

interface Zoom { s: number; x: number; y: number }
const FLAT: Zoom = { s: 1, x: 0, y: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The gesture surface behind every full-screen photo: swipe between slides, pinch or double-tap to zoom, drag to look around a zoomed
 * photo, and pull down to close. Mouse: wheel to zoom, drag, double-click. Keys: arrows, + and -, 0, Escape.
 */
function Stage({ slides, index, onIndex, onTap, onClose }: { slides: Array<{ key: string; node: ReactNode }>; index: number; onIndex: (i: number) => void; onTap: () => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null); const track = useRef<HTMLDivElement>(null);
  const z = useRef<Zoom>({ ...FLAT }); const latest = useRef({ index, n: slides.length, onIndex, onTap, onClose }); latest.current = { index, n: slides.length, onIndex, onTap, onClose };
  const key = slides[index]?.key;

  const cur = () => track.current?.querySelector<HTMLElement>('.vw-slide.on .vw-zoom') ?? null;
  const paint = (animate = false) => { const el = cur(); if (!el) return; el.style.transition = animate ? 'transform .2s ease-out' : 'none'; el.style.transform = `translate(${z.current.x}px, ${z.current.y}px) scale(${z.current.s})`; box.current!.dataset.zoom = z.current.s.toFixed(2); };
  const slideTo = (dx: number, dy: number, animate: boolean) => {
    const t = track.current; if (!t) return; t.style.transition = animate ? 'transform .24s cubic-bezier(.2,.7,.3,1)' : 'none'; t.style.transform = `translate(${dx}px, ${dy}px)`;
    box.current!.style.background = dy ? `rgba(0,0,0,${clamp(1 - Math.abs(dy) / 500, 0.3, 1)})` : '';
  };
  const bound = (v: Zoom): Zoom => {
    const s = clamp(v.s, 1, 6); const el = cur()?.firstElementChild as HTMLElement | null; const b = box.current!;
    const mx = Math.max(0, ((el?.offsetWidth ?? 0) * s - b.clientWidth) / 2), my = Math.max(0, ((el?.offsetHeight ?? 0) * s - b.clientHeight) / 2);
    return s === 1 ? { ...FLAT } : { s, x: clamp(v.x, -mx, mx), y: clamp(v.y, -my, my) };
  };
  /** Zoom so that the point under the finger stays under the finger. */
  const zoomAt = (from: Zoom, s: number, px: number, py: number): Zoom => { const k = s / from.s; return { s, x: px - (px - from.x) * k, y: py - (py - from.y) * k }; };

  useLayoutEffect(() => { z.current = { ...FLAT }; slideTo(0, 0, false); track.current?.querySelectorAll<HTMLElement>('.vw-zoom').forEach((e) => { e.style.transition = 'none'; e.style.transform = ''; }); if (box.current) box.current.dataset.zoom = '1.00'; }, [key]); // eslint-disable-line

  useEffect(() => {
    const el = box.current!; const pts = new Map<number, { x: number; y: number }>();
    let start = { x: 0, y: 0, t: 0 }; let z0: Zoom = { ...FLAT }; let pinch: { d: number; x: number; y: number } | null = null; let axis: '' | 'x' | 'y' | 'pan' = ''; let moved = false; let wasPinch = false;
    let lastTap = { t: 0, x: 0, y: 0 }; let tapTimer: ReturnType<typeof setTimeout> | undefined; let onPhoto = false; let busy = false;
    const at = (x: number, y: number) => { const r = el.getBoundingClientRect(); return [x - r.left - r.width / 2, y - r.top - r.height / 2] as const; };
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    const go = (to: number) => {
      const c = latest.current; if (to < 0 || to >= c.n) { slideTo(0, 0, true); return; }
      busy = true; slideTo((c.index - to) * el.clientWidth, 0, true); setTimeout(() => { busy = false; latest.current.onIndex(to); }, 230);
    };
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement; if (busy || t.closest('button, a') || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const v = t.closest('video'); if (v && e.clientY > v.getBoundingClientRect().bottom - 64) return; // leave the video's own controls alone
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); z0 = { ...z.current };
      if (pts.size === 1) { start = { x: e.clientX, y: e.clientY, t: Date.now() }; axis = ''; moved = false; wasPinch = false; onPhoto = !!t.closest('img, video'); }
      if (pts.size === 2) { pinch = two(); wasPinch = true; slideTo(0, 0, false); }
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size >= 2 && pinch) {
        const n = two(); const [ax, ay] = at(pinch.x, pinch.y); const v = zoomAt(z0, clamp(z0.s * (n.d / pinch.d), 0.7, 6), ax, ay);
        z.current = { s: v.s, x: v.x + n.x - pinch.x, y: v.y + n.y - pinch.y }; paint(); return;
      }
      if (wasPinch) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!axis) { if (Math.hypot(dx, dy) < 8) return; moved = true; axis = z.current.s > 1 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; }
      if (axis === 'pan') { z.current = bound({ ...z0, x: z0.x + dx, y: z0.y + dy }); paint(); }
      else if (axis === 'x') { const c = latest.current; const edge = (dx > 0 && c.index === 0) || (dx < 0 && c.index === c.n - 1); slideTo(edge ? dx / 3 : dx, 0, false); }
      else slideTo(0, Math.max(0, dy), false);
    };
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size) { // one finger is still down after a pinch: carry on from here
        pinch = null; z.current = bound(z.current); z0 = { ...z.current }; paint(true); return;
      }
      if (wasPinch) { z.current = bound(z.current); paint(true); return; }
      const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Math.max(1, Date.now() - start.t); const c = latest.current;
      if (e.type === 'pointercancel') { slideTo(0, 0, true); return; }
      if (axis === 'x') { const far = Math.abs(dx) > el.clientWidth * 0.3 || (Math.abs(dx) > 24 && Math.abs(dx) / dt > 0.45); go(far ? c.index + (dx < 0 ? 1 : -1) : -1); return; }
      if (axis === 'y') { if (dy > 110 || (dy > 30 && dy / dt > 0.6)) c.onClose(); else slideTo(0, 0, true); return; }
      if (moved) return;
      const now = Date.now();
      if (now - lastTap.t < 300 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { // double tap
        clearTimeout(tapTimer); lastTap.t = 0; const [px, py] = at(e.clientX, e.clientY); z.current = z.current.s > 1 ? { ...FLAT } : bound(zoomAt(z.current, 2.5, px, py)); paint(true); return;
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY }; const outside = !onPhoto && e.pointerType === 'mouse';
      tapTimer = setTimeout(() => (outside ? latest.current.onClose() : latest.current.onTap()), 300);
    };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const [px, py] = at(e.clientX, e.clientY); z.current = bound(zoomAt(z.current, clamp(z.current.s * Math.exp(-e.deltaY * 0.0022), 1, 6), px, py)); paint(); };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(latest.current.index - 1); else if (e.key === 'ArrowRight') go(latest.current.index + 1);
      else if (e.key === '+' || e.key === '=') { z.current = bound({ ...z.current, s: z.current.s * 1.4 }); paint(true); } else if (e.key === '-') { z.current = bound({ ...z.current, s: z.current.s / 1.4 }); paint(true); } else if (e.key === '0') { z.current = { ...FLAT }; paint(true); }
    };
    el.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); el.addEventListener('wheel', wheel, { passive: false }); window.addEventListener('keydown', k);
    return () => { clearTimeout(tapTimer); el.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel); window.removeEventListener('keydown', k); };
  }, []); // eslint-disable-line

  return (
    <div className="vw-stage" ref={box}><div className="vw-track" ref={track}>
      {slides.map((s, n) => (Math.abs(n - index) > 1 ? null : <div key={s.key} className={`vw-slide ${n === index ? 'on' : ''}`} style={{ left: `${(n - index) * 100}%` }} aria-hidden={n !== index}><div className="vw-zoom">{s.node}</div></div>))}
    </div></div>
  );
}

function Slide({ media, on }: { media: MediaInfo; on: boolean }) {
  const m = useMedia(media.id);
  if (!m) return <div className="spinner" style={{ borderTopColor: '#fff' }} />;
  if (media.kind === 'video') return <video src={m.url} controls={on} playsInline preload="metadata" />;
  return <img src={m.url} alt={media.name ?? 'Photo'} draggable={false} style={m.thumbUrl ? { backgroundImage: `url("${m.thumbUrl}")` } : undefined} />;
}

export type ViewItem = Pick<Msg, 'id' | 'createdAt' | 'body' | 'senderId'> & { media: MediaInfo };

/** Full-screen photos and videos. Shows everything loaded in the chat, or the given list (the media gallery). */
export function MediaViewer({ convId, start, items, onClose }: { convId: string; start: ViewItem; items?: ViewItem[]; onClose: () => void }) {
  const thread = useStore((s) => s.msgs[convId]); const conv = useStore((s) => s.convs[convId]); const members = useStore((s) => s.members[convId]); const me = useStore((s) => s.me!.id);
  const list = useMemo(() => {
    const all = items ?? (thread?.list ?? []).filter((m) => (m.kind === 'image' || (m.kind === 'video' && !m.meta.note)) && m.media && !m.deleted && !m.viewOnce) as ViewItem[];
    return all.some((m) => m.id === start.id) ? all : [start];
  }, [items, thread?.list, start]);
  const [id, setId] = useState(start.id); const i = Math.max(0, list.findIndex((m) => m.id === id)); const cur = list[i];
  const [bars, setBars] = useState(true); const dl = useMedia(cur.media.id);
  useBackClose(onClose);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { if (!items && i < 2 && thread?.hasMore && !thread.loadingOlder) void loadMessages(convId, { older: true }); }, [i, items, thread?.hasMore, thread?.loadingOlder, convId]);
  const who = cur.senderId === me ? 'You' : members?.find((m) => m.id === cur.senderId)?.displayName ?? (conv?.other?.id === cur.senderId ? conv?.other?.displayName : null) ?? conv?.title ?? '';
  return createPortal(
    <div className={`viewer ${bars ? '' : 'bare'}`} role="dialog" aria-modal="true" aria-label="Photo viewer">
      <Stage slides={list.map((m, n) => ({ key: m.id, node: <Slide media={m.media} on={n === i} /> }))} index={i} onIndex={(n) => setId(list[n].id)} onTap={() => setBars((b) => !b)} onClose={onClose} />
      <div className="viewer-bar"><button className="icon-btn on-dark" onClick={onClose} aria-label="Close"><Icon name="back" /></button><span className="grow vw-who"><b className="truncate">{who}</b><small>{dayLabel(cur.createdAt)}, {clock(cur.createdAt)}</small></span>
        {list.length > 1 ? <span className="vw-count" aria-label={`${i + 1} of ${list.length}`}>{i + 1}/{list.length}</span> : null}
        {dl ? <a className="icon-btn on-dark" href={`${dl.url}&dl=1`} download={cur.media.name ?? true} aria-label="Download"><Icon name="download" /></a> : null}</div>
      {i > 0 ? <button className="viewer-nav l" onClick={() => setId(list[i - 1].id)} aria-label="Previous"><Icon name="left" size={28} /></button> : null}
      {i < list.length - 1 ? <button className="viewer-nav r" onClick={() => setId(list[i + 1].id)} aria-label="Next"><Icon name="right" size={28} /></button> : null}
      {cur.body ? <div className="viewer-cap">{cur.body}</div> : null}
    </div>, document.body);
}

/** Opens a view-once photo or video. The server hands the file over a single time; it is held in memory only until this closes. */
export function ViewOnceViewer({ msg, onClose }: { msg: Msg; onClose: () => void }) {
  const [got, setGot] = useState<{ url: string; caption: string; video: boolean } | null>(null); const asked = useRef(false); const url = useRef(''); const close = useRef(onClose); close.current = onClose;
  useBackClose(onClose);
  useEffect(() => {
    if (asked.current) return; asked.current = true; // never ask twice: the second answer is always no
    (async () => {
      try {
        const r = await fetch(`/api/messages/${msg.id}/open`, { method: 'POST', headers: { authorization: `Bearer ${getToken()}`, 'content-type': 'application/json' }, body: '{}' });
        if (!r.ok) { if (r.status === 410) markOpened(msg.conversationId, msg.id); toast(r.status === 410 ? 'You already opened this' : 'This could not be opened', 'error'); close.current(); return; }
        const b = await r.blob(); url.current = URL.createObjectURL(b); markOpened(msg.conversationId, msg.id);
        setGot({ url: url.current, caption: decodeURIComponent(r.headers.get('x-caption') ?? ''), video: b.type.startsWith('video/') });
      } catch { toast('You appear to be offline. Nothing was opened, so you can try again.', 'error'); close.current(); }
    })();
  }, [msg.id, msg.conversationId]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); }; const h = () => { if (document.hidden && url.current) close.current(); };
    window.addEventListener('keydown', k); document.addEventListener('visibilitychange', h); return () => { window.removeEventListener('keydown', k); document.removeEventListener('visibilitychange', h); };
  }, []);
  useEffect(() => () => { setTimeout(() => URL.revokeObjectURL(url.current), 300); }, []);
  const node = !got ? <div className="spinner" style={{ borderTopColor: '#fff' }} /> : got.video ? <video src={got.url} controls controlsList="nodownload noremoteplayback" disablePictureInPicture autoPlay playsInline /> : <img src={got.url} alt="View once" draggable={false} />;
  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label="View once" onContextMenu={(e) => e.preventDefault()}>
      <Stage slides={[{ key: msg.id, node }]} index={0} onIndex={() => {}} onTap={() => {}} onClose={onClose} />
      <div className="viewer-bar"><button className="icon-btn on-dark" onClick={onClose} aria-label="Close"><Icon name="back" /></button><span className="grow vw-who"><b>View once</b><small>Gone when you close it</small></span><OnceIcon size={26} /></div>
      {got?.caption ? <div className="viewer-cap">{got.caption}</div> : null}
    </div>, document.body);
}

/** The "1" in a partly dashed circle. */
export function OnceIcon({ size = 24, done }: { size?: number; done?: boolean }) {
  return <svg className="once-ico" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
    {done ? <circle cx="12" cy="12" r="9" strokeDasharray="3.2 3.9" /> : <><path d="M12 3a9 9 0 0 1 0 18" /><path d="M12 21a9 9 0 0 1 0-18" strokeDasharray="2.6 3.6" /><path d="M10.300 9.400 12.400 8v8" strokeLinejoin="round" /></>}</svg>;
}
