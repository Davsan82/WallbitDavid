import { AppError } from './wallbit.js';
import { digest } from './security.js';
import { marketDay, marketRows, portfolio, shiftDay, UNIVERSE, symbolPattern } from './insights.js';

const positive = value => Number(value) > 0 && Number.isFinite(Number(value));
const afterMarket = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' });
const chunks = async (items, worker, size = 4) => {
  const results = [];
  for (let i = 0; i < items.length; i += size) results.push(...await Promise.all(items.slice(i, i + size).map(worker)));
  return results;
};

export function dataService({ store, wallbit, getKey, marketToken, request = fetch, clock = () => new Date() }) {
  const watchRows = () => store.all('SELECT * FROM watch ORDER BY symbol');
  const prices = (symbol, limit = 90) => store.all(
    'SELECT day, price, source FROM quotes WHERE symbol=? ORDER BY day DESC, source LIMIT ?', symbol, limit
  ).reverse();
  const writeQuote = (symbol, day, source, price) => store.run('INSERT OR REPLACE INTO quotes VALUES(?, ?, ?, ?)', symbol, day, source, price);
  const trackedAssets = () => {
    const known = new Set(UNIVERSE.map(row => row.symbol));
    return [...UNIVERSE, ...watchRows().filter(row => !known.has(row.symbol)).map(row => ({ symbol: row.symbol, name: row.symbol, type: 'other' }))];
  };

  async function quotesFromWallbit(key, symbols) {
    const result = await chunks([...new Set(symbols)], async symbol => {
      try {
        const data = await wallbit.asset(key, symbol);
        return [symbol, positive(data?.price) ? Number(data.price) : null];
      } catch { return [symbol, null]; }
    });
    return Object.fromEntries(result);
  }

  function evaluateAlerts(quotes, observedAt) {
    for (const row of watchRows()) {
      const price = quotes[row.symbol];
      if (price == null || row.threshold == null || row.triggered) continue;
      if ((row.direction === 'above' && price >= row.threshold) || (row.direction === 'below' && price <= row.threshold)) {
        store.run('UPDATE watch SET triggered=? WHERE symbol=? AND triggered IS NULL', observedAt, row.symbol);
      }
    }
  }

  async function accountSnapshot(key) {
    const [checking, holdings] = await Promise.all([wallbit.checking(key), wallbit.holdings(key)]);
    if (!Array.isArray(checking) || !Array.isArray(holdings) ||
        checking.some(row => typeof row?.currency !== 'string' || !Number.isFinite(Number(row.balance)))) {
      throw new AppError(502, 'Wallbit devolvió un saldo con un formato inesperado.');
    }
    const symbols = holdings.map(row => String(row?.symbol)).filter(symbol => symbol !== 'USD' && symbolPattern.test(symbol));
    const currencies = [...new Set(checking.map(row => row.currency))].filter(code => code !== 'USD');
    const [positionPrices, rateEntries] = await Promise.all([
      quotesFromWallbit(key, symbols),
      chunks(currencies, async code => {
        try { return [code, await wallbit.rate(key, code, 'USD')]; } catch { return [code, null]; }
      })
    ]);
    return portfolio(checking, holdings.filter(row => row && typeof row.symbol === 'string'), positionPrices,
      { USD: 1, ...Object.fromEntries(rateEntries) }, clock().toISOString());
  }

  async function refresh() {
    const key = getKey();
    const observed = clock();
    const day = marketDay(observed);
    const [snapshot, quoteList] = await Promise.all([accountSnapshot(key), quotesFromWallbit(key, trackedAssets().map(row => row.symbol))]);
    if (key !== getKey()) return null;
    store.atomic(() => {
      store.run('INSERT OR REPLACE INTO snapshots VALUES(?, ?)', day, JSON.stringify(snapshot));
      for (const [symbol, price] of Object.entries(quoteList)) {
        if (price !== null) writeQuote(symbol, day, 'snapshot', price);
      }
      evaluateAlerts(quoteList, observed.toISOString());
      store.save('lastSync', observed.toISOString());
    });
    return snapshot;
  }

  async function marketHistory() {
    if (!marketToken || !store.setting('key')) return;
    const now = clock();
    const today = marketDay(now);
    const latest = shiftDay(today, Number(afterMarket.format(now)) >= 18 ? 0 : -1);
    const latestDates = Array.from({ length: 7 }, (_, i) => shiftDay(latest, -i));
    const referenceDates = [7, 30].flatMap(offset => Array.from({ length: 7 }, (_, i) => shiftDay(latest, -offset + 3 - i)));
    const dates = [...new Set([...latestDates, ...referenceDates])];
    const symbols = new Set(trackedAssets().map(row => row.symbol));
    const universe = digest([...symbols].sort().join(','));
    const date = dates.find(day => ![0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay()) &&
      !store.setting('close:' + day + ':' + universe));
    if (!date) return;
    const endpoint = new URL('/v2/aggs/grouped/locale/us/market/stocks/' + date, 'https://api.massive.com');
    endpoint.searchParams.set('adjusted', 'true');
    const response = await request(endpoint, {
      headers: { Authorization: 'Bearer ' + marketToken, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new AppError(502, 'La fuente de cierres no está disponible.');
    const body = await response.json();
    const matches = (body.results ?? []).filter(row => symbols.has(row.T) && positive(row.c));
    store.atomic(() => {
      for (const row of matches) writeQuote(row.T, date, 'close', Number(row.c));
      store.save('close:' + date + ':' + universe, '1');
    });
  }

  function dashboard() {
    const history = store.all('SELECT day, data FROM snapshots ORDER BY day DESC LIMIT 91').reverse()
      .map(row => ({ day: row.day, ...JSON.parse(row.data) }));
    const current = history.at(-1) ?? null;
    const previous = history.at(-2);
    const changes = current?.positions.map(row => {
      const prior = previous?.positions.find(p => p.symbol === row.symbol);
      return { symbol: row.symbol, priceImpact: prior?.price != null && row.price != null ? (row.price - prior.price) * prior.shares : null };
    }) ?? [];
    return {
      current, changes,
      history: history.map(s => ({ day: s.day, checkingUsd: s.checkingUsd, portfolioUsd: s.complete ? s.pricedValue : null })),
      lastSync: store.setting('lastSync') ?? null
    };
  }

  return {
    refresh, marketHistory, dashboard, prices,
    watch: () => watchRows().map(row => ({ ...row, latest: prices(row.symbol, 7).findLast(p => p.source === 'snapshot') ?? prices(row.symbol, 1).at(-1) ?? null })),
    market(period) {
      const points = store.all('SELECT symbol, day, price, source FROM quotes WHERE day>=? ORDER BY day', shiftDay(marketDay(clock()), -45));
      return { rows: marketRows(trackedAssets(), points, period, marketDay(clock())),
        providerConfigured: Boolean(marketToken), asOf: clock().toISOString() };
    }
  };
}
