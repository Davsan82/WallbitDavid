import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openStore } from './store.js';
import { decrypt, digest, encrypt, token, verifyPassword } from './security.js';
import { wallbitClient, AppError } from './wallbit.js';
import { categoryOf, csv, marketDay, monthlyReport, symbolPattern } from './insights.js';
import { dataService } from './data.js';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.css', ['app.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/views.js', ['views.js', 'text/javascript; charset=utf-8']]
].map(([url, [file, type]]) => [url, [readFileSync(new URL('../public/' + file, import.meta.url)), type]]));
const categories = new Set(['Sin categoría', 'Ingreso', 'Gasto', 'Comisiones', 'Inversión', 'Transferencia interna']);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const sessionDuration = 60 * 60 * 12;

function json(response, result, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(result));
}

async function body(request, origin) {
  if (request.headers.origin !== origin) throw new AppError(403, 'La solicitud debe venir desde esta aplicación.');
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') throw new AppError(415, 'Se esperaba una solicitud JSON.');
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 8192) throw new AppError(413, 'La solicitud es demasiado grande.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new AppError(400, 'Los datos enviados son inválidos.'); }
}

function ticker(symbol) {
  const value = String(symbol ?? '').toUpperCase().trim();
  if (!symbolPattern.test(value)) throw new AppError(400, 'Selecciona un símbolo válido.');
  return value;
}

function monthRange(month, now) {
  const value = month || marketDay(now).slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new AppError(400, 'Selecciona un mes válido.');
  const end = new Date(value + '-01T12:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  return { month: value, from_date: value + '-01', to_date: end.toISOString().slice(0, 10) };
}

export function createApp({
  email, passwordHash, secret, origin, store, request = fetch, marketToken, clock = () => new Date(), schedule = true
}) {
  if (!email || !/^[\da-f]{32}:[\da-f]{128}$/i.test(passwordHash ?? '') || secret?.length !== 32) {
    throw new Error('Configura APP_EMAIL, APP_PASSWORD_HASH y APP_SECRET con npm run setup.');
  }
  const trustedOrigin = new URL(origin).origin;
  const secure = trustedOrigin.startsWith('https:');
  const wallbit = wallbitClient(request);
  const attempts = new Map();
  const readKey = () => {
    const stored = store.setting('key');
    if (!stored) throw new AppError(409, 'Conecta primero tu clave de Wallbit en Configuración.');
    return decrypt(stored, secret);
  };
  const data = dataService({ store, wallbit, getKey: readKey, marketToken, request, clock });

  let refreshPromise;
  let lastAttempt = 0;
  function synchronize() {
    if (refreshPromise) return refreshPromise;
    if (lastAttempt && Date.now() - lastAttempt < 60000) throw new AppError(429, 'Espera un minuto antes de volver a actualizar.');
    lastAttempt = Date.now();
    refreshPromise = data.refresh().finally(() => { refreshPromise = undefined; });
    return refreshPromise;
  }

  function cookie(id, expire = false) {
    return 'wallbit_session=' + id + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (expire ? 0 : sessionDuration) + (secure ? '; Secure' : '');
  }
  function session(request) {
    const id = /(?:^|;\s*)wallbit_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
    if (!id) return null;
    return store.get('SELECT id FROM sessions WHERE id=? AND expires>?', digest(id), Date.now())?.id ?? null;
  }
  const labels = () => new Map(store.all('SELECT uuid, category FROM labels').map(row => [row.uuid, row.category]));
  async function monthRows(params) {
    const range = monthRange(params.get('month'), clock());
    const rows = [];
    let pages = 1;
    let count = null;
    const key = readKey();
    for (let page = 1; page <= Math.min(pages, 25); page++) {
      const result = await wallbit.transactions(key, { from_date: range.from_date, to_date: range.to_date, page, limit: 50 });
      if (!Array.isArray(result?.data)) throw new AppError(502, 'Wallbit no devolvió el historial esperado.');
      pages = Number.isSafeInteger(result.pages) ? result.pages : 1;
      count = result.count ?? count;
      rows.push(...result.data);
    }
    return { ...range, rows, partial: pages > 25, count };
  }

  async function route(request, response) {
    const url = new URL(request.url, trustedOrigin);
    const { pathname, searchParams } = url;
    const method = request.method;
    if (method === 'GET' && files.has(pathname)) {
      const [contents, type] = files.get(pathname);
      response.writeHead(200, { 'Content-Type': type });
      return response.end(contents);
    }
    if (!pathname.startsWith('/api/')) throw new AppError(404, 'Página no encontrada.');
    const id = session(request);
    if (method === 'GET' && pathname === '/api/session') {
      return json(response, { signedIn: Boolean(id), connected: Boolean(id && store.setting('key')), email: id ? email : undefined });
    }
    if (method === 'POST' && pathname === '/api/login') {
      const input = await body(request, trustedOrigin);
      const ip = request.socket.remoteAddress;
      const now = Date.now();
      for (const [name, entry] of attempts) if (now - entry.started > 600000) attempts.delete(name);
      const limit = attempts.get(ip) ?? { started: now, count: 0 };
      if (limit.count >= 8 || attempts.size > 1000) throw new AppError(429, 'Demasiados intentos. Vuelve a probar en unos minutos.');
      limit.count += 1;
      attempts.set(ip, limit);
      const valid = typeof input.password === 'string' && input.password.length <= 256 &&
        await verifyPassword(input.password, passwordHash);
      if (!valid || String(input.email ?? '').trim().toLowerCase() !== email) throw new AppError(401, 'El correo o la contraseña son incorrectos.');
      attempts.delete(ip);
      const sid = token();
      if (id) store.run('DELETE FROM sessions WHERE id=?', id);
      store.run('DELETE FROM sessions WHERE expires <= ?', now);
      store.run('INSERT INTO sessions VALUES(?, ?)', digest(sid), now + sessionDuration * 1000);
      response.setHeader('Set-Cookie', cookie(sid));
      return json(response, { signedIn: true, connected: Boolean(store.setting('key')), email });
    }
    if (!id) throw new AppError(401, 'Inicia sesión para continuar.');
    if (method === 'POST' && pathname === '/api/logout') {
      await body(request, trustedOrigin);
      store.run('DELETE FROM sessions WHERE id=?', id);
      response.setHeader('Set-Cookie', cookie('', true));
      return json(response, { signedIn: false });
    }
    if (method === 'POST' && pathname === '/api/connection') {
      const input = await body(request, trustedOrigin);
      const key = typeof input.key === 'string' ? input.key.trim() : '';
      if (!/^[\x21-\x7e]{12,256}$/.test(key)) throw new AppError(400, 'Pega una clave válida de Wallbit.');
      const checking = await wallbit.checking(key);
      if (!Array.isArray(checking)) throw new AppError(502, 'Wallbit no devolvió un saldo válido.');
      store.atomic(() => {
        if (store.setting('key') && readKey() !== key) {
          store.run('DELETE FROM snapshots');
          store.run('DELETE FROM labels');
          store.run("DELETE FROM settings WHERE name='lastSync'");
        }
        store.save('key', encrypt(key, secret));
      });
      lastAttempt = 0;
      return json(response, { connected: true });
    }
    if (method === 'DELETE' && pathname === '/api/connection') {
      await body(request, trustedOrigin);
      store.atomic(() => {
        store.run("DELETE FROM settings WHERE name IN ('key', 'lastSync')");
        store.run('DELETE FROM snapshots');
        store.run('DELETE FROM labels');
      });
      return json(response, { connected: false });
    }
    if (method === 'POST' && pathname === '/api/sync') {
      await body(request, trustedOrigin);
      readKey();
      const result = await synchronize();
      return json(response, { synchronized: Boolean(result) });
    }
    if (method === 'GET' && pathname === '/api/dashboard') return json(response, data.dashboard());
    if (method === 'GET' && pathname === '/api/markets') {
      const period = Number(searchParams.get('period') ?? 1);
      if (![1, 7, 30].includes(period)) throw new AppError(400, 'Período inválido.');
      return json(response, data.market(period));
    }
    if (method === 'GET' && pathname === '/api/assets') {
      const term = (searchParams.get('q') ?? '').trim().slice(0, 60);
      if (term.length < 2) return json(response, []);
      const rows = await wallbit.assets(readKey(), term);
      return json(response, Array.isArray(rows) ? rows.map(({ symbol, name, price }) => ({ symbol, name, price })) : []);
    }
    if (method === 'GET' && pathname === '/api/asset') {
      const symbol = ticker(searchParams.get('symbol'));
      const asset = await wallbit.asset(readKey(), symbol);
      return json(response, { symbol, name: asset?.name, price: asset?.price, chart: data.prices(symbol) });
    }
    if (method === 'GET' && pathname === '/api/fees') {
      const fees = await wallbit.fees(readKey());
      const percentage = Number(fees?.percentage_fee);
      const fixed = Number(fees?.fixed_fee_usd);
      const valid = fees?.percentage_fee != null && fees?.fixed_fee_usd != null && Number.isFinite(percentage) && Number.isFinite(fixed);
      return json(response, valid ? { percentage, fixed } : null);
    }
    if (method === 'GET' && pathname === '/api/watch') return json(response, data.watch());
    if (method === 'POST' && pathname === '/api/watch') {
      const input = await body(request, trustedOrigin);
      const symbol = ticker(input.symbol);
      const price = input.threshold === '' || input.threshold == null ? null : Number(input.threshold);
      if ((price !== null && (!Number.isFinite(price) || price <= 0)) ||
          (price !== null && !['above', 'below'].includes(input.direction))) throw new AppError(400, 'Ingresa un precio objetivo mayor a cero.');
      if (data.watch().length >= 25 && !data.watch().some(row => row.symbol === symbol)) throw new AppError(400, 'Puedes seguir hasta 25 símbolos.');
      await wallbit.asset(readKey(), symbol);
      store.run('INSERT OR REPLACE INTO watch VALUES(?, ?, ?, ?, NULL)', symbol, price, price === null ? null : input.direction,
        typeof input.note === 'string' ? input.note.trim().slice(0, 200) : '');
      return json(response, data.watch());
    }
    if (method === 'DELETE' && pathname === '/api/watch') {
      const input = await body(request, trustedOrigin);
      store.run('DELETE FROM watch WHERE symbol=?', ticker(input.symbol));
      return json(response, data.watch());
    }
    if (method === 'POST' && pathname === '/api/label') {
      const input = await body(request, trustedOrigin);
      if (!/^[a-f0-9-]{36}$/i.test(String(input.uuid)) || !categories.has(input.category)) throw new AppError(400, 'Categoría inválida.');
      store.run('INSERT OR REPLACE INTO labels VALUES(?, ?)', input.uuid, input.category);
      return json(response, { saved: true });
    }
    if (method === 'GET' && pathname === '/api/transactions') {
      const params = {};
      for (const name of ['status', 'currency', 'from_date', 'to_date']) {
        const value = searchParams.get(name);
        if (!value) continue;
        if (name.endsWith('_date') ? !datePattern.test(value) : !/^[A-Z0-9_]{2,30}$/.test(value)) throw new AppError(400, 'Filtro inválido.');
        params[name] = value;
      }
      const page = Number(searchParams.get('page') || 1);
      if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new AppError(400, 'Número de página inválido.');
      const upstream = await wallbit.transactions(readKey(), { ...params, page, limit: 20 });
      if (!Array.isArray(upstream?.data)) throw new AppError(502, 'Wallbit no devolvió el historial esperado.');
      const userLabels = labels();
      return json(response, { rows: upstream.data.map(row => ({ ...row, category: userLabels.get(row.uuid) ?? categoryOf(row) })),
        page, pages: upstream.pages ?? 0, count: upstream.count ?? upstream.data.length });
    }
    if (method === 'GET' && ['/api/report', '/api/report.csv'].includes(pathname)) {
      const report = await monthRows(searchParams);
      const userLabels = labels();
      if (pathname.endsWith('.csv')) {
        if (report.partial) throw new AppError(413, 'El mes excede el límite de exportación de 1.250 movimientos.');
        response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="wallbit-' + report.month + '.csv"' });
        return response.end(csv(report.rows, userLabels));
      }
      return json(response, { month: report.month, displayed: report.rows.length, count: report.count,
        partial: report.partial, ...monthlyReport(report.rows, userLabels) });
    }
    throw new AppError(404, 'Función no encontrada.');
  }

  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
    if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    route(request, response).catch(error => {
      if (response.headersSent || response.destroyed) return response.destroy();
      const known = error instanceof AppError;
      if (!known) console.error('Error interno en el servidor:', error?.constructor?.name);
      json(response, { error: known ? error.message : 'La app encontró un error. Intenta de nuevo.' }, known ? error.status : 500);
    });
  });
  if (schedule) {
    let marketRunning = false;
    const timer = setInterval(() => {
      if (!store.setting('key')) return;
      if (!marketRunning && marketToken) {
        marketRunning = true;
        data.marketHistory().catch(() => {}).finally(() => { marketRunning = false; });
      }
      if (clock() - new Date(store.setting('lastSync') ?? 0) > 20 * 60000 && Date.now() - lastAttempt > 20 * 60000) {
        synchronize().catch(() => {});
      }
    }, 60 * 1000);
    timer.unref();
    server.once('close', () => clearInterval(timer));
  }
  return server;
}

function main() {
  const env = process.env;
  const host = env.HOST ?? '127.0.0.1';
  const port = Number(env.PORT ?? 3000);
  const origin = env.APP_ORIGIN ?? ('http://' + (host === '::1' ? '[::1]' : host) + ':' + port);
  if (!['127.0.0.1', '::1', 'localhost'].includes(host) && !origin.startsWith('https:')) {
    throw new Error('Configura APP_ORIGIN con HTTPS para exponer el servidor fuera de localhost.');
  }
  const server = createApp({ email: env.APP_EMAIL?.trim().toLowerCase(), passwordHash: env.APP_PASSWORD_HASH,
    secret: /^[a-f0-9]{64}$/i.test(env.APP_SECRET ?? '') ? Buffer.from(env.APP_SECRET, 'hex') : null,
    origin, store: openStore(env.DB_PATH ?? 'data/wallbit.sqlite'), marketToken: env.MASSIVE_API_KEY });
  server.listen(port, host, () => console.log('Wallbit David disponible en ' + origin));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
