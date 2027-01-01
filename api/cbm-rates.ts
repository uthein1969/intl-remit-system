import type { VercelRequest, VercelResponse } from '@vercel/node';

// Single Consolidated Vercel Serverless Function for all CBM APIs
// Supports:
//   GET /api/cbm-rates                             -> Latest Market Trading Rate & Reference Rate
//   GET /api/cbm-rates?rateType=reference|market   -> Latest with preferred rateType
//   GET /api/cbm-rates?action=currencies           -> CBM Currencies Directory (/api/currencies)
//   GET /api/cbm-rates?action=history&date=DD-MM-YYYY -> Historical Reference Rates (/api/history/{date})
const CBM_API_BASE = 'https://forex.cbm.gov.mm/api';
const CBM_FXRATE_PAGE_URL = 'https://forex.cbm.gov.mm/fxrate';
const CBM_PER_100_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'KHR', 'LAK', 'VND']);

async function fetchWithTimeout(url: string, accept: string) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: accept,
        'User-Agent': 'Remittance-Pro-CBM-Sync/1.0',
      },
      signal: controller.signal,
    });
    return { response, isTimeout: false };
  } catch (error: any) {
    return { response: null, isTimeout: error?.name === 'AbortError' };
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizeCbmRatesPayload(rawRatesObj: Record<string, unknown>) {
  const normalizedRates: Record<string, number> = {};
  const rawRates: Record<string, string> = {};

  for (const [code, rawVal] of Object.entries(rawRatesObj)) {
    const upperCode = String(code).trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(upperCode)) continue;
    const strVal = String(rawVal ?? '').trim();
    const parsed = Number(strVal.replace(/,/g, ''));
    if (!Number.isFinite(parsed) || parsed <= 0) continue;

    rawRates[upperCode] = strVal;
    const perUnit = CBM_PER_100_CURRENCIES.has(upperCode) ? parsed / 100 : parsed;
    normalizedRates[upperCode] = Number(perUnit.toFixed(2));
  }

  return { normalizedRates, rawRates };
}

function parseValidatedDdMmYyyy(rawDate: unknown): string | null {
  if (typeof rawDate !== 'string') return null;
  const trimmed = rawDate.trim();
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(trimmed);
  if (!match) return null;

  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  if (yyyy < 1988 || yyyy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return null;
  }

  const checkDate = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (
    checkDate.getUTCFullYear() !== yyyy ||
    checkDate.getUTCMonth() !== mm - 1 ||
    checkDate.getUTCDate() !== dd
  ) {
    return null;
  }

  return `${String(dd).padStart(2, '0')}-${String(mm).padStart(2, '0')}-${yyyy}`;
}

async function fetchCbmFxRateTable() {
  const { response } = await fetchWithTimeout(CBM_FXRATE_PAGE_URL, 'text/html');
  if (!response || !response.ok) {
    return {
      ok: false,
      referenceRates: {} as Record<string, number>,
      marketTradingRates: {} as Record<string, number>,
      rawReferenceRates: {} as Record<string, string>,
      rawMarketTradingRates: {} as Record<string, string>,
      currencies: {} as Record<string, string>,
      per100Currencies: Array.from(CBM_PER_100_CURRENCIES),
    };
  }

  const html = (await response.text()).slice(0, 500_000);
  const referenceRates: Record<string, number> = {};
  const marketTradingRates: Record<string, number> = {};
  const rawReferenceRates: Record<string, string> = {};
  const rawMarketTradingRates: Record<string, string> = {};
  const currencies: Record<string, string> = {};
  const per100Set = new Set<string>(CBM_PER_100_CURRENCIES);

  const rowMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rowMatch of rowMatches) {
    const cells = [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c =>
      c[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    );
    if (cells.length !== 5) continue;

    const rawName = cells[0].slice(0, 80);
    const code = cells[1].toUpperCase();
    const unitText = cells[2];
    const rawRef = cells[3];
    const rawMarket = cells[4];

    if (!/^[A-Z]{3}$/.test(code)) continue;
    const isPer100 = /100/.test(unitText) || CBM_PER_100_CURRENCIES.has(code);
    if (isPer100) per100Set.add(code);

    const refNum = Number(rawRef.replace(/,/g, ''));
    const marketNum = Number(rawMarket.replace(/,/g, ''));

    if (rawName) currencies[code] = rawName;

    if (Number.isFinite(refNum) && refNum > 0) {
      rawReferenceRates[code] = rawRef;
      referenceRates[code] = Number((isPer100 ? refNum / 100 : refNum).toFixed(2));
    }
    if (Number.isFinite(marketNum) && marketNum > 0) {
      rawMarketTradingRates[code] = rawMarket;
      marketTradingRates[code] = Number((isPer100 ? marketNum / 100 : marketNum).toFixed(2));
    }
  }

  return {
    ok: Object.keys(marketTradingRates).length > 0,
    referenceRates,
    marketTradingRates,
    rawReferenceRates,
    rawMarketTradingRates,
    currencies,
    per100Currencies: Array.from(per100Set),
  };
}

async function handleCurrencies(res: VercelResponse) {
  const { response, isTimeout } = await fetchWithTimeout(`${CBM_API_BASE}/currencies`, 'application/json');
  if (!response || !response.ok) {
    return res.status(502).json({
      success: false,
      error: isTimeout
        ? 'Connection to CBM Currencies API timed out. Please try again.'
        : 'Unable to fetch currency directory from Central Bank of Myanmar API.',
    });
  }

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!payload || typeof payload !== 'object' || !payload.currencies || typeof payload.currencies !== 'object') {
    return res.status(502).json({
      success: false,
      error: 'Invalid response format from CBM currencies API.',
    });
  }

  const currencies: Record<string, string> = {};
  for (const [code, name] of Object.entries(payload.currencies as Record<string, unknown>)) {
    const cleanCode = String(code).trim().toUpperCase();
    if (!/^[A-Z]{2,10}$/.test(cleanCode)) continue;
    const cleanName = String(name ?? '').trim().slice(0, 80);
    if (!cleanName) continue;
    currencies[cleanCode] = cleanName;
  }

  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  return res.status(200).json({
    success: true,
    source: `${CBM_API_BASE}/currencies`,
    info: typeof payload.info === 'string' ? payload.info : 'Central Bank of Myanmar',
    description:
      typeof payload.description === 'string'
        ? payload.description
        : 'Official Website of Central Bank of Myanmar',
    count: Object.keys(currencies).length,
    currencies,
    fetchedAt: new Date().toISOString(),
  });
}

async function handleHistory(rawDate: unknown, res: VercelResponse) {
  const safeDate = parseValidatedDdMmYyyy(rawDate);
  if (!safeDate) {
    return res.status(400).json({
      success: false,
      error: 'Invalid date format. Please use DD-MM-YYYY (e.g. 25-03-2025).',
    });
  }

  const { response, isTimeout } = await fetchWithTimeout(`${CBM_API_BASE}/history/${safeDate}`, 'application/json');
  if (!response || !response.ok) {
    return res.status(502).json({
      success: false,
      error: isTimeout
        ? 'Connection to CBM History API timed out. Please try again.'
        : 'Unable to fetch historical rates from Central Bank of Myanmar API.',
    });
  }

  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!payload || typeof payload !== 'object' || !payload.rates || typeof payload.rates !== 'object') {
    return res.status(502).json({
      success: false,
      error: `No CBM exchange rate records found for ${safeDate}.`,
    });
  }

  const { normalizedRates, rawRates } = normalizeCbmRatesPayload(payload.rates as Record<string, unknown>);
  if (Object.keys(normalizedRates).length === 0) {
    return res.status(404).json({
      success: false,
      error: `No CBM exchange rate data available for ${safeDate} (weekend/public holiday).`,
    });
  }

  const cbmTimestampSec = Number(payload.timestamp) || Math.floor(Date.now() / 1000);
  const cbmDateIso = new Date(cbmTimestampSec * 1000).toISOString();

  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
  return res.status(200).json({
    success: true,
    mode: 'history',
    rateType: 'REFERENCE',
    marketTradingAvailable: false,
    requestedDate: safeDate,
    source: `${CBM_API_BASE}/history/${safeDate}`,
    info: typeof payload.info === 'string' ? payload.info : 'Central Bank of Myanmar',
    description:
      typeof payload.description === 'string'
        ? payload.description
        : 'Official Website of Central Bank of Myanmar',
    timestamp: cbmTimestampSec,
    cbmDate: cbmDateIso.split('T')[0],
    fetchedAt: new Date().toISOString(),
    rates: normalizedRates,
    rawRates,
    referenceRates: normalizedRates,
    rawReferenceRates: rawRates,
    per100Currencies: Array.from(CBM_PER_100_CURRENCIES),
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const rawAction = Array.isArray(req.query.action) ? req.query.action[0] : req.query.action;
  const action = String(rawAction || 'latest').trim().toLowerCase();

  if (action === 'currencies') {
    return handleCurrencies(res);
  }
  if (action === 'history') {
    const rawDate = Array.isArray(req.query.date) ? req.query.date[0] : req.query.date;
    return handleHistory(rawDate, res);
  }

  const rawRateType = Array.isArray(req.query.rateType) ? req.query.rateType[0] : req.query.rateType;
  const requestedType = String(rawRateType || '').trim().toLowerCase();

  const [latestFetch, fxTableResult] = await Promise.all([
    fetchWithTimeout(`${CBM_API_BASE}/latest`, 'application/json'),
    fetchCbmFxRateTable(),
  ]);

  let apiPayload: any = null;
  if (latestFetch.response && latestFetch.response.ok) {
    try {
      apiPayload = await latestFetch.response.json();
    } catch {
      apiPayload = null;
    }
  }

  const apiOk = Boolean(apiPayload && typeof apiPayload === 'object' && apiPayload.rates && typeof apiPayload.rates === 'object');
  if (!apiOk && !fxTableResult.ok) {
    return res.status(502).json({
      success: false,
      error: latestFetch.isTimeout
        ? 'Connection to CBM API timed out. Please try again.'
        : 'Unable to reach Central Bank of Myanmar API right now.',
    });
  }

  const apiParsed = apiOk
    ? normalizeCbmRatesPayload(apiPayload.rates as Record<string, unknown>)
    : { normalizedRates: {}, rawRates: {} };

  const referenceRates: Record<string, number> = {
    ...fxTableResult.referenceRates,
    ...apiParsed.normalizedRates,
  };
  const rawReferenceRates: Record<string, string> = {
    ...fxTableResult.rawReferenceRates,
    ...apiParsed.rawRates,
  };

  const marketTradingRates = fxTableResult.marketTradingRates;
  const rawMarketTradingRates = fxTableResult.rawMarketTradingRates;
  const marketTradingAvailable = Object.keys(marketTradingRates).length > 0;

  const activeRateType: 'MARKET_TRADING' | 'REFERENCE' =
    requestedType === 'reference'
      ? 'REFERENCE'
      : marketTradingAvailable
        ? 'MARKET_TRADING'
        : 'REFERENCE';

  const activeRates = activeRateType === 'MARKET_TRADING' ? marketTradingRates : referenceRates;
  const activeRawRates = activeRateType === 'MARKET_TRADING' ? rawMarketTradingRates : rawReferenceRates;

  const cbmTimestampSec = Number(apiPayload?.timestamp) || Math.floor(Date.now() / 1000);
  const cbmDateIso = new Date(cbmTimestampSec * 1000).toISOString();

  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  return res.status(200).json({
    success: true,
    mode: 'latest',
    rateType: activeRateType,
    marketTradingAvailable,
    source: activeRateType === 'MARKET_TRADING' ? CBM_FXRATE_PAGE_URL : `${CBM_API_BASE}/latest`,
    sources: {
      referenceApi: `${CBM_API_BASE}/latest`,
      marketTradingTable: CBM_FXRATE_PAGE_URL,
    },
    info: typeof apiPayload?.info === 'string' ? apiPayload.info : 'Central Bank of Myanmar',
    description:
      typeof apiPayload?.description === 'string'
        ? apiPayload.description
        : 'Official Website of Central Bank of Myanmar',
    timestamp: cbmTimestampSec,
    cbmDate: cbmDateIso.split('T')[0],
    fetchedAt: new Date().toISOString(),
    rates: activeRates,
    rawRates: activeRawRates,
    marketTradingRates,
    rawMarketTradingRates,
    referenceRates,
    rawReferenceRates,
    currencies: fxTableResult.currencies,
    per100Currencies: fxTableResult.per100Currencies,
  });
}
