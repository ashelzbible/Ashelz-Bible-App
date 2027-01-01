import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client, config, start, type Ctx } from './helpers.ts';

describe('phone sign-up without username or email', () => {
  let ctx: Ctx; let required: boolean;
  before(async () => { ctx = await start(); required = config.requireVerification; config.requireVerification = false; });
  after(async () => { config.requireVerification = required; await ctx.stop(); });

  it('creates an account and signs in with the number typed locally or internationally', async () => {
    const c = new Client(ctx);
    const r = await c.post('/api/auth/register', { displayName: 'Phone Person', password: 'correct-horse-battery', phone: '+264812345678' });
    assert.equal(r.status, 201);
    assert.match(r.body.user.username, /^user_\d{12}$/);
    for (const identifier of ['081 234 5678', '+264 81 234 5678', '00264812345678']) {
      assert.equal((await new Client(ctx).post('/api/auth/login', { identifier, password: 'correct-horse-battery' })).status, 200, identifier);
    }
    assert.equal((await new Client(ctx).post('/api/auth/login', { identifier: '0812345678', password: 'wrong-password-here' })).status, 401);
    const again = await new Client(ctx).post('/api/auth/register', { displayName: 'Other', password: 'correct-horse-battery', phone: '+264812345678' });
    assert.equal(again.status, 409);
  });
});
