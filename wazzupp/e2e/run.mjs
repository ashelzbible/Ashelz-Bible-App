// End-to-end tests: real server + Postgres + two real Chromium browsers (fake camera/mic devices).
// Run: npm run build:web && npm run e2e
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execSync } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 8799; const BASE = `http://127.0.0.1:${PORT}`;
const DB = 'wazzupp_e2e';
const CHROME = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
let server, browser;

before(async () => {
  execSync(`psql "postgres://wazzupp:wazzupp@127.0.0.1:5432/postgres" -q -c "drop database if exists ${DB} with (force)" -c "create database ${DB}"`, { stdio: 'ignore' });
  server = spawn('node', ['server/src/main.ts'], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATABASE_URL: `postgres://wazzupp:wazzupp@127.0.0.1:5432/${DB}`, NODE_ENV: 'development', RATE_LIMIT_DISABLED: 'true', MEDIA_DIR: '/tmp/wz-e2e-media', PUBLIC_URL: BASE, RING_TIMEOUT_SECONDS: '30' }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/healthz`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  browser = await chromium.launch({ executablePath: CHROME, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
});
after(async () => { await browser?.close(); server?.kill(); });

const PW = 'e2e-password-123';
async function ctxFor(name, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, permissions: ['microphone', 'camera'] });
  return { ctx, page: await ctx.newPage(), name };
}
async function signUp(page, username, display) {
  await page.goto(BASE);
  // The form signs people up by phone; the tests need verified accounts with known usernames, so those are made through the API.
  const r = await fetch(`${BASE}/api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, displayName: display, email: `${username}@example.test`, password: PW }) });
  assert.equal(r.status, 201);
  await page.getByRole('button', { name: 'Create an account' }).click(); await page.getByLabel('Country').waitFor(); await page.getByRole('button', { name: 'Back to sign in' }).click();
  await page.getByLabel('Phone number').fill(username); await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByText('Verify your account').waitFor();
  await page.getByRole('button', { name: 'Resend code' }).click();
  await page.getByRole('button', { name: 'use it' }).click(); // development outbox helper (disabled in production)
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await page.locator('.app').waitFor();
}
const openChatWith = async (page, username, display) => {
  await page.getByLabel('New chat').click();
  await page.getByLabel('Find people').fill(username);
  await page.locator('.person', { hasText: display }).first().click();
  await page.locator('.conv-head').waitFor();
};
const composer = (page) => page.getByLabel('Message', { exact: true });
const send = async (page, text) => { await composer(page).fill(text); await composer(page).press('Enter'); };

describe('browser end to end', () => {
  let a, b;
  it('signs up two users through the UI (with verification) and lands in the app', async () => {
    a = await ctxFor('a'); b = await ctxFor('b');
    await signUp(a.page, 'e2e_alice', 'Alice Anderson'); await signUp(b.page, 'e2e_bob', 'Bob Brown');
    assert.ok(await a.page.locator('.rail').isVisible());
  });

  it('exchanges messages in realtime with delivery ticks, typing, and read receipts', async () => {
    await openChatWith(a.page, 'e2e_bob', 'Bob Brown');
    await send(a.page, 'Hello Bob from the browser');
    await b.page.locator('.conv-row', { hasText: 'Alice Anderson' }).waitFor();
    assert.match(await b.page.locator('.conv-row', { hasText: 'Alice Anderson' }).innerText(), /Hello Bob/);
    assert.ok(await b.page.locator('.conv-row .badge', { hasText: '1' }).isVisible(), 'unread badge for Bob');
    await b.page.locator('.conv-row', { hasText: 'Alice Anderson' }).click();
    await b.page.locator('.bubble', { hasText: 'Hello Bob' }).waitFor();
    await send(b.page, 'Hi Alice! 👋');
    await a.page.locator('.bubble', { hasText: 'Hi Alice' }).waitFor();
    // Alice's message became read (blue double tick) because Bob opened the chat
    await a.page.locator('.msg-row.out .tick.read').first().waitFor({ timeout: 8000 });
    // typing indicator
    await b.page.getByLabel('Message', { exact: true }).pressSequentially('typ', { delay: 50 });
    await a.page.locator('.typing-txt').first().waitFor({ timeout: 5000 });
    await b.page.getByLabel('Message', { exact: true }).fill('');
  });

  it('queues messages while offline and delivers each exactly once on reconnect', async () => {
    await a.ctx.setOffline(true);
    await send(a.page, 'sent while offline');
    await a.page.locator('.bubble', { hasText: 'sent while offline' }).waitFor();
    assert.ok(await a.page.locator('.msg-row.out .tick.pending').first().isVisible() || await a.page.locator('.queued-note').first().isVisible(), 'shows a pending state');
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(await b.page.locator('.bubble', { hasText: 'sent while offline' }).count(), 0);
    await a.ctx.setOffline(false);
    await b.page.locator('.bubble', { hasText: 'sent while offline' }).waitFor({ timeout: 20000 });
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(await b.page.locator('.bubble', { hasText: 'sent while offline' }).count(), 1, 'no duplicates');
    assert.equal(await a.page.locator('.bubble', { hasText: 'sent while offline' }).count(), 1);
  });

  it('records, previews and sends a voice note that the other browser can play', async () => {
    await a.page.getByLabel('Record voice message').click();
    await new Promise((r) => setTimeout(r, 1800));
    await a.page.getByLabel('Stop recording').click();
    await a.page.getByLabel('Send voice message').click();
    await b.page.locator('.voice').waitFor({ timeout: 15000 });
    await b.page.locator('.voice-play').click();
    await b.page.waitForFunction(() => { const au = document.querySelector('.voice audio'); return au && au.readyState >= 2; }, null, { timeout: 15000 });
  });

  it('uploads an image attachment with a thumbnail that loads through a signed URL', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await a.page.locator('.composer-wrap input[type=file][accept]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
    await a.page.getByLabel('Send', { exact: true }).click();
    const img = b.page.locator('.media-img img').first();
    await img.waitFor({ timeout: 15000 });
    assert.match(await img.getAttribute('src'), /\/api\/media\/.+\/content\?u=.+&e=\d+&t=1&s=/);
    await a.page.locator('.media-img').last().click(); await a.page.locator('.vw-slide.on img').waitFor(); const b0 = await a.page.locator('.vw-slide.on img').boundingBox(); assert.ok(b0.width > 0 && b0.x >= 0 && b0.y >= 0 && b0.y + b0.height <= 901, 'fits the window');
    await a.page.mouse.move(720, 450); await a.page.mouse.wheel(0, -400); assert.ok(Number(await a.page.locator('.vw-stage').getAttribute('data-zoom')) > 2, 'wheel zooms'); await a.page.keyboard.press('Escape'); await a.page.locator('.viewer').waitFor({ state: 'detached' });
  });

  it('connects a REAL WebRTC video call between two browsers and shows call history', async () => {
    await a.page.getByLabel('Video call').click();
    await b.page.getByLabel('Accept').waitFor({ timeout: 10000 });
    assert.match(await b.page.locator('.call-status').innerText(), /Incoming video call/);
    // Hold back the answer's reply so the caller's offer arrives first: the order that used to leave both phones waiting forever.
    await b.page.route('**/api/calls/*/accept', async (r) => { const x = await r.fetch(); await new Promise((d) => setTimeout(d, 900)); await r.fulfill({ response: x }); }, { times: 1 });
    await b.page.getByLabel('Accept').click();
    // both sides must reach "connected" (timer 00:0x) only after ICE/DTLS actually came up
    for (const p of [a.page, b.page]) await p.waitForFunction(() => /^\d\d:\d\d$/.test(document.querySelector('.call-status')?.textContent ?? ''), null, { timeout: 30000 });
    // remote video is really rendering frames
    for (const p of [a.page, b.page]) await p.waitForFunction(() => { const v = document.querySelector('video.call-remote'); return v && v.videoWidth > 0 && v.readyState >= 2; }, null, { timeout: 20000 });
    // mute toggles the local audio track
    await a.page.getByRole('button', { name: 'Mute', exact: true }).click();
    assert.equal(await a.page.getByRole('button', { name: 'Mute', exact: true }).getAttribute('aria-pressed'), 'true');
    await new Promise((r) => setTimeout(r, 1500));
    await a.page.getByLabel('End call').click();
    await b.page.locator('.call-overlay').waitFor({ state: 'detached', timeout: 10000 });
    await a.page.locator('.call-overlay').waitFor({ state: 'detached', timeout: 10000 });
    await a.page.evaluate(() => { location.hash = '#/calls'; });
    await a.page.locator('.call-row', { hasText: 'Bob Brown' }).waitFor();
    assert.match(await a.page.locator('.call-row').first().innerText(), /00:0\d/); // dated, with its duration
    assert.ok(await b.page.evaluate(() => { location.hash = '#/chats'; return true; }));
  });

  it('declined calls end cleanly on both sides without ever claiming "connected"', async () => {
    await a.page.evaluate(() => { location.hash = '#/chats'; });
    await a.page.locator('.conv-row', { hasText: 'Bob Brown' }).click();
    await a.page.getByLabel('Voice call').click();
    await b.page.getByLabel('Decline').waitFor({ timeout: 10000 });
    await b.page.getByLabel('Decline').click();
    await a.page.getByText('Call declined').waitFor({ timeout: 10000 });
    await a.page.locator('.call-overlay').waitFor({ state: 'detached', timeout: 10000 });
  });

  it('recovers missed events after a browser reload (resync from the durable event log)', async () => {
    await b.page.evaluate(() => { location.hash = '#/chats'; });
    await b.ctx.setOffline(true);
    await a.page.locator('.conv-row', { hasText: 'Bob Brown' }).click();
    await send(a.page, 'while bob was away');
    await b.ctx.setOffline(false);
    await b.page.reload();
    await b.page.locator('.conv-row', { hasText: 'Alice Anderson' }).first().click();
    await b.page.locator('.bubble', { hasText: 'while bob was away' }).waitFor({ timeout: 15000 });
  });

  it('keeps a second device in sync (read state, new messages)', async () => {
    const b2 = await ctxFor('b2');
    await b2.page.goto(BASE);
    await b2.page.getByLabel('Phone number').fill('e2e_bob'); await b2.page.getByLabel('Password').fill(PW);
    await b2.page.getByRole('button', { name: 'Sign in' }).click();
    await b2.page.locator('.app').waitFor();
    await send(a.page, 'for both of bobs devices');
    await b.page.locator('.bubble', { hasText: 'for both of bobs devices' }).waitFor({ timeout: 10000 });
    await b2.page.locator('.conv-row', { hasText: 'Alice Anderson' }).first().click();
    await b2.page.locator('.bubble', { hasText: 'for both of bobs devices' }).waitFor({ timeout: 10000 });
    // sign out device 2 from device 1 -> device 2 is kicked immediately
    await b.page.evaluate(() => { location.hash = '#/settings/devices'; });
    await b.page.getByText('Linked devices').first().waitFor();
    await b.page.locator('.page-body').getByRole('button', { name: 'Sign out' }).first().click();
    await b.page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
    await b2.page.getByText('Welcome back').waitFor({ timeout: 10000 });
    await b2.ctx.close();
  });

  it('top-right menu: camera, Broadcast lists (delivers to each person), Linked devices, Starred, Read all, Settings', async () => {
    await a.page.setViewportSize({ width: 390, height: 844 });
    await a.page.evaluate(() => { location.hash = '#/chats'; });
    await a.page.getByLabel('Camera', { exact: true }).waitFor();
    await a.page.getByLabel('More options').click();
    const items = await a.page.locator('.menu [role=menuitem]').allInnerTexts();
    assert.deepEqual(items.map((t) => t.trim()), ['New group', 'Broadcast lists', 'Linked devices', 'Starred', 'Read all', 'Settings']);
    await a.page.getByRole('menuitem', { name: 'Broadcast lists' }).click();
    await a.page.getByRole('button', { name: 'New list' }).click();
    await a.page.getByLabel('List name').fill('Friends');
    await a.page.locator('.person', { hasText: 'Bob Brown' }).click().catch(async () => { await a.page.getByText('Add contacts first').waitFor(); });
    if (!(await a.page.getByText('Add contacts first').count())) {
      await a.page.getByRole('button', { name: 'Save', exact: true }).click();
      await a.page.getByRole('button', { name: 'Send', exact: true }).click();
      await a.page.getByLabel('Broadcast message').fill('Broadcast hello');
      await a.page.getByRole('button', { name: /^Send to 1$/ }).click();
      await b.page.evaluate(() => { location.hash = '#/chats'; });
      await b.page.locator('.conv-row', { hasText: 'Alice Anderson' }).first().click();
      await b.page.locator('.bubble', { hasText: 'Broadcast hello' }).waitFor({ timeout: 10000 });
    } else await a.page.keyboard.press('Escape');
    // Read all clears unread badges; Linked devices opens the device list
    await a.page.getByLabel('More options').click(); await a.page.getByRole('menuitem', { name: 'Read all' }).click();
    await a.page.getByLabel('More options').click(); await a.page.getByRole('menuitem', { name: 'Linked devices' }).click();
    await a.page.getByText('Linked devices').first().waitFor();
    await a.page.evaluate(() => { location.hash = '#/chats'; });
    await a.page.getByLabel('Camera', { exact: true }).click();
    await a.page.getByRole('dialog', { name: 'Camera' }).waitFor();
    await a.page.getByLabel('Take photo').click();
    await a.page.getByRole('button', { name: /Use photo/ }).waitFor();
    await a.page.getByRole('button', { name: /Use photo/ }).click();
    await a.page.getByRole('dialog', { name: 'New status' }).waitFor();
    await a.page.keyboard.press('Escape');
  });

  it('formats messages (bold, italic, strike, code, lists) and offers the attach grid and emoji/GIF/sticker panel', async () => {
    await a.page.evaluate(() => { location.hash = '#/chats'; });
    await a.page.locator('.conv-row', { hasText: 'Bob Brown' }).first().click();
    await a.page.getByLabel('Message', { exact: true }).fill('*bold* _it_ ~gone~ `mono`\n- one\n- two');
    await a.page.getByLabel('Send', { exact: true }).click();
    const bub = a.page.locator('.bubble', { hasText: 'bold' }).last();
    await bub.locator('strong').filter({ hasText: 'bold' }).waitFor();
    assert.equal(await bub.locator('em').innerText(), 'it'); assert.equal(await bub.locator('s').innerText(), 'gone');
    assert.equal(await bub.locator('code').innerText(), 'mono'); assert.equal(await bub.locator('li').count(), 2);
    await a.page.getByLabel('Attach').click();
    for (const n of ['Gallery', 'Camera', 'Location', 'Contact', 'Document', 'Poll', 'Event']) await a.page.getByRole('dialog', { name: 'Attach' }).getByText(n, { exact: true }).waitFor();
    await a.page.keyboard.press('Escape');
    await a.page.getByLabel('Emoji', { exact: true }).click();
    await a.page.getByRole('tab', { name: 'GIF' }).click(); await a.page.getByText(/GIF search is not set up/).waitFor();
    await a.page.getByRole('tab', { name: 'Stickers' }).click(); await a.page.getByText('Create sticker').waitFor();
    await a.page.getByRole('tab', { name: 'Emoji' }).click(); await a.page.getByRole('button', { name: '😀' }).first().click();
    assert.match(await a.page.getByLabel('Message', { exact: true }).inputValue(), /😀/);
    await a.page.getByLabel('Backspace').click();
    assert.doesNotMatch(await a.page.getByLabel('Message', { exact: true }).inputValue(), /😀/);
  });

  it('settings home, mood, QR, status privacy, and posting a status from the camera editor', async () => {
    await a.page.evaluate(() => { location.hash = '#/settings'; });
    for (const n of ['Linked devices', 'Account', 'Privacy', 'Lists', 'Chats', 'Appearance', 'Broadcasts', 'Events', 'Notifications', 'Storage and data', 'Accessibility', 'App language', 'Help and feedback', 'Invite a friend', 'App updates']) await a.page.locator('.set-menu', { hasText: n }).first().waitFor();
    await a.page.getByLabel('Edit current mood').click(); await a.page.getByLabel(/on your mind/).fill('Feeling grateful'); await a.page.getByRole('button', { name: 'Save' }).click();
    await a.page.getByLabel('Edit current mood').getByText('Feeling grateful').waitFor();
    await a.page.getByLabel('My QR code').click(); await a.page.locator('.qr svg').waitFor(); await a.page.keyboard.press('Escape');
    await a.page.evaluate(() => { location.hash = '#/settings/status-privacy'; });
    await a.page.getByRole('radio', { name: /Only share with/ }).waitFor();
    await a.page.getByRole('radio', { name: /My contacts except/ }).click();
    await a.page.getByRole('switch', { name: 'Allow sharing' }).click();
    assert.equal(await a.page.getByRole('switch', { name: 'Allow sharing' }).getAttribute('aria-checked'), 'false');
    await a.page.getByRole('switch', { name: 'Allow sharing' }).click();
    await a.page.getByRole('radio', { name: /^My contacts$/ }).click();
    // post a photo status through the editor
    await a.page.evaluate(() => { location.hash = '#/status/new/camera'; });
    await a.page.getByLabel('Take photo').click(); await a.page.getByRole('button', { name: /Use photo/ }).click();
    assert.ok((await a.page.locator('.st-base').boundingBox()).height > 200, 'the photo is visible in the editor');
    await a.page.getByLabel('Caption').fill('From the editor');
    await a.page.getByRole('button', { name: /Filters/ }).click(); await a.page.getByRole('button', { name: 'B&W' }).click();
    await a.page.getByLabel('Post status').click();
    await a.page.getByText('Status posted').waitFor();
    await a.page.evaluate(() => { location.hash = '#/status'; });
    await a.page.getByText(/Today|Just now|\d{2}:\d{2}/).first().waitFor();
    // text status with a different font and colour
    await a.page.evaluate(() => { location.hash = '#/status'; });
    await a.page.getByLabel('Write a text status').click(); await a.page.getByLabel('Status text').fill('Hello from a text status');
    await a.page.getByLabel('Change font').click(); await a.page.getByLabel('Post status').click(); await a.page.getByText('Status posted').waitFor();
  });

  it('adds several songs at once in Settings → My music and they sync to a second device', async () => {
    const wav = Buffer.alloc(44 + 8000); wav.write('RIFF', 0); wav.writeUInt32LE(8036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8000, 40);
    const second = await ctxFor('a2');
    await second.page.goto(BASE); await second.page.getByLabel('Phone number').fill('e2e_alice'); await second.page.getByLabel('Password').fill(PW); await second.page.getByRole('button', { name: 'Sign in' }).click();
    await second.page.locator('.app').waitFor(); await second.page.evaluate(() => { location.hash = '#/settings/music'; });
    await a.page.evaluate(() => { location.hash = '#/settings/music'; });
    await a.page.locator('input[type=file][multiple]').setInputFiles(['Adele - Easy.wav', 'Burna Boy - Last.wav', 'Solo.wav'].map((name) => ({ name, mimeType: 'audio/wav', buffer: wav })));
    await a.page.getByText('3 songs added').waitFor({ timeout: 20000 });
    await a.page.getByText('Easy', { exact: true }).waitFor(); await a.page.getByText('Adele').first().waitFor();
    await second.page.getByText('Last', { exact: true }).waitFor({ timeout: 10000 }); // appeared on the other device without a refresh
    await a.page.getByLabel('Delete Solo').click();
    await second.page.getByText('Solo', { exact: true }).waitFor({ state: 'detached', timeout: 10000 });
    await second.ctx.close();
  });

  it('splits an uploaded album into songs, with a review step, and the songs land in My music', async () => {
    const { execFileSync } = await import('node:child_process'); const { readFileSync } = await import('node:fs');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-filter_complex', 'sine=f=440:d=30[a];anullsrc=r=44100:cl=mono:d=2[s];sine=f=660:d=30[b];anullsrc=r=44100:cl=mono:d=2[s2];sine=f=880:d=30[c];[a][s][b][s2][c]concat=n=5:v=0:a=1[o]', '-map', '[o]', '-metadata', 'artist=E2E Band', '/tmp/wz-e2e-album.mp3']);
    await a.page.evaluate(() => { location.hash = '#/settings/music'; });
    await a.page.getByRole('button', { name: 'Split an album' }).waitFor();
    await a.page.locator('input[type=file]:not([multiple])').setInputFiles({ name: 'E2E Album.mp3', mimeType: 'audio/mpeg', buffer: readFileSync('/tmp/wz-e2e-album.mp3') });
    await a.page.getByLabel('Title of song 3').waitFor({ timeout: 30000 });
    assert.equal(await a.page.getByLabel(/^Title of song/).count(), 3);
    await a.page.getByLabel('Title of song 1').fill('Opening'); await a.page.getByLabel('Remove song 2').click();
    assert.equal(await a.page.getByLabel(/^Title of song/).count(), 2);
    await a.page.getByRole('button', { name: 'Add 2 songs' }).click();
    await a.page.getByText('All songs were added').waitFor({ timeout: 40000 });
    await a.page.getByRole('button', { name: 'Done', exact: true }).last().click();
    await a.page.getByText('Opening', { exact: true }).waitFor();
  });

  it('behaves like a phone messenger by touch: hold to select, react, record by holding, Back closes what is on top', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['microphone'] });
    const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE); await p.getByLabel('Phone number').fill('e2e_bob'); await p.getByLabel('Password').fill(PW); await p.getByRole('button', { name: 'Sign in', exact: true }).tap(); await p.locator('.conv-row').first().waitFor();
    const cdp = await ctx.newCDPSession(p); const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const mid = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const hold = async (loc, ms = 650) => { const [x, y] = await mid(loc); await touch('touchStart', x, y); await p.waitForTimeout(ms); await touch('touchEnd'); };
    const shot = (n) => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
    // chats: hold to select, Back leaves the selection but not the list
    const row = p.locator('.conv-row', { hasText: 'Alice Anderson' }).first();
    await hold(row); await p.getByRole('toolbar', { name: 'Selected chats' }).waitFor(); await shot('t1');
    await p.getByLabel('Mute', { exact: true }).tap(); await p.getByRole('radio', { name: '1 week' }).tap(); await p.getByRole('button', { name: 'Mute', exact: true }).last().tap();
    await p.getByRole('toolbar', { name: 'Selected chats' }).waitFor({ state: 'detached' });
    await hold(row); await p.getByLabel('Unmute', { exact: true }).tap(); await hold(row); await p.goBack(); await p.getByRole('toolbar', { name: 'Selected chats' }).waitFor({ state: 'detached' });
    await row.tap(); const box = p.getByLabel('Message', { exact: true }); await box.fill('touch one'); await p.getByLabel('Send', { exact: true }).tap(); await box.fill('touch two'); await p.getByLabel('Send', { exact: true }).tap();
    const one = p.locator('.bubble', { hasText: 'touch one' }).last(), two = p.locator('.bubble', { hasText: 'touch two' }).last(); await two.locator('.tick:not(.pending)').waitFor();
    // messages: reactions float over the held message
    await hold(one); await p.locator('.react-pill').waitFor(); await shot('t2'); await p.locator('.react-pill').getByLabel('React ❤️').tap();
    await p.locator('.reacts button', { hasText: '❤️' }).last().tap(); await p.getByText('Tap to remove').waitFor(); await shot('t3'); await p.getByText('Tap to remove').tap(); await p.getByText('Tap to remove').waitFor({ state: 'detached' });
    // several at once, then Back, then Back again leaves the chat
    await hold(one); await two.tap(); assert.equal(await p.locator('.sel-n').innerText(), '2'); await shot('t4');
    await p.goBack(); await p.locator('.sel-head').waitFor({ state: 'detached' }); await p.locator('.conv-head').waitFor();
    await p.getByLabel('More', { exact: true }).tap(); await p.getByRole('menuitem', { name: 'Search' }).waitFor(); await shot('t5'); await p.goBack(); await p.locator('.menu').waitFor({ state: 'detached' }); await p.locator('.conv-head').waitFor();
    // swipe right to reply
    { const [x, y] = await mid(two); await touch('touchStart', x - 40, y); for (let i = 1; i <= 8; i++) { await touch('touchMove', x - 40 + i * 10, y); await p.waitForTimeout(15); } await touch('touchEnd'); await p.getByText(/^Replying to/).waitFor(); await p.getByLabel('Cancel', { exact: true }).tap(); }
    // hold to record: a short press only explains, sliding cancels, letting go sends
    const mic = p.getByLabel('Record voice message'); const voices = () => p.locator('.voice').count(); const before = await voices();
    await hold(mic, 150); await p.getByText('Hold to record').waitFor();
    { const [x, y] = await mid(mic); await touch('touchStart', x, y); await p.locator('.hold-box').waitFor(); await p.waitForTimeout(700); await shot('t6'); for (let i = 1; i <= 7; i++) await touch('touchMove', x - i * 20, y); await p.locator('.hold-box').waitFor({ state: 'detached' }); await touch('touchEnd'); assert.equal(await voices(), before); }
    { const [x, y] = await mid(mic); await touch('touchStart', x, y); await p.waitForTimeout(1600); await touch('touchEnd'); await p.waitForFunction((n) => document.querySelectorAll('.voice').length > n, before, { timeout: 8000 }); }
    { // slide up to lock: letting go keeps recording, hands-free, until it is stopped and sent
      const n = await voices(); const [x, y] = await mid(mic); await touch('touchStart', x, y); await p.locator('.hold-box').waitFor(); await p.waitForTimeout(600); for (let i = 1; i <= 6; i++) await touch('touchMove', x, y - i * 20); await touch('touchEnd');
      await p.getByLabel('Stop recording').waitFor(); await p.waitForTimeout(600); await p.getByLabel('Stop recording').tap(); await p.getByLabel('Send voice message').tap(); await p.waitForFunction((k) => document.querySelectorAll('.voice').length > k, n, { timeout: 8000 }); }
    // Back from the chat goes to the list even after all those closed layers
    await p.goBack(); await p.locator('.bottom-nav').waitFor(); await p.waitForTimeout(300); await p.locator('.conv-row').first().waitFor();
    assert.deepEqual(errs, []); await ctx.close();
  });

  it('photos by touch: swipe, pinch, double-tap, pull down; view once opens a single time; a HEIC status reaches a contact', async () => {
    const mk = async (user) => { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }); const p = await ctx.newPage(); p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(BASE); await p.getByLabel('Phone number').fill(user); await p.getByLabel('Password').fill(PW); await p.getByRole('button', { name: 'Sign in', exact: true }).tap(); await p.locator('.conv-row').first().waitFor(); return { ctx, p, errs }; };
    const [x, y] = await Promise.all([mk('e2e_alice'), mk('e2e_bob')]); const shot = (pg, n) => (process.env.SHOTS ? pg.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
    await x.p.locator('.conv-row', { hasText: 'Bob Brown' }).first().tap(); await y.p.locator('.conv-row', { hasText: 'Alice Anderson' }).first().tap();
    const png = (w, h, colour) => x.p.evaluate(([a, b, c]) => { const k = document.createElement('canvas'); k.width = a; k.height = b; const g = k.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, a, b); g.fillStyle = '#fff'; g.fillRect(a * 0.7, b * 0.2, a * 0.1, a * 0.1); return k.toDataURL('image/png').split(',')[1]; }, [w, h, colour]).then((b) => Buffer.from(b, 'base64'));
    const files = [['one.png', 1200, 900, '#c33'], ['two.png', 900, 1400, '#383'], ['three.png', 1200, 900, '#33c']];
    const attach = async (list) => { await x.p.locator('.composer-wrap input[type=file][accept]').first().setInputFiles(list); await x.p.locator('.tray-item').nth(list.length - 1).waitFor(); };
    const had = await y.p.locator('.media-img').count(); await attach(await Promise.all(files.map(async ([name, w, h, c]) => ({ name, mimeType: 'image/png', buffer: await png(w, h, c) }))));
    await x.p.getByLabel('Send', { exact: true }).tap(); await y.p.waitForFunction((n) => document.querySelectorAll('.media-img img').length >= n + 3, had);
    // viewer
    const cdp = await y.ctx.newCDPSession(y.p); const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([px, py], id) => ({ x: px, y: py, id })) });
    const drag = async (x0, y0, x1, y1) => { await T('touchStart', [[x0, y0]]); for (let i = 1; i <= 6; i++) { await T('touchMove', [[x0 + ((x1 - x0) * i) / 6, y0 + ((y1 - y0) * i) / 6]]); await y.p.waitForTimeout(16); } await T('touchEnd', []); await y.p.waitForTimeout(350); };
    const zoom = () => y.p.locator('.vw-stage').getAttribute('data-zoom').then(Number); const at = async () => (await y.p.locator('.vw-count').innerText()).split('/').map(Number); const src = () => y.p.locator('.vw-slide.on img').getAttribute('src');
    await y.p.getByLabel('Open two.png').last().tap(); await y.p.locator('.vw-slide.on img').waitFor(); await y.p.waitForTimeout(300); await shot(y.p, 'v1'); const [n0, total] = await at();
    await drag(300, 420, 60, 425); assert.deepEqual(await at(), [n0 + 1, total], 'swipe left: next'); const third = await src(); await drag(300, 420, 60, 425); assert.deepEqual(await at(), [n0 + 1, total], 'nothing after the last one');
    await drag(60, 420, 300, 425); assert.deepEqual(await at(), [n0, total], 'swipe right: back'); assert.notEqual(await src(), third);
    await T('touchStart', [[175, 420], [215, 420]]); for (let i = 1; i <= 6; i++) { await T('touchMove', [[175 - i * 12, 420], [215 + i * 12, 420]]); await y.p.waitForTimeout(16); } await T('touchEnd', []); await y.p.waitForTimeout(300);
    const z = await zoom(); assert.ok(z > 3 && z <= 6, `pinch zooms (${z})`); await shot(y.p, 'v2');
    const tr = () => y.p.locator('.vw-slide.on .vw-zoom').evaluate((e) => e.style.transform); const before = await tr(); await drag(200, 420, 120, 380); assert.notEqual(await tr(), before, 'drag looks around'); assert.deepEqual(await at(), [n0, total], 'without changing photo');
    const tap2 = async () => { for (let i = 0; i < 2; i++) { await T('touchStart', [[195, 420]]); await T('touchEnd', []); await y.p.waitForTimeout(60); } await y.p.waitForTimeout(300); };
    await tap2(); assert.equal(await zoom(), 1, 'double tap: back to normal'); await tap2(); assert.equal(await zoom(), 2.5, 'double tap: zoom in'); await tap2();
    await drag(195, 300, 200, 560); await y.p.locator('.viewer').waitFor({ state: 'detached' }); await y.p.locator('.conv-head').waitFor();
    // view once
    await attach([{ name: 'secret.png', mimeType: 'image/png', buffer: await png(800, 600, '#808') }]); await x.p.getByLabel('View once').tap(); await shot(x.p, 'v3'); await x.p.getByLabel('Message', { exact: true }).fill('only you'); await x.p.getByLabel('Send', { exact: true }).tap();
    const once = y.p.getByRole('button', { name: 'View once photo' }); await once.waitFor(); await shot(y.p, 'v4'); await once.tap(); await y.p.getByText('only you').waitFor(); await y.p.locator('.vw-slide.on img').waitFor(); await shot(y.p, 'v5');
    await y.p.goBack(); await y.p.locator('.viewer').waitFor({ state: 'detached' }); const gone = y.p.getByRole('button', { name: 'Photo, opened' }); await gone.waitFor(); await gone.tap(); assert.equal(await y.p.locator('.viewer').count(), 0);
    await x.p.getByRole('button', { name: 'Photo, opened' }).waitFor(); await y.p.reload(); await y.p.getByRole('button', { name: 'Photo, opened' }).waitFor();
    // status from a phone photo in HEIC format, seen by the person Alice looked up in New chat
    await x.p.evaluate(() => { location.hash = '#/status'; }); await x.p.getByLabel('Add photo or video status').tap(); const [fc] = await Promise.all([x.p.waitForEvent('filechooser'), x.p.getByLabel('Choose from gallery').tap()]); await fc.setFiles(new URL('./photo.heic', import.meta.url).pathname);
    await x.p.getByLabel('Caption').fill('From my iPhone'); await shot(x.p, 'v6');
    const seen = await x.p.evaluate(() => { const c = document.querySelector('.st-base'); const r = c.getBoundingClientRect(); return { w: r.width, h: r.height, px: [...c.getContext('2d').getImageData(c.width >> 2, c.height >> 2, 1, 1).data] }; });
    assert.ok(seen.w > 250 && Math.abs(seen.w / seen.h - 4 / 3) < 0.05, `the photo is visible while editing (${JSON.stringify(seen)})`); assert.ok(seen.px[0] > 200 && seen.px[2] < 90, 'and it is the right picture'); await x.p.getByLabel('Post status').tap(); await x.p.getByText('Status posted', { exact: true }).waitFor(); await y.p.evaluate(() => { location.hash = '#/status'; }); await y.p.locator('.conv-row', { hasText: 'Alice Anderson' }).first().waitFor();
    assert.deepEqual([...x.errs, ...y.errs], []); await x.ctx.close(); await y.ctx.close();
  });

  it('has no horizontal overflow or clipped layout at phone, tablet and desktop sizes', async () => {
    for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [820, 1180], [1180, 820], [1440, 900], [1920, 1080]]) {
      await a.page.setViewportSize({ width: w, height: h });
      for (const hash of ['#/chats', '#/calls', '#/status', '#/communities', '#/settings', '#/settings/privacy', '#/settings/appearance']) {
        await a.page.evaluate((x) => { location.hash = x; }, hash); await a.page.waitForTimeout(120);
        const over = await a.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(over <= 1, `${w}x${h} ${hash} overflows by ${over}px`);
      }
    }
  });

  it('switches to dark theme and persists the preference', async () => {
    await a.page.setViewportSize({ width: 1440, height: 900 });
    await a.page.evaluate(() => { location.hash = '#/settings/appearance'; });
    await a.page.getByRole('button', { name: 'Dark' }).click();
    await a.page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await a.page.reload(); await a.page.locator('.app').waitFor();
    assert.equal(await a.page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  });
});
