import {
  esc, headings, icon, header, empty, connectBanner, overview, holdings, transactions, markets,
  searchResults, assetDetail, watch, report, settings, number, money
} from './views.js';

const $ = selector => document.querySelector(selector);
const main = $('#content');
let session = { signedIn: false, connected: false };
let page = 'resumen';
let generation = 0;
let toastTimeout;
let query = { page: 1 };
let market = { kind: 'stock', period: 1 };
let month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', dateStyle:'short' }).format(new Date()).slice(0, 7);
let monthly = null;
let trackedSymbol = '';
let selectedAsset = null;
let feePromise = null;
let assetGeneration = 0;
let syncing = false;

function notify(message, failure = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.toggle('failure', failure);
  toast.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { toast.hidden = true; }, failure ? 8500 : 4300);
}

async function api(path, { method = 'GET', data } = {}) {
  const response = await fetch('/api/' + path, { method,
    ...(method !== 'GET' ? { headers: {'Content-Type':'application/json'}, body: JSON.stringify(data ?? {}) } : {}) });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null && path !== 'fees') {
    if (response.status === 401 && path !== 'login') {
      session = { signedIn: false, connected: false };
      showSession();
    }
    throw new Error(result?.error ?? 'No se pudo completar la consulta.');
  }
  return result;
}

function showSession() {
  $('#boot').hidden = true;
  $('#login').hidden = session.signedIn;
  $('#shell').hidden = !session.signedIn;
  if (!session.signedIn) return;
  $('#identity').textContent = session.email ?? '';
  paintStatus();
}

function paintStatus() {
  $('#connection-status').textContent = session.connected ? 'Wallbit conectado' : 'Wallbit sin conectar';
  $('#connection-status').classList.toggle('on', session.connected);
  $('#sync').disabled = !session.connected || syncing;
  $('#sync').textContent = syncing ? 'Actualizando…' : 'Actualizar';
}

function setNavigation() {
  $('#nav').innerHTML = Object.entries(headings).map(([key, [label]]) =>
    '<a class="nav-link" href="#' + key + '"' + (key === page ? ' aria-current="page"' : '') + '>' + icon(key) + '<span>' + label + '</span></a>').join('');
  $('#crumb').textContent = headings[page][0];
  document.title = headings[page][0] + ' · Wallbit David';
}

async function render({ keep = false } = {}) {
  if (!session.signedIn) return;
  const version = ++generation;
  const newPage = location.hash.slice(1);
  page = Object.hasOwn(headings, newPage) ? newPage : 'resumen';
  if (!keep) assetGeneration++;
  setNavigation();
  if (!keep) {
    main.innerHTML = header(page) + '<section class="card">' + empty('Cargando…', 'Preparando esta vista.') + '</section>';
  }
  try {
    let html;
    switch (page) {
      case 'resumen':
        html = overview(await api('dashboard'), session.connected);
        break;
      case 'movimientos':
        html = session.connected ? transactions(await api('transactions?' + new URLSearchParams(query)), query) : connectBanner();
        break;
      case 'portafolio':
        html = holdings(await api('dashboard'), session.connected);
        break;
      case 'mercados':
        html = markets(await api('markets?period=' + market.period), market, session.connected);
        break;
      case 'seguimiento':
        html = watch(await api('watch'), session.connected, trackedSymbol);
        break;
      case 'reportes':
        html = session.connected ? report(monthly, month) : connectBanner();
        break;
      case 'configuracion':
        html = settings(session.connected);
        break;
    }
    if (version !== generation || !session.signedIn) return;
    main.innerHTML = header(page) + html;
  } catch (error) {
    if (version === generation && session.signedIn) {
      main.innerHTML = header(page) + '<section class="card"><p role="alert" class="error">' +
        esc(error.message) + '</p><button class="secondary" data-action="reload">Volver a intentar</button></section>';
    }
  }
}

async function sync() {
  if (!session.connected || syncing) return;
  syncing = true;
  paintStatus();
  try {
    const result = await api('sync', { method: 'POST' });
    if (result.synchronized) notify('Datos de Wallbit actualizados.');
    await render({ keep: true });
  } catch (error) {
    notify(error.message, true);
  } finally {
    syncing = false;
    paintStatus();
  }
}

async function selectAsset(symbol) {
  if (!session.connected || page !== 'mercados') {
    notify('Conecta Wallbit para abrir la ficha.', true);
    return;
  }
  const seq = ++assetGeneration;
  const section = $('#asset-content');
  if (!section) return;
  section.innerHTML = '<p class="notice" role="status">Cargando ' + esc(symbol) + '…</p>';
  $('#asset-detail')?.scrollIntoView({ block:'nearest' });
  try {
    const asset = await api('asset?symbol=' + encodeURIComponent(symbol));
    if (seq !== assetGeneration || !section.isConnected) return;
    selectedAsset = asset;
    section.innerHTML = assetDetail(asset);
  } catch (error) {
    if (seq === assetGeneration && section.isConnected) section.innerHTML = '<p class="error" role="alert">' + esc(error.message) + '</p>';
  }
}

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const field = form.querySelector('.form-error');
  const button = form.querySelector('button');
  field.textContent = '';
  button.disabled = true;
  try {
    session = await api('login', { method:'POST', data:Object.fromEntries(new FormData(form)) });
    form.reset();
    showSession();
    if (!session.connected) location.hash = 'configuracion';
    await render();
  } catch (error) { field.textContent = error.message; }
  finally { button.disabled = false; }
});

$('#logout').addEventListener('click', async () => {
  try {
    await api('logout', { method:'POST' });
    session = { signedIn: false, connected: false };
    ++generation;
    monthly = null;
    feePromise = null;
    selectedAsset = null;
    $('#content').replaceChildren();
    showSession();
    $('#login-form input').focus();
  } catch (error) { notify(error.message, true); }
});

$('#sync').addEventListener('click', sync);
window.addEventListener('hashchange', () => {
  if (!session.signedIn) return;
  render().then(() => main.focus({ preventScroll: true }));
  window.scrollTo(0, 0);
});

main.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const { action, value } = button.dataset;
  try {
    if (action === 'sync') await sync();
    if (action === 'reload') await render();
    if (action === 'tx-prev' || action === 'tx-next' || action === 'clear-filters') {
      if (action === 'clear-filters') query = { page: 1 };
      else query.page += action === 'tx-next' ? 1 : -1;
      await render({ keep:true });
    }
    if (action === 'market-kind' || action === 'period') {
      if (action === 'market-kind') market.kind = value;
      else market.period = Number(value);
      await render({ keep:true });
      main.querySelector('button[data-action="' + action + '"][aria-pressed="true"]')?.focus();
    }
    if (action === 'asset') await selectAsset(value);
    if (action === 'follow') {
      trackedSymbol = value;
      location.hash = 'seguimiento';
    }
    if (action === 'unfollow') {
      button.disabled = true;
      await api('watch', { method:'DELETE', data:{ symbol:value } });
      await render({ keep:true });
      notify('Activo retirado de seguimiento.');
    }
    if (action === 'disconnect' && confirm('¿Desconectar Wallbit y borrar el historial privado guardado en esta app?')) {
      button.disabled = true;
      await api('connection', { method:'DELETE' });
      session.connected = false;
      monthly = null;
      feePromise = null;
      paintStatus();
      await render();
      notify('Cuenta desconectada.');
    }
  } catch (error) {
    button.disabled = false;
    notify(error.message, true);
  }
});

main.addEventListener('change', async event => {
  const field = event.target;
  if (!field.matches('select[data-label]')) return;
  field.disabled = true;
  try {
    await api('label', { method:'POST', data:{ uuid:field.dataset.label, category:field.value } });
    monthly = null;
    notify('Categoría guardada.');
  } catch (error) {
    notify(error.message, true);
    await render({ keep:true });
  } finally { field.disabled = false; }
});

main.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const button = form.querySelector('button[type="submit"], button:not([type])');
  const values = Object.fromEntries(new FormData(form));
  if (button) button.disabled = true;
  try {
    if (form.id === 'key-form') {
      await api('connection', { method:'POST', data:values });
      form.reset();
      session.connected = true;
      feePromise = null;
      monthly = null;
      paintStatus();
      notify('Clave validada. Cargando tus datos.');
      location.hash = 'resumen';
      await sync();
    }
    if (form.id === 'filters') {
      query = { ...values, currency: values.currency.trim().toUpperCase(), page: 1 };
      if (query.from_date && query.to_date && query.from_date > query.to_date) throw new Error('La fecha inicial debe ser anterior a la final.');
      await render({ keep:true });
    }
    if (form.id === 'asset-search') {
      const rows = await api('assets?q=' + encodeURIComponent(values.q));
      if (form.isConnected) $('#asset-results').innerHTML = searchResults(rows);
    }
    if (form.id === 'simulator') {
      const assetAtStart = selectedAsset;
      const amount = Number(values.amount);
      const price = Number(assetAtStart?.price);
      if (!(price > 0) || !Number.isFinite(amount) || amount < 1) throw new Error('Necesitas un precio válido y un monto de al menos 1 USD.');
      feePromise ??= api('fees').catch(() => null);
      const [fee, dashboard] = await Promise.all([feePromise, api('dashboard').catch(() => null)]);
      if (fee === null) feePromise = null;
      if (!form.isConnected || assetAtStart !== selectedAsset) return;
      const commission = fee ? amount * fee.percentage / 100 + fee.fixed : null;
      const current = dashboard?.current;
      const position = current?.positions.find(row => row.symbol === assetAtStart.symbol);
      const totalAfter = current?.pricedValue + Math.max(0, amount + (commission ?? 0) - current?.cash) - (commission ?? 0);
      const weight = current?.complete && commission !== null && totalAfter > 0 ? (amount + (position?.value ?? 0)) / totalAfter * 100 : null;
      $('#sim-result').innerHTML = '<div class="result-box"><p><strong>' + number(amount / price, 8) + ' participaciones estimadas</strong></p><p class="notice">' +
        (commission === null ? 'Sin comisión verificada para esta clave.' : 'Comisión estimada: ' + money(commission) + ' · Total: ' + money(amount + commission)) +
        '</p>' + (weight === null ? '' : '<p class="notice">Peso aproximado de este activo tras la compra: ' + number(weight) + '%.</p>') +
        '<p class="notice">Estimación informativa. El precio puede cambiar antes de una compra.</p></div>';
    }
    if (form.id === 'watch-form') {
      await api('watch', { method:'POST', data:values });
      trackedSymbol = '';
      await render({ keep:true });
      notify('Seguimiento guardado.');
    }
    if (form.id === 'report-form') {
      const result = await api('report?month=' + encodeURIComponent(values.month));
      if (!form.isConnected) return;
      month = values.month;
      monthly = result;
      await render({ keep:true });
    }
  } catch (error) {
    if (form.id === 'key-form') form.querySelector('input[name="key"]').value = '';
    notify(error.message, true);
  } finally { if (button) button.disabled = false; }
});

try {
  session = await api('session');
  showSession();
  if (session.signedIn) await render();
} catch (error) {
  showSession();
  notify(error.message, true);
}
