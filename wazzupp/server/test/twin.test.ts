import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client, config, dm, group, newUser, say, start, type Ctx } from './helpers.ts';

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
});
