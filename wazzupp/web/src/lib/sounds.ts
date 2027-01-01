import { getState } from './store.ts';
let ctx: AudioContext | null = null;
function tone(from: number, to: number, at: number, len: number, gain: number) {
  const o = ctx!.createOscillator(); const g = ctx!.createGain(); const t = ctx!.currentTime + at;
  o.type = 'sine'; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + len + 0.02);
}
/** Short in-chat sounds, played only when Sounds is on in Notification settings. */
export function play(kind: 'sent' | 'received' | 'record') {
  if (getState().me?.settings.notifications?.sound === false) return;
  try {
    ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'sent') tone(520, 900, 0, 0.07, 0.07);
    else if (kind === 'received') { tone(880, 620, 0, 0.06, 0.07); tone(620, 760, 0.07, 0.07, 0.05); }
    else tone(660, 660, 0, 0.05, 0.05);
  } catch { /* audio unavailable */ }
}
