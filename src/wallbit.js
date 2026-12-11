export const WALLBIT = 'https://api.wallbit.io/api/public/v1';
const root = new URL(WALLBIT);

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function wallbitClient(request = fetch) {
  async function call(key, route, { params, method = 'GET', body } = {}) {
    const url = new URL(root.pathname + route, root.origin);
    for (const [name, value] of Object.entries(params ?? {})) {
      if (value != null && value !== '') url.searchParams.set(name, String(value));
    }
    let response;
    try {
      response = await request(url, {
        method, headers: { 'X-API-Key': key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error', signal: AbortSignal.timeout(12000)
      });
    } catch { throw new AppError(502, 'Wallbit no respondió. Intenta actualizar más tarde.'); }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(422, 'Wallbit rechazó la clave o faltan permisos de lectura.');
    }
    if (response.status === 404) throw new AppError(404, 'Wallbit no encontró el dato solicitado.');
    if (response.status === 429) throw new AppError(429, 'Wallbit alcanzó su límite de consultas. Espera antes de actualizar.');
    if (!response.ok) throw new AppError(502, 'Wallbit no pudo devolver estos datos.');
    try { return await response.json(); } catch { throw new AppError(502, 'Wallbit devolvió una respuesta inesperada.'); }
  }

  return {
    checking: async key => (await call(key, '/balance/checking')).data,
    holdings: async key => (await call(key, '/balance/stocks')).data,
    asset: async (key, symbol) => (await call(key, '/assets/' + encodeURIComponent(symbol))).data,
    assets: async (key, search) => (await call(key, '/assets', { params: { search, limit: 12 } })).data,
    transactions: async (key, filters) => (await call(key, '/transactions', { params: filters })).data,
    rate: async (key, from, to) => Number((await call(key, '/rates', { params: { source_currency: from, dest_currency: to } })).data.rate),
    fees: async key => (await call(key, '/fees', { method: 'POST', body: { type: 'TRADE' } })).data
  };
}
