import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Client, config, dm, group, newUser, q, say, start, type Ctx } from './helpers.ts';

describe('phone-messenger behaviour', () => {
  let ctx: Ctx; let required: boolean;
  before(async () => { ctx = await start(); required = config.requireVerification; config.requireVerification = false; });
  after(async () => { config.requireVerification = required; await ctx.stop(); });

  it('deletes a one-to-one chat for me only, until the other person writes again', async () => {
    const a = await newUser(ctx, 'del_a'); const b = await newUser(ctx, 'del_b'); const id = await dm(a, b);
    await say(a, id, 'hello'); await say(b, id, 'hi');
    const list = async (c: Client) => (await c.get('/api/conversations')).body.conversations.map((x: any) => x.id);
    assert.equal((await a.del(`/api/conversations/${id}`)).status, 204);
    assert.ok(!(await list(a)).includes(id)); assert.ok((await list(b)).includes(id), 'the other person keeps the chat');
    assert.equal((await b.get(`/api/conversations/${id}/messages?limit=10`)).body.messages.length, 2);
    await say(b, id, 'are you there?');
    assert.ok((await list(a)).includes(id), 'a new message brings it back');
    assert.deepEqual((await a.get(`/api/conversations/${id}/messages?limit=10`)).body.messages.map((m: any) => m.body), ['are you there?'], 'without the old history');
    await a.del(`/api/conversations/${id}`);
    await a.post('/api/conversations/direct', { userId: b.user.id }); assert.ok((await list(a)).includes(id), 'so does starting the chat again');
    const g = await group(a, 'G', [b]); assert.equal((await a.del(`/api/conversations/${g}`)).status, 400, 'groups are left, not deleted');
    const stranger = await newUser(ctx, 'del_c'); assert.ok((await stranger.del(`/api/conversations/${id}`)).status >= 403);
  });

  it('keeps an archived chat archived when a message arrives', async () => {
    const a = await newUser(ctx, 'arc_a'); const b = await newUser(ctx, 'arc_b'); const id = await dm(a, b); await say(a, id, 'x');
    await a.patch(`/api/conversations/${id}/state`, { archived: true }); await say(b, id, 'y');
    const c = (await a.get(`/api/conversations/${id}`)).body.conversation; assert.equal(c.archived, true); assert.equal(c.unread, 1);
  });

  it('finds people by the number you have, typed locally or internationally, unless they turn it off', async () => {
    const p = new Client(ctx);
    const r = await p.post('/api/auth/register', { displayName: 'Ndapewa', password: 'correct-horse-battery', phone: '+264817654321' }); p.token = r.body.token;
    const a = await newUser(ctx, 'finder'); const find = async (q: string) => (await a.get(`/api/users/search?q=${encodeURIComponent(q)}`)).body.users;
    for (const q of ['081 765 4321', '+264 81 765 4321']) assert.equal((await find(q))[0]?.displayName, 'Ndapewa', q);
    assert.equal((await find('0817654')).length, 0, 'never by part of a number');
    await p.patch('/api/me/settings', { patch: { privacy: { discoverable: false } } });
    assert.equal((await find('081 765 4321')).length, 0);
  });

  it('view once: each recipient opens it one time, nobody can fetch it another way, and the file is deleted after', async () => {
    const a = await newUser(ctx, 'vo_a'); const b = await newUser(ctx, 'vo_b'); const c = await newUser(ctx, 'vo_c'); const png = await sharp({ create: { width: 30, height: 20, channels: 3, background: '#c00' } }).png().toBuffer();
    const open = (u: Client, id: string) => fetch(`http://127.0.0.1:${ctx.port}/api/messages/${id}/open`, { method: 'POST', headers: { authorization: `Bearer ${u.token}`, 'content-type': 'application/json' }, body: '{}' });
    const g = await group(a, 'G', [b, c]); const media = (await a.upload(png, 'x.png', 'image')).body.media.id;
    const sent = (await a.post(`/api/conversations/${g}/messages`, { clientMsgId: 'view-once-1', kind: 'image', mediaId: media, body: 'secret words', viewOnce: true })).body.message;
    const seen = async (u: Client) => (await u.get(`/api/conversations/${g}/messages?limit=5`)).body.messages.find((m: any) => m.id === sent.id);
    for (const m of [sent, await seen(a), await seen(b)]) { assert.equal(m.media, null); assert.deepEqual(m.viewOnce, { opened: false }); assert.ok(!JSON.stringify(m).includes('secret') && !JSON.stringify(m).includes(media)); }
    for (const u of [a, b]) assert.deepEqual((await u.post('/api/media/urls', { ids: [media] })).body.urls, {}, 'no ordinary link, not even for the sender');
    assert.equal((await b.get(`/api/media?conversationId=${g}&kind=image`)).body.items.length, 0);
    assert.equal((await b.post(`/api/messages/${sent.id}/forward`, { conversationIds: [g] })).status, 400); assert.equal((await b.put(`/api/messages/${sent.id}/star`, { starred: true })).status, 400);
    assert.equal((await open(a, sent.id)).status, 403, 'not the sender'); assert.equal((await open(await newUser(ctx, 'vo_d'), sent.id)).status, 404, 'not a stranger');
    const two = await Promise.all([open(b, sent.id), open(b, sent.id)]); assert.deepEqual(two.map((r) => r.status).sort(), [200, 410], 'two taps at once open it once');
    const ok = two.find((r) => r.status === 200)!; assert.equal(decodeURIComponent(ok.headers.get('x-caption')!), 'secret words'); assert.equal((await sharp(Buffer.from(await ok.arrayBuffer())).metadata()).width, 30);
    const until = async (f: () => Promise<boolean>) => { for (let i = 0; i < 40; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
    assert.ok(await until(async () => (await seen(b)).viewOnce.opened)); assert.equal((await seen(a)).viewOnce.opened, false, 'still waiting for the other member'); assert.equal((await open(b, sent.id)).status, 410);
    await (await open(c, sent.id)).arrayBuffer(); assert.ok(await until(async () => (await seen(a)).viewOnce.opened));
    assert.ok(await until(async () => !!(await q('select deleted_at from media_assets where id = $1', [media])).rows[0].deleted_at), 'the file is gone');
    assert.equal((await a.post(`/api/conversations/${g}/messages`, { clientMsgId: 'view-once-2', kind: 'text', body: 'x', viewOnce: true })).status, 400);
  });

  it('says how many people a status reaches', async () => {
    const a = await newUser(ctx, 'aud_a'); const b = await newUser(ctx, 'aud_b'); const id = await dm(a, b);
    assert.equal((await a.get(`/api/conversations/${id}`)).body.conversation.other.isContact, false);
    assert.equal((await a.post('/api/status', { kind: 'text', body: 'hi' })).body.audienceSize, 0);
    await a.put(`/api/contacts/${b.user.id}`, {}); assert.equal((await a.get(`/api/conversations/${id}`)).body.conversation.other.isContact, true);
    assert.equal((await a.post('/api/status', { kind: 'text', body: 'hi' })).body.audienceSize, 1); assert.equal((await b.get('/api/status')).body.feed.length, 1);
  });
});
