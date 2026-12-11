export const UNIVERSE = [
  ['AAPL', 'Apple', 'stock'], ['MSFT', 'Microsoft', 'stock'], ['NVDA', 'NVIDIA', 'stock'],
  ['AMZN', 'Amazon', 'stock'], ['GOOGL', 'Alphabet', 'stock'], ['META', 'Meta', 'stock'],
  ['TSLA', 'Tesla', 'stock'], ['AVGO', 'Broadcom', 'stock'], ['JPM', 'JPMorgan', 'stock'],
  ['V', 'Visa', 'stock'], ['WMT', 'Walmart', 'stock'], ['XOM', 'Exxon Mobil', 'stock'],
  ['VOO', 'Vanguard S&P 500', 'etf', 'EE. UU. · S&P 500', 0.03],
  ['VT', 'Vanguard Total World', 'etf', 'Acciones globales', 0.06],
  ['VTI', 'Vanguard Total Stock Market', 'etf', 'Mercado total de EE. UU.', 0.03],
  ['VXUS', 'Vanguard Total International', 'etf', 'Acciones fuera de EE. UU.', 0.05],
  ['QQQ', 'Invesco QQQ', 'etf'], ['SCHD', 'Schwab U.S. Dividend Equity', 'etf'],
  ['IWM', 'iShares Russell 2000', 'etf'], ['SPY', 'SPDR S&P 500', 'etf']
].map(([symbol, name, type, exposure, expense]) => ({ symbol, name, type, exposure, expense }));

export const symbolPattern = /^(?=.{1,16}$)[A-Z0-9][A-Z0-9.+=^-]*$/;
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', dateStyle: 'short' });
export const marketDay = (now = new Date()) => calendar.format(now);
export const shiftDay = (day, offset) => {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

export function marketRows(assets, points, period, asOf) {
  const bySymbol = new Map();
  for (const point of points) {
    if (!bySymbol.has(point.symbol)) bySymbol.set(point.symbol, []);
    bySymbol.get(point.symbol).push(point);
  }
  const pairs = new Map();
  for (const source of ['close', 'snapshot']) {
    const dates = [...new Set(points.filter(point => point.source === source).map(point => point.day))].sort();
    const latest = dates.at(-1);
    if (!latest || latest < shiftDay(asOf, -7)) continue;
    const target = shiftDay(latest, -period);
    const previous = period === 1 ? dates.at(-2) : dates.findLast(day => day <= target);
    if (previous && previous >= shiftDay(target, period === 1 ? -4 : -5)) pairs.set(source, [previous, latest]);
  }
  return assets.map(asset => {
    const series = bySymbol.get(asset.symbol) ?? [];
    for (const [source, [from, to]] of pairs) {
      const previous = series.find(point => point.source === source && point.day === from);
      const latest = series.find(point => point.source === source && point.day === to);
      if (previous && latest) {
        return { ...asset, price: latest.price, date: latest.day, source, baseline: previous.day,
          change: (latest.price / previous.price - 1) * 100 };
      }
    }
    const observed = series.findLast(point => point.source === 'snapshot') ?? series.at(-1);
    return { ...asset, price: observed?.price ?? null, date: observed?.day, change: null };
  });
}

export function portfolio(checking, holdings, prices, rates, capturedAt) {
  const positions = [];
  let cash = 0;
  for (const item of holdings) {
    const symbol = String(item.symbol);
    const shares = Number(item.shares);
    if (!Number.isFinite(shares)) continue;
    if (symbol === 'USD') { cash += shares; continue; }
    const price = prices[symbol] ?? null;
    positions.push({ symbol, shares, price, value: price === null ? null : shares * price });
  }
  positions.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const pricedValue = cash + positions.reduce((total, row) => total + (row.value ?? 0), 0);
  const complete = positions.every(row => row.value !== null);
  const checkingUsd = checking.every(row => Number.isFinite(rates[row.currency]))
    ? checking.reduce((sum, row) => sum + Number(row.balance) * rates[row.currency], 0) : null;
  return { checking, checkingUsd, rates, cash, pricedValue, complete, capturedAt,
    positions: positions.map(row => ({ ...row, weight: complete && pricedValue && row.value !== null ? row.value / pricedValue : null })) };
}

const DEPOSIT = /DEPOSIT|INCOMING|RECEIVE/;
const WITHDRAW = /WITHDRAWAL|OUTGOING|PAYMENT|CARD_PURCHASE/;
export function categoryOf(row) {
  const type = String(row.type ?? '').toUpperCase();
  if (/INVESTMENT|INTERNAL/.test(type)) return 'Transferencia interna';
  if (type === 'TRADE' || /STOCK|ETF/.test(type)) return 'Inversión';
  if (/FEE/.test(type)) return 'Comisiones';
  if (DEPOSIT.test(type)) return 'Ingreso';
  if (WITHDRAW.test(type)) return 'Gasto';
  return 'Sin categoría';
}

export function monthlyReport(rows, labels) {
  const totals = {};
  const categories = {};
  const internal = {};
  for (const row of rows) {
    if (row.status !== 'COMPLETED') continue;
    const category = labels.get(row.uuid) ?? categoryOf(row);
    categories[category] = (categories[category] ?? 0) + 1;
    if (category === 'Transferencia interna') {
      const currency = row.source_currency?.code ?? row.dest_currency?.code;
      const amount = Math.abs(Number(row.source_amount ?? row.dest_amount));
      if (currency && row.type === 'DEPOSIT_INVESTMENT' && Number.isFinite(amount)) internal[currency] = (internal[currency] ?? 0) + amount;
      if (currency && row.type === 'WITHDRAWAL_INVESTMENT' && Number.isFinite(amount)) internal[currency] = (internal[currency] ?? 0) - amount;
    }
    if (!['Ingreso', 'Gasto', 'Comisiones'].includes(category)) continue;
    const credit = category === 'Ingreso';
    const currency = credit ? row.dest_currency?.code : row.source_currency?.code;
    const amount = Math.abs(Number(credit ? row.dest_amount : row.source_amount));
    if (!currency || !Number.isFinite(amount)) continue;
    totals[currency] ??= { income: 0, expense: 0 };
    totals[currency][credit ? 'income' : 'expense'] += amount;
  }
  return { totals, categories, internal };
}

const cell = value => {
  let text = String(value ?? '');
  if (/^[\t\r\n]|^\s*[=+\-@]/.test(text) && typeof value !== 'number') text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};
export function csv(rows, labels) {
  return '\uFEFF' + [['Fecha','Tipo','Estado','Origen','Moneda origen','Destino','Moneda destino','Categoría','Comentario'],
    ...rows.map(row => [row.created_at, row.type, row.status, row.source_amount, row.source_currency?.code,
      row.dest_amount, row.dest_currency?.code, labels.get(row.uuid) ?? categoryOf(row), row.comment])]
    .map(row => row.map(cell).join(',')).join('\r\n');
}
