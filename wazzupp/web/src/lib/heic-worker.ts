/**
 * Decodes one HEIC photo to pixels. It runs apart from the app because the decoder needs script evaluation: the server sends this one file
 * with its own policy, which allows that here and nothing else (no network, no page access). See `setHeaders` in server/src/app.ts.
 */
import lib from 'libheif-js/wasm-bundle';

self.onmessage = async (e: MessageEvent<ArrayBuffer>) => {
  try {
    if (lib.ready) await lib.ready;
    const img = new lib.HeifDecoder().decode(new Uint8Array(e.data))[0]; const width = img.get_width(), height = img.get_height();
    if (width * height > 80_000_000) throw new Error('too large');
    const out = { data: new Uint8ClampedArray(width * height * 4), width, height };
    await new Promise<void>((res, rej) => img.display(out, (d: unknown) => (d ? res() : rej(new Error('decode')))));
    (self as any).postMessage({ width, height, data: out.data.buffer }, [out.data.buffer]);
  } catch (err) { (self as any).postMessage({ error: String(err) }); }
};
