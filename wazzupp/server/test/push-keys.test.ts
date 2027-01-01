import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { config, q, start, type Ctx } from './helpers.ts';
import { initPush, pushConfigured } from '../src/modules/notify.ts';

describe('web push keys made by the server', () => {
  let ctx: Ctx;
  before(async () => { ctx = await start(); });
  after(async () => { await ctx.stop(); });

  it('creates one pair, reuses it after a restart and never stores the private key in clear', async () => {
    await initPush();
    const { publicKey, privateKey } = config.vapid;
    assert.ok(pushConfigured && publicKey && privateKey);
    const stored = (await q(`select value from app_secrets where name = 'vapid'`)).rows[0].value;
    assert.ok(!stored.includes(privateKey));
    config.vapid.publicKey = ''; config.vapid.privateKey = '';
    await initPush();
    assert.equal(config.vapid.publicKey, publicKey);
    assert.equal(config.vapid.privateKey, privateKey);
  });
});
