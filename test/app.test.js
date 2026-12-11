import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/server.js';
import { openStore } from '../src/store.js';
import { hashPassword } from '../src/security.js';
import { marketRows, portfolio, monthlyReport } from '../src/insights.js';

test('login, encrypted connection, reads, upstream failures, labels, watch and export', async () => {
  const ids = ['570e8400-e29b-41d4-a716-446655440000'];
  const fixture = 'synthetic-test-key';
  const methods = [];
  const store = openStore(':memory:');
  const auth = { email: 'test@example.com', password: 'testing-with-a-demo-password' };
  const fake = createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    const path = url.pathname.replace('/api/public/v1', '');
    methods.push([req.method, path]);
    const rows = [{
      uuid: ids[0], type: 'DEPOSIT', status: 'COMPLETED', created_at: '2026-12-05T00:00:00Z',
      source_amount: 3, dest_amount: 3, source_currency: { code:'USD' }, dest_currency: { code:'USD' }, comment:'=FORMULA'
    }];
    if (req.headers['x-api-key'] !== fixture) { res.writeHead(401).end(); return; }
    if (url.searchParams.get('search') === 'rate limit') { res.writeHead(429).end(); return; }
    let payload = null;
    if (path === '/balance/checking') payload = { data:[{ currency:'USD', balance:3 }] };
    if (path === '/balance/stocks') payload = { data:[{ symbol:'USD', shares:2 },{ symbol:'VT', shares:.1 }] };
    if (path.startsWith('/assets/')) payload = { data:{ symbol:path.split('/').at(-1), name:'Demo asset', price:100 } };
    if (path === '/assets') payload = { data:[{symbol:'VT', name:'Demo asset', price:100}], current_page:1, pages:1, count:1 };
    if (path === '/transactions') payload = { data:{ data:rows, pages:1, count:1 } };
    if (path === '/fees') payload = { data:{ percentage_fee:'.4', fixed_fee_usd:0 } };
    res.writeHead(payload ? 200 : 404, { 'Content-Type':'application/json' }).end(JSON.stringify(payload));
  });
  fake.listen(0, '127.0.0.1');
  await once(fake, 'listening');
  const site = createApp({ email:auth.email, passwordHash:await hashPassword(auth.password), secret:Buffer.alloc(32, 42),
    origin:'http://127.0.0.1', store, schedule:false, clock:() => new Date('2026-12-10T20:00:00Z'),
    request:(url, options) => fetch('http://127.0.0.1:' + fake.address().port + url.pathname + url.search, options) });
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  const base = 'http://127.0.0.1:' + site.address().port;
  let cookie;
  const call = async (path, method = 'GET', body, origin = 'http://127.0.0.1') => fetch(base + path, {
    method, headers:{ ...(cookie ? { Cookie:cookie } : {}),
      ...(body !== undefined ? { 'Content-Type':'application/json', Origin:origin } : {}) },
    body:body !== undefined ? JSON.stringify(body) : undefined
  });
  try {
    let r = await call('/');
    assert.equal(r.status, 200);
    assert.match(await r.text(), /Cargando tu panel/);
    assert.equal((await call('/views.js')).status, 200);
    assert.equal((await call('/api/dashboard')).status, 401);
    assert.equal((await call('/api/login', 'POST', auth, 'https://example.com')).status, 403);
    r = await call('/api/login', 'POST', auth);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    cookie = r.headers.get('set-cookie').split(';')[0];
    assert.equal((await r.json()).connected, false);
    assert.equal((await call('/api/connection','POST',{ key:'invalid-test-key' })).status, 422);
    assert.equal((await call('/api/connection','POST',{ key:fixture })).status, 200);
    assert.ok(store.setting('key'));
    assert.equal(store.setting('key').includes(fixture), false);
    assert.equal(JSON.stringify(await (await call('/api/session')).json()).includes(fixture), false);
    assert.equal((await call('/api/watch','POST',{symbol:'VT',threshold:99,direction:'above',note:'Probar'})).status, 200);
    assert.equal((await call('/api/sync','POST',{})).status, 200);
    assert.equal((await call('/api/sync','POST',{})).status, 429);
    const dash = await (await call('/api/dashboard')).json();
    assert.equal(dash.current.checkingUsd, 3);
    assert.equal(dash.current.pricedValue, 12);
    assert.equal((await (await call('/api/watch')).json())[0].triggered, '2026-12-10T20:00:00.000Z');
    assert.equal((await (await call('/api/assets?q=VT')).json())[0].symbol, 'VT');
    assert.equal((await call('/api/assets?q=rate+limit')).status, 429);
    assert.deepEqual(await (await call('/api/fees')).json(), { percentage:.4, fixed:0 });
    assert.equal((await (await call('/api/transactions')).json()).rows[0].category, 'Ingreso');
    assert.equal((await call('/api/label','POST',{uuid:ids[0],category:'Sin categoría'})).status, 200);
    assert.equal((await (await call('/api/report?month=2026-12')).json()).categories['Sin categoría'], 1);
    r = await call('/api/report.csv?month=2026-12');
    assert.match(r.headers.get('content-disposition'), /wallbit-2026-12.csv/);
    assert.match(await r.text(), /"'=FORMULA"/);
    assert.ok(methods.every(([method, path]) => method === 'GET' || method === 'POST' && path === '/fees'));
    assert.equal((await call('/api/connection','DELETE',{})).status, 200);
    assert.equal(store.setting('key'), undefined);
    assert.equal((await (await call('/api/dashboard')).json()).current, null);
    assert.equal((await call('/api/logout','POST',{})).status, 200);
    assert.equal((await call('/api/dashboard')).status, 401);
  } finally {
    await Promise.all([new Promise(done => site.close(done)),new Promise(done => fake.close(done))]);
    store.close();
  }
});

test('rankings prefer comparable closes and identify snapshots as a fallback', () => {
  const result = marketRows([{symbol:'VT'}, {symbol:'VOO'}, {symbol:'QQQ'}], [
    {symbol:'VT',day:'2026-12-07',source:'close',price:100},
    {symbol:'VOO',day:'2026-12-07',source:'snapshot',price:100},
    {symbol:'VT',day:'2026-12-08',source:'close',price:105},
    {symbol:'VOO',day:'2026-12-08',source:'snapshot',price:90},
    {symbol:'QQQ',day:'2026-12-08',source:'close',price:110},
    {symbol:'VOO',day:'2026-12-09',source:'snapshot',price:81},
    {symbol:'VT',day:'2026-12-09',source:'snapshot',price:200}
  ],1,'2026-12-09');
  assert.deepEqual(result.map(row => row.change == null ? null : Math.round(row.change)), [5, -10, null]);
  assert.equal(result[0].source,'close');
  assert.equal(result[1].source,'snapshot');
});

test('a missing rate or quote marks the valuation incomplete', () => {
  const result = portfolio([{currency:'PEN',balance:50}], [{symbol:'VT',shares:1},{symbol:'USD',shares:2}],
    {}, {USD:1}, '2026-12-10T20:00:00Z');
  assert.equal(result.checkingUsd, null);
  assert.equal(result.complete, false);
  assert.equal(result.positions[0].weight, null);
  assert.equal(result.cash, 2);
});

test('monthly reports preserve currencies and exclude pending movements', () => {
  const entry = {uuid:'id',type:'DEPOSIT',dest_amount:12,dest_currency:{code:'EUR'}};
  assert.deepEqual(monthlyReport([{...entry,status:'COMPLETED'},{...entry,status:'PENDING'}],new Map()).totals,
    { EUR:{ income:12, expense:0 } });
});
