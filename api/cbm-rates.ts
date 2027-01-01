import type { VercelRequest, VercelResponse } from '@vercel/node';

// Vercel Serverless Function: Central Bank of Myanmar (CBM) Latest Exchange Rates
// Fetches both Market Trading Rate (https://forex.cbm.gov.mm/fxrate)
// and Reference Rate (https://forex.cbm.gov.mm/api/latest)
const CBM_API_LATEST_URL = 'https://forex.cbm.gov.mm/api/latest';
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const rawRateType = Array.isArray(req.query.rateType) ? req.query.rateType[0] : req.query.rateType;
  const requestedType = String(rawRateType || '').trim().toLowerCase();

  const [latestFetch, fxTableResult] = await Promise.all([
    fetchWithTimeout(CBM_API_LATEST_URL, 'application/json'),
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
    source: activeRateType === 'MARKET_TRADING' ? CBM_FXRATE_PAGE_URL : CBM_API_LATEST_URL,
    sources: {
      referenceApi: CBM_API_LATEST_URL,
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
