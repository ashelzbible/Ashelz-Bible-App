/** Getting a photo from the phone into a form every browser can show and the server accepts. */
export const MAX_MB: Record<string, number> = { image: 16, video: 64 };
const HEIC = /\.(heic|heif)$/i;
export const isImage = (f: File) => (f.type.startsWith('image/') && f.type !== 'image/svg+xml') || HEIC.test(f.name);
export const isVideo = (f: File) => f.type.startsWith('video/') || (!f.type && /\.(mp4|mov|webm|m4v)$/i.test(f.name));

const draw = (w: number, h: number, paint: (x: CanvasRenderingContext2D) => void, name: string) => new Promise<File>((res, rej) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')!);
  c.toBlob((b) => (b ? res(new File([b], name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })) : rej(new Error('encode'))), 'image/jpeg', 0.9);
});
const load = (f: Blob) => new Promise<HTMLImageElement>((res, rej) => { const u = URL.createObjectURL(f); const i = new Image(); i.onload = () => res(i); i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('decode')); }; i.src = u; });

function decodeInWorker(buf: ArrayBuffer): Promise<{ width: number; height: number; data: ArrayBuffer }> {
  return new Promise((res, rej) => {
    const w = new Worker(new URL('./heic-worker.ts', import.meta.url)); const t = setTimeout(() => end(() => rej(new Error('timeout'))), 60_000);
    const end = (fn: () => void) => { clearTimeout(t); w.terminate(); fn(); };
    w.onmessage = (e) => end(() => (e.data.error ? rej(new Error(e.data.error)) : res(e.data))); w.onerror = () => end(() => rej(new Error('worker')));
    w.postMessage(buf, [buf]);
  });
}

/** iPhone and newer Android photos (HEIC) are turned into JPEG on the phone. The decoder is only downloaded when one is picked. */
export async function readablePhoto(f: File): Promise<File> {
  const head = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  const brand = String.fromCharCode(...head.slice(4, 12));
  const heic = HEIC.test(f.name) || /^image\/hei[cf]/.test(f.type) || /^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(brand);
  if (!heic) return f;
  try { const i = await load(f); const out = await draw(i.naturalWidth, i.naturalHeight, (x) => x.drawImage(i, 0, 0), f.name); URL.revokeObjectURL(i.src); return out; } catch { /* this browser cannot open it by itself */ }
  try {
    const px = await decodeInWorker(await f.arrayBuffer());
    return await draw(px.width, px.height, (x) => x.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0), f.name);
  } catch { throw new Error('This photo could not be opened. Try another one, or take a screenshot of it and use that.'); }
}

/** A plain reason why a file is too big to send, before any data is spent uploading it. */
export function tooBig(f: File, kind: string): string | null {
  const max = MAX_MB[kind]; if (!max || f.size <= max * 1048576) return null;
  return `This ${kind === 'video' ? 'video' : 'photo'} is ${Math.round(f.size / 1048576)} MB. The limit is ${max} MB${kind === 'video' ? ', so trim it or choose a shorter one' : ''}.`;
}
