export const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
export const number = (value, digits = 2) => value === null || value === undefined || !Number.isFinite(Number(value))
  ? '—' : new Intl.NumberFormat('es-PE', { maximumFractionDigits: digits }).format(Number(value));
export const money = (value, currency = 'USD') => value === null || value === undefined ? '—' : esc(currency) + ' ' + number(value);
export const signed = (value, suffix = '%') => value == null ? '—' : (value > 0 ? '+' : '') + number(value) + suffix;
export const trend = value => value === null || value === undefined || value === 0 ? 'muted' : value > 0 ? 'gain' : 'loss';
export const date = value => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', ...(String(value).length === 10 ? { timeZone: 'UTC' } : { timeStyle: 'short' }) }).format(new Date(value))
  : 'Sin datos';
export const headings = {
  resumen: ['Resumen', 'Saldos, inversiones y evolución de tu cuenta.'],
  movimientos: ['Movimientos', 'Consulta, filtra y organiza tus transacciones.'],
  portafolio: ['Portafolio', 'Composición, valor estimado e impacto de los precios.'],
  mercados: ['Mercados', 'Subidas, caídas y activos para comparar.'],
  seguimiento: ['Seguimiento', 'Tus activos favoritos y alertas de precio.'],
  reportes: ['Reportes', 'Cierre mensual y exportación de los movimientos.'],
  configuracion: ['Configuración', 'Gestiona el acceso de lectura a tu cuenta Wallbit.']
};
export const icons = {
  resumen: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  movimientos: '<path d="M3 8h18m-5-5 5 5-5 5M21 17H3m5-5-5 5 5 5"/>',
  portafolio: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 12h18m-11 0v3h4v-3"/>',
  mercados: '<path d="M3 3v17h18M6 15l4-5 4 2 6-7"/>',
  seguimiento: '<path d="M12 20h1m-6-4H4l2-3V9a6 6 0 1 1 12 0v4l2 3h-3"/>',
  reportes: '<path d="M6 3h9l4 4v14H5V3Zm8 0v5h5M8 12h8m-8 4h8"/>',
  configuracion: '<circle cx="12" cy="12" r="3"/><path d="M9 4l1-2h4l1 2 3 2 2 1 2 4-2 2v3l-2 2-3 1-1 2h-4l-1-2-3-1-2-2v-3l-2-2 2-4 2-1z"/>'
};
export const icon = key => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[key] + '</svg>';
export const header = key => '<div class="page-head"><h1>' + headings[key][0] + '</h1><p>' + headings[key][1] + '</p></div>';
export const empty = (title, description) => '<div class="empty"><h3>' + esc(title) + '</h3><p>' + esc(description) + '</p></div>';
export const heading = (title, description) => '<div class="section-head"><div><h2>' + esc(title) + '</h2>' +
  (description ? '<p>' + esc(description) + '</p>' : '') + '</div></div>';
export const connectBanner = () => '<section class="card banner"><div><h2>Conecta tu cuenta Wallbit</h2><p>Agrega tu clave de solo lectura para cargar tus saldos, activos y movimientos.</p></div><a class="primary button-link" href="#configuracion">Conectar Wallbit</a></section>';

const table = (titles, rows) => '<div class="table-wrap"><table><thead><tr>' +
  titles.map(title => '<th scope="col">' + esc(title) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
const metric = (label, value, note) => '<section class="card metric"><div class="metric-label">' + esc(label) + '</div><div class="metric-value num">' + value +
  '</div><p class="metric-note">' + esc(note) + '</p></section>';
const assetName = (symbol, name) => '<div class="asset-symbol"><span class="asset-badge">' + esc(symbol?.[0]) +
  '</span><div><div class="table-title">' + esc(symbol) + '</div>' + (name ? '<div class="detail">' + esc(name) + '</div>' : '') + '</div></div>';

export function chart(rows, series, xKey = 'day') {
  const populated = rows.filter(row => series.some(s => typeof row[s.key] === 'number' && Number.isFinite(row[s.key])));
  if (populated.length < 2) return empty('El historial todavía es corto', 'El gráfico aparecerá cuando haya datos en dos fechas distintas.');
  const values = populated.flatMap(row => series.map(s => row[s.key]).filter(v => typeof v === 'number' && Number.isFinite(v)));
  const low = Math.min(...values), high = Math.max(...values);
  const paths = series.map(s => {
    let penDown = false;
    const path = populated.flatMap((row, i) => {
      if (!Number.isFinite(row[s.key])) { penDown = false; return []; }
      const x = 4 + i / (populated.length - 1) * 492;
      const y = high === low ? 65 : 124 - (row[s.key] - low) / (high - low) * 116;
      const start = penDown ? 'L' : 'M';
      penDown = true;
      return [start + x.toFixed(2) + ' ' + y.toFixed(2)];
    }).join(' ');
    return '<path d="' + path + '" fill="none" stroke="' + s.color + '" stroke-width="2.8" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>';
  });
  return '<div class="chart"><svg role="img" aria-label="Evolución entre ' + esc(date(populated[0][xKey])) + ' y ' +
    esc(date(populated.at(-1)[xKey])) + '" viewBox="0 0 500 132" preserveAspectRatio="none">' + paths.join('') +
    '</svg></div><div class="chart-labels"><span>' + esc(date(populated[0][xKey])) + '</span><span>' +
    esc(date(populated.at(-1)[xKey])) + '</span></div><div class="legend">' +
    series.map((s, i) => '<span><i class="' + (i ? 'blue' : '') + '"></i>' + esc(s.label) + '</span>').join('') + '</div>';
}

export function overview(data, connected) {
  const current = data?.current;
  const balances = current?.checking ?? [];
  const positions = current?.positions ?? [];
  return '<div class="stack">' + (!connected ? connectBanner() : !current ? '<section class="card banner"><div><h2>Wallbit está conectado</h2><p>Actualiza para cargar la primera lectura.</p></div><button class="primary" data-action="sync">Actualizar saldos</button></section>' : '') +
    '<div class="grid three">' +
    metric('Efectivo disponible', money(current?.checkingUsd), current?.checkingUsd === null ? 'Tipo de cambio incompleto' : 'Equivalente USD · cuenta principal') +
    metric('Cuenta de inversión', money(current?.complete ? current.pricedValue : null), current && !current.complete ? 'Faltan precios de algunas posiciones' : 'Efectivo y posiciones al precio consultado') +
    metric('Efectivo para invertir', money(current?.cash), 'En la cuenta de inversión') + '</div>' +
    '<div class="grid two"><section class="card">' + heading('Evolución de saldos', 'Capturas diarias · últimos registros') +
    chart(data?.history ?? [], [{ key:'checkingUsd', label:'Cuenta principal', color:'#76ead0' }, { key:'portfolioUsd', label:'Inversión', color:'#80a9fd' }]) +
    '</section><section class="card">' + heading('Disponible por moneda', data?.lastSync ? 'Actualizado ' + date(data.lastSync) : '') +
    (balances.length ? table(['Moneda','Saldo','Equiv. USD'], balances.map(row => '<tr><td><span class="pill">' + esc(row.currency) + '</span></td><td class="num">' + money(row.balance, row.currency) +
      '</td><td class="num">' + money(Number.isFinite(current.rates[row.currency]) ? row.balance * current.rates[row.currency] : null) + '</td></tr>')) :
    empty('Sin saldos para mostrar', 'Wallbit solo informa saldos positivos.')) +
    '</section></div><section class="card">' + heading('Tus mayores posiciones', 'Ordenadas por valor estimado') +
    (positions.length ? table(['Activo','Cantidad','Valor'], positions.slice(0, 5).map(row => '<tr><td>' + assetName(row.symbol) + '</td><td class="num">' +
    number(row.shares, 8) + '</td><td class="num">' + money(row.value) + '</td></tr>')) : empty('Todavía no hay posiciones', 'Tus inversiones aparecerán aquí después de sincronizar.')) +
    '<a href="#portafolio">Ver portafolio</a></section></div>';
}

export function holdings(data, connected) {
  const current = data.current;
  if (!connected) return connectBanner();
  const positions = current?.positions ?? [];
  return '<div class="stack"><div class="grid three">' +
    metric('Valor estimado', money(current?.complete ? current.pricedValue : null), 'Efectivo y posiciones') +
    metric('Efectivo USD', money(current?.cash), 'Disponible para órdenes en Wallbit') +
    metric('Peso de las tres mayores', current?.complete && positions.length ? number(100 * positions.slice(0, 3).reduce((sum, row) => sum + (row.weight ?? 0), 0)) + '%' : '—', 'Incluye efectivo en el denominador') +
    '</div><section class="card">' + heading('Composición del portafolio', 'El impacto del precio usa la cantidad de la captura anterior.') +
    (positions.length ? table(['Activo','Cantidad','Precio','Valor','Peso','Impacto USD'], positions.map(row => {
      const change = data.changes.find(x => x.symbol === row.symbol)?.priceImpact;
      return '<tr><td>' + assetName(row.symbol) + '</td><td class="num">' + number(row.shares, 8) + '</td><td class="num">' + money(row.price) +
        '</td><td class="num">' + money(row.value) + '</td><td>' + (row.weight != null ? number(row.weight * 100) +
        '%<progress class="progress" max="1" value="' + row.weight + '" aria-label="Peso de ' + esc(row.symbol) + '"></progress>' : '—') +
        '</td><td class="num ' + trend(change) + '">' + signed(change, '') + '</td></tr>';
    })) : empty('Aún no hay posiciones para mostrar', 'Actualiza tu cuenta para ver tus inversiones.')) +
    '</section></div>';
}

const opts = (options, selected) => options.map(([value, name]) => '<option value="' + esc(value) + '"' +
  (value === selected ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
const categoryOptions = ['Sin categoría','Ingreso','Gasto','Comisiones','Inversión','Transferencia interna'].map(s => [s,s]);
export function transactions(result, query) {
  const currency = query.currency ?? '';
  return '<section class="card">' + heading('Filtrar actividad') + '<form id="filters" class="form-grid">' +
    '<label>Moneda <input name="currency" maxlength="8" placeholder="USD, EUR, PEN…" value="' + esc(currency) + '"></label>' +
    '<label>Estado <select name="status">' + opts([['','Todos'],['COMPLETED','Completado'],['PENDING','Pendiente'],['FAILED','Fallido']], query.status ?? '') + '</select></label>' +
    '<label>Desde <input name="from_date" type="date" value="' + esc(query.from_date) + '"></label>' +
    '<label>Hasta <input name="to_date" type="date" value="' + esc(query.to_date) + '"></label><button type="submit" class="secondary">Aplicar filtros</button>' +
    '<button type="button" class="quiet" data-action="clear-filters">Limpiar filtros</button></form>' +
    (result.rows.length ? table(['Fecha','Tipo','Origen','Destino','Estado','Categoría'], result.rows.map(row =>
      '<tr><td>' + esc(date(row.created_at)) + '</td><td><div class="table-title">' + esc(row.type) + '</div>' +
      (row.comment ? '<div class="detail">' + esc(row.comment) + '</div>' : '') + '</td><td class="num">' + money(row.source_amount, row.source_currency?.code ?? '') +
      '</td><td class="num">' + money(row.dest_amount, row.dest_currency?.code ?? '') + '</td><td><span class="pill ' + (row.status === 'COMPLETED' ? 'active' : '') +
      '">' + esc(row.status) + '</span></td><td><select aria-label="Categoría del movimiento" class="select-small" data-label="' + esc(row.uuid) + '">' +
      opts(categoryOptions, row.category) + '</select></td></tr>')) : empty('Sin movimientos para estos filtros', 'Prueba otro rango de fechas o limpia los filtros.')) +
    '<div class="pagination"><button class="secondary" data-action="tx-prev" ' + (result.page > 1 ? '' : 'disabled') +
    '>Anterior</button><span class="muted small">Página ' + number(result.page) + ' de ' + number(result.pages || 1) +
    ' · ' + number(result.count, 0) + ' movimientos</span><button class="secondary" data-action="tx-next" ' + (result.page < result.pages ? '' : 'disabled') +
    '>Siguiente</button></div></section>';
}

const segment = (options, selected, action, label) => '<div class="segment" role="group" aria-label="' + esc(label) + '">' +
  options.map(([id,name]) => '<button data-action="' + action + '" data-value="' + id + '" aria-pressed="' + (id === selected) + '">' + esc(name) + '</button>').join('') + '</div>';

function ranking(title, description, rows, fallback) {
  return '<section class="card rank">' + heading(title, description) + (rows.length ? table(['Activo','Precio','Cambio'], rows.map(row =>
    '<tr><td><button class="quiet" data-action="asset" data-value="' + esc(row.symbol) + '">' + assetName(row.symbol, row.name) + '</button></td>' +
    '<td class="num">' + money(row.price) + '</td><td class="num ' + trend(row.change) + '" title="' + esc(date(row.baseline) + ' a ' + date(row.date)) +
    '">' + signed(row.change) + '</td></tr>')) : empty('Sin datos para este rango', fallback)) + '</section>';
}

export function markets(result, choice, connected) {
  const filtered = result.rows.filter(row => row.type === choice.kind);
  const source = filtered.some(row => row.change != null && row.source === 'close') ? 'close' : 'snapshot';
  const comparable = filtered.filter(row => row.change != null && row.source === source);
  const observed = filtered.filter(row => row.price != null && !comparable.includes(row));
  const comparisonLabel = (source === 'close' ? 'Variación entre cierres' : 'Variación entre capturas · aproximada') +
    (comparable.length ? ' · ' + date(comparable[0].baseline) + ' a ' + date(comparable[0].date) : '');
  const gainers = comparable.filter(row => row.change > 0).sort((a, b) => b.change - a.change).slice(0, 10);
  const losers = comparable.filter(row => row.change < 0).sort((a, b) => a.change - b.change).slice(0, 10);
  const compared = result.rows.filter(row => row.expense !== undefined);
  return '<div class="stack">' + (connected ? '' : connectBanner()) +
    '<section class="card"><div class="section-head"><div><h2>Movimientos de mercado</h2><p>Selección de activos. El ranking usa cierres ajustados cuando está disponible la fuente histórica.</p></div>' +
    '<div class="inline">' + segment([['stock','Acciones'],['etf','ETFs']], choice.kind, 'market-kind', 'Tipo de activo') +
    segment([[1,'1 día'],[7,'7 días'],[30,'30 días']], choice.period, 'period', 'Período') + '</div></div>' +
    '<p class="notice">' + (result.providerConfigured ? 'Los cierres se incorporan en segundo plano.' : 'Sin fuente de cierres configurada. Los rankings aproximados aparecen al guardar lecturas en días distintos.') + '</p></section>' +
    '<div class="grid two">' + ranking('Mayores subidas', comparisonLabel, gainers, 'Se necesitan dos precios comparables y una variación positiva.') +
    ranking('Mayores caídas', comparisonLabel, losers, 'Se necesitan dos precios comparables y una variación negativa.') + '</div>' +
    (observed.length ? '<section class="card">' + heading('Precios observados', 'Lecturas capturadas al sincronizar con Wallbit.') +
      table(['Activo','Precio','Fecha'], observed.map(row => '<tr><td><button class="quiet" data-action="asset" data-value="' + esc(row.symbol) + '">' +
      assetName(row.symbol, row.name) + '</button></td><td>' + money(row.price) + '</td><td>' + esc(date(row.date)) + '</td></tr>')) + '</section>' : '') +
    '<div class="grid two"><section class="card">' + heading('Comparar ETFs', 'Costo anual del fondo y mercado al que da exposición.') +
    table(['ETF','Exposición','Costo anual'], compared.map(row => '<tr><td><button class="quiet" data-action="asset" data-value="' + esc(row.symbol) + '">' +
    esc(row.symbol) + '</button></td><td>' + esc(row.exposure) + '</td><td class="num">' + number(row.expense) + '%</td></tr>')) +
    '<a class="small" href="https://investor.vanguard.com/investment-products/list/etfs" target="_blank" rel="noopener noreferrer">Consultar fichas de Vanguard</a></section>' +
    '<section class="card" id="asset-detail">' + heading('Buscar y simular') +
    (connected ? '<form id="asset-search" class="form-grid"><label class="span-two">Símbolo o empresa <input name="q" placeholder="VT, NVDA, Microsoft…" required minlength="2" maxlength="60"></label><button class="secondary">Buscar</button></form><div id="asset-results"></div>' +
      '<div id="asset-content">' + empty('Selecciona un activo', 'Podrás ver su precio y estimar cuántas acciones compraría un monto en USD.') + '</div>' :
      empty('Wallbit aún no está conectado', 'Conecta una clave de lectura para buscar precios y simular.')) + '</section></div></div>';
}

export function searchResults(rows) {
  return rows.length ? '<ul class="search-results">' + rows.map(row => '<li><button data-action="asset" data-value="' + esc(row.symbol) + '">' +
    '<b>' + esc(row.symbol) + '</b> · ' + esc(row.name) + '</button></li>').join('') + '</ul>' :
    '<p class="notice">No se encontraron resultados.</p>';
}

export function assetDetail(asset) {
  const close = asset.chart.filter(row => row.source === 'close');
  const series = close.length >= 2 ? close : asset.chart.filter(row => row.source === 'snapshot');
  return '<div class="divider"><div class="section-head"><div><h3>' + esc(asset.symbol) + ' · ' + esc(asset.name) +
    '</h3><p>Precio observado ' + money(asset.price) + '</p></div><button class="secondary" data-action="follow" data-value="' + esc(asset.symbol) + '">Seguir</button></div>' +
    chart(series, [{ key:'price', label:close.length >= 2 ? 'Cierres ajustados' : 'Precios observados', color:'#76ead0' }]) +
    '<form id="simulator" class="form-grid divider"><label class="span-two">Monto en USD <input name="amount" type="number" min="1" max="1000000" step="0.01" value="3" required></label>' +
    '<button class="secondary">Estimar</button></form><div id="sim-result"></div><a class="small" href="https://news.google.com/search?q=' +
    encodeURIComponent(asset.symbol) + '" target="_blank" rel="noopener noreferrer">Buscar noticias del activo</a></div>';
}

export function watch(rows, connected, symbol) {
  return '<div class="stack">' + (connected ? '' : connectBanner()) + '<section class="card">' + heading('Seguir un activo', 'Las alertas aparecen aquí tras cada actualización.') +
    (connected ? '<form id="watch-form" class="form-grid">' +
      '<label>Símbolo <input name="symbol" placeholder="Por ejemplo, VOO" maxlength="16" required value="' + esc(symbol) + '"></label>' +
      '<label>Precio objetivo en USD <input name="threshold" type="number" min="0.0001" step="any" placeholder="Opcional"></label>' +
      '<label>Condición <select name="direction"><option value="above">Si sube a</option><option value="below">Si baja a</option></select></label>' +
      '<label>Nota <input name="note" placeholder="¿Por qué lo sigues?" maxlength="200"></label><button class="primary">Guardar activo</button></form>' : '') +
    (rows.length ? table(['Activo','Precio observado','Alerta','Nota',''], rows.map(row =>
      '<tr><td>' + assetName(row.symbol) + '</td><td class="num">' + money(row.latest?.price) +
      (row.latest ? '<div class="detail">' + esc(date(row.latest.day)) + '</div>' : '') + '</td><td>' +
      (row.triggered ? '<span class="pill active">Activada</span><div class="detail">' + esc(date(row.triggered)) + '</div>' :
      row.threshold != null ? (row.direction === 'above' ? 'Sube a ' : 'Baja a ') + money(row.threshold) : 'Sin alerta') +
      '</td><td class="break">' + esc(row.note) + '</td><td><button class="quiet" data-action="unfollow" data-value="' + esc(row.symbol) + '">Quitar</button></td></tr>')) :
      empty('Tu lista está vacía', 'Agrega una acción o un ETF para seguir sus movimientos.')) + '</section></div>';
}

export function report(result, month) {
  const totals = Object.entries(result?.totals ?? {});
  const stats = Object.entries(result?.categories ?? {}).sort((a, b) => b[1] - a[1]);
  const internal = Object.entries(result?.internal ?? {});
  return '<div class="stack"><section class="card">' + heading('Período del reporte') +
    '<form id="report-form" class="form-grid"><label>Mes <input name="month" type="month" value="' + esc(month) +
    '" required></label><button class="primary">Generar reporte</button>' +
    (result && !result.partial ? '<a class="secondary button-link" href="/api/report.csv?month=' + encodeURIComponent(result.month) + '">Descargar CSV</a>' : '') +
    '</form>' + (result?.partial ? '<p class="error">El mes supera el límite de 1.250 movimientos. El resumen es parcial.</p>' : '') +
    (!result ? '<p class="notice">El reporte usa movimientos completados y conserva los importes por moneda.</p>' : '<p class="notice">' +
    number(result.displayed, 0) + ' movimientos leídos · Los totales se calculan según las categorías del historial.</p>') + '</section>' +
    (result ? '<div class="grid two"><section class="card">' + heading('Ingresos y gastos') +
    (totals.length ? table(['Moneda','Ingresos','Gastos','Neto'], totals.map(([currency, data]) => '<tr><td>' + esc(currency) + '</td><td>' +
      money(data.income, currency) + '</td><td>' + money(data.expense, currency) + '</td><td class="' + trend(data.income-data.expense) + '">' +
      money(data.income-data.expense, currency) + '</td></tr>')) : empty('Sin ingresos o gastos categorizados', 'Puedes ajustar sus etiquetas desde Movimientos.')) +
    '</section><section class="card">' + heading('Actividad por categoría') + (stats.length ? table(['Categoría','Movimientos'], stats.map(([k,n]) =>
    '<tr><td>' + esc(k) + '</td><td>' + number(n,0) + '</td></tr>')) : empty('Sin actividad', 'El mes no contiene movimientos completados.')) +
    (internal.length ? '<div class="divider"><h3>Aportes netos a inversión identificados</h3><p>' +
    internal.map(([currency, value]) => money(value, currency)).join(' · ') + '</p></div>' : '') + '</section></div>' : '') + '</div>';
}

export function settings(connected) {
  return '<div class="stack"><section class="card">' + heading('Conexión de Wallbit') +
    '<span class="pill ' + (connected ? 'active' : '') + '">' + (connected ? 'Conectado' : 'Sin conexión') + '</span>' +
    '<p class="notice divider">Usa una clave con permiso <b>read</b>. La clave se cifra en el servidor y solo se usa para consultar Wallbit.</p>' +
    '<form id="key-form" class="form-column divider"><label>Clave API de Wallbit <input type="password" name="key" autocomplete="off" placeholder="Pega la clave aquí" required></label>' +
    '<button type="submit" class="primary">' + (connected ? 'Reemplazar clave' : 'Conectar cuenta') + '</button></form>' +
    (connected ? '<div class="divider"><h3>Desconectar cuenta</h3><p class="notice">Elimina la clave, tus capturas de saldos y las categorías de movimientos guardadas aquí.</p>' +
    '<button class="danger-button" data-action="disconnect">Desconectar</button></div>' : '') +
    '</section><section class="card">' + heading('Datos de mercado') +
    '<p class="notice">Los precios observados se guardan al sincronizar. La configuración del servidor puede añadir una fuente de cierres diarios para los rankings de 1, 7 y 30 días.</p></section></div>';
}
