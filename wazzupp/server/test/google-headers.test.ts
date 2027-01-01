import { it } from 'node:test';
import assert from 'node:assert/strict';
import './env.ts';
import { config } from '../src/config.ts';
import { buildApp } from '../src/app.ts';

it('sends headers Google sign-in needs, and the strict ones when Google is off', async () => {
  const headers = async (id: string) => {
    (config as any).googleClientId = id; const app = await buildApp();
    try { return (await app.inject({ url: '/healthz' })).headers; } finally { await app.close(); (config as any).googleClientId = ''; }
  };
  const on = await headers('x.apps.googleusercontent.com'); const off = await headers('');
  assert.equal(on['referrer-policy'], 'strict-origin-when-cross-origin'); assert.equal(on['cross-origin-opener-policy'], 'same-origin-allow-popups');
  assert.equal(off['referrer-policy'], 'no-referrer'); assert.equal(off['cross-origin-opener-policy'], 'same-origin');
});
