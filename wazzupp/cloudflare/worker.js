// Step 1 test only: does password hashing fit on the Workers free plan? Not part of the app.
// Hashes a fixed dummy string (no user input) and writes one row to a test D1 database.
const enc = new TextEncoder();

async function pbkdf2(input, salt) {
  const key = await crypto.subtle.importKey('raw', input, 'PBKDF2', false, ['deriveBits']);
  // 100,000 is the most iterations Workers accepts in one call.
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/') return new Response('Not found', { status: 404 });
    // rounds=1 is 100,000 iterations; rounds=6 chains to 600,000.
    const rounds = url.searchParams.get('rounds') === '6' ? 6 : 1;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    let out = enc.encode('dummy-test-password');
    for (let i = 0; i < rounds; i++) out = await pbkdf2(out, salt);

    await env.DB.prepare('create table if not exists test_runs (id integer primary key, rounds integer, at text)').run();
    await env.DB.prepare("insert into test_runs (rounds, at) values (?, datetime('now'))").bind(rounds).run();
    const row = await env.DB.prepare('select count(*) as n from test_runs').first();
    return Response.json({ ok: true, iterations: rounds * 100_000, rowsInD1: row.n });
  },
};
