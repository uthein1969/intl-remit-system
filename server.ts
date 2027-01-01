import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { 
  getTursoConfig, 
  initTursoClient, 
  testTursoConnection, 
  initTursoSchema, 
  getTursoStats, 
  syncPushToTurso, 
  syncPullFromTurso, 
  getTursoUsers,
  loginTursoUser,
  seedTursoSystemUsers,
  getTursoBranches,
  saveTursoUser,
  deleteTursoUser,
  saveTursoBranch,
  deleteTursoBranch,
  saveTursoExchangeRates,
  deleteTursoExchangeRate,
  clearTursoTable,
  clearAllTursoTestData,
  searchTursoCustomers,
  getTursoMtoLimits,
  saveTursoMtoLimit,
  deleteTursoMtoLimit,
  TURSO_SCHEMA_SQL 
} from './server/turso.js';

const _filename = typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url);
const _dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(_filename);

const app = express();
const PORT = 3000;

// Body parser with 25MB limit for high-resolution NRC images
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Lazy initialize Gemini client
let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is required');
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Central Bank of Myanmar (CBM) Official Exchange Rates API Proxy
// 1. https://forex.cbm.gov.mm/api/latest (Reference Rates JSON)
// 2. https://forex.cbm.gov.mm/fxrate (Official CBM Market Trading Rate + Reference Rate table)
// 3. https://forex.cbm.gov.mm/api/currencies (Supported Currencies Directory JSON)
// 4. https://forex.cbm.gov.mm/api/history/{dd-mm-yyyy} (Historical Reference Rates JSON)
const CBM_API_BASE = 'https://forex.cbm.gov.mm/api';
const CBM_FXRATE_PAGE_URL = 'https://forex.cbm.gov.mm/fxrate';
const CBM_PER_100_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'KHR', 'LAK', 'VND']);

async function fetchCbmApiJson(apiPath: string): Promise<{ ok: boolean; status: number; data?: any; isTimeout?: boolean }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${CBM_API_BASE}${apiPath}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Remittance-Pro-CBM-Sync/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const data = await response.json();
    return { ok: true, status: response.status, data };
  } catch (error: any) {
    return { ok: false, status: 502, isTimeout: error?.name === 'AbortError' };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchCbmFxRateTable(): Promise<{
  ok: boolean;
  referenceRates: Record<string, number>;
  marketTradingRates: Record<string, number>;
  rawReferenceRates: Record<string, string>;
  rawMarketTradingRates: Record<string, string>;
  currencies: Record<string, string>;
  per100Currencies: string[];
}> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(CBM_FXRATE_PAGE_URL, {
      method: 'GET',
      headers: {
        Accept: 'text/html',
        'User-Agent': 'Remittance-Pro-CBM-Sync/1.0',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        ok: false,
        referenceRates: {},
        marketTradingRates: {},
        rawReferenceRates: {},
        rawMarketTradingRates: {},
        currencies: {},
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
  } catch {
    return {
      ok: false,
      referenceRates: {},
      marketTradingRates: {},
      rawReferenceRates: {},
      rawMarketTradingRates: {},
      currencies: {},
      per100Currencies: Array.from(CBM_PER_100_CURRENCIES),
    };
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

// CBM Supported Currencies Directory Handler
const handleCbmCurrenciesRequest = async (req: express.Request, res: express.Response) => {
  const result = await fetchCbmApiJson('/currencies');
  if (!result.ok) {
    return res.status(502).json({
      success: false,
      error: result.isTimeout
        ? 'Connection to CBM Currencies API timed out. Please try again.'
        : 'Unable to fetch currency directory from Central Bank of Myanmar API.',
    });
  }

  const payload = result.data;
  if (!payload || typeof payload !== 'object' || !payload.currencies || typeof payload.currencies !== 'object') {
    return res.status(502).json({
      success: false,
      error: 'Invalid response format from CBM currencies API',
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

  res.json({
    success: true,
    source: `${CBM_API_BASE}/currencies`,
    info: typeof payload.info === 'string' ? payload.info : 'Central Bank of Myanmar',
    description: typeof payload.description === 'string' ? payload.description : 'Official Website of Central Bank of Myanmar',
    count: Object.keys(currencies).length,
    currencies,
    fetchedAt: new Date().toISOString(),
  });
};

// 1. Consolidated CBM Exchange Rates Route (supports ?action=latest|currencies|history)
app.get('/api/cbm-rates', async (req, res) => {
  const action = String(req.query.action || 'latest').trim().toLowerCase();
  if (action === 'currencies') {
    return handleCbmCurrenciesRequest(req, res);
  }
  if (action === 'history') {
    return handleCbmHistoryRequest(req, res);
  }

  const requestedType = String(req.query.rateType || '').trim().toLowerCase();
  const [apiResult, fxTableResult] = await Promise.all([
    fetchCbmApiJson('/latest'),
    fetchCbmFxRateTable(),
  ]);

  if (!apiResult.ok && !fxTableResult.ok) {
    return res.status(502).json({
      success: false,
      error: apiResult.isTimeout
        ? 'Connection to CBM API timed out. Please try again.'
        : 'Unable to reach Central Bank of Myanmar API right now.',
    });
  }

  const payload = apiResult.ok ? apiResult.data : null;
  const apiParsed =
    payload && typeof payload === 'object' && payload.rates && typeof payload.rates === 'object'
      ? normalizeCbmRatesPayload(payload.rates as Record<string, unknown>)
      : { normalizedRates: {}, rawRates: {} };

  // Merge official JSON Reference Rates with /fxrate table Reference Rates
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

  const cbmTimestampSec = Number(payload?.timestamp) || Math.floor(Date.now() / 1000);
  const cbmDateIso = new Date(cbmTimestampSec * 1000).toISOString();

  res.json({
    success: true,
    mode: 'latest',
    rateType: activeRateType,
    marketTradingAvailable,
    source: activeRateType === 'MARKET_TRADING' ? CBM_FXRATE_PAGE_URL : `${CBM_API_BASE}/latest`,
    sources: {
      referenceApi: `${CBM_API_BASE}/latest`,
      marketTradingTable: CBM_FXRATE_PAGE_URL,
    },
    info: typeof payload?.info === 'string' ? payload.info : 'Central Bank of Myanmar',
    description: typeof payload?.description === 'string' ? payload.description : 'Official Website of Central Bank of Myanmar',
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
});

// 2. CBM Supported Currencies Directory alias
app.get('/api/cbm-currencies', handleCbmCurrenciesRequest);

// 3. CBM Historical Exchange Rates by Date (DD-MM-YYYY)
const handleCbmHistoryRequest = async (req: express.Request, res: express.Response) => {
  const rawDate = req.params.date ?? req.query.date;
  const safeDate = parseValidatedDdMmYyyy(rawDate);
  if (!safeDate) {
    return res.status(400).json({
      success: false,
      error: 'Invalid date format. Please use DD-MM-YYYY (e.g. 25-03-2025).',
    });
  }

  const result = await fetchCbmApiJson(`/history/${safeDate}`);
  if (!result.ok) {
    return res.status(502).json({
      success: false,
      error: result.isTimeout
        ? 'Connection to CBM History API timed out. Please try again.'
        : 'Unable to fetch historical rates from Central Bank of Myanmar API.',
    });
  }

  const payload = result.data;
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

  res.json({
    success: true,
    mode: 'history',
    requestedDate: safeDate,
    source: `${CBM_API_BASE}/history/${safeDate}`,
    info: typeof payload.info === 'string' ? payload.info : 'Central Bank of Myanmar',
    description: typeof payload.description === 'string' ? payload.description : 'Official Website of Central Bank of Myanmar',
    timestamp: cbmTimestampSec,
    cbmDate: cbmDateIso.split('T')[0],
    fetchedAt: new Date().toISOString(),
    rates: normalizedRates,
    rawRates,
    per100Currencies: Array.from(CBM_PER_100_CURRENCIES),
  });
};

app.get('/api/cbm-history', handleCbmHistoryRequest);
app.get('/api/cbm-history/:date', handleCbmHistoryRequest);

// Turso Database endpoints
app.get('/api/turso/status', async (req, res) => {
  try {
    const stats = await getTursoStats();
    res.json({ success: true, ...stats });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to get Turso status' });
  }
});

app.post('/api/turso/test', async (req, res) => {
  try {
    const { url, token } = req.body || {};
    const result = await testTursoConnection(url, token);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error?.message || 'Turso test failed' });
  }
});

app.post('/api/turso/init', async (req, res) => {
  try {
    const result = await initTursoSchema();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to initialize schema' });
  }
});

app.post(['/api/turso/sync-push', '/api/turso/sync-beacon'], async (req, res) => {
  try {
    let payload = req.body || {};
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch (err) {
        console.warn('Failed to parse text body in sync-push/beacon:', err);
      }
    }
    const result = await syncPushToTurso(payload);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Turso sync push/beacon failed' });
  }
});

app.post('/api/turso/sync-pull', async (req, res) => {
  try {
    const result = await syncPullFromTurso();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Turso sync pull failed' });
  }
});

app.get('/api/turso/schema', (req, res) => {
  res.json({ success: true, schemaSql: TURSO_SCHEMA_SQL });
});

// Search customers in customer_profiles table
app.get('/api/turso/customers/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const customers = await searchTursoCustomers(q);
    res.json({ success: true, customers });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to search customers' });
  }
});

// Turso Authentication & User endpoints
app.post('/api/turso/login', async (req, res) => {
  try {
    const { usernameOrEmail, password } = req.body || {};
    const result = await loginTursoUser(usernameOrEmail, password);
    if (!result.success) {
      return res.status(401).json(result);
    }
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error?.message || 'Turso login failed' });
  }
});

app.get('/api/turso/users', async (req, res) => {
  try {
    const result = await getTursoUsers();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to fetch Turso users' });
  }
});

app.post('/api/turso/users', async (req, res) => {
  try {
    const result = await saveTursoUser(req.body);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save Turso user' });
  }
});

app.delete('/api/turso/users', async (req, res) => {
  try {
    const id = String(req.query.id || req.body?.id || '');
    const result = await deleteTursoUser(id);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete Turso user' });
  }
});

app.get('/api/turso/branches', async (req, res) => {
  try {
    const result = await getTursoBranches();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to fetch Turso branches' });
  }
});

app.post('/api/turso/branches', async (req, res) => {
  try {
    const result = await saveTursoBranch(req.body);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save Turso branch' });
  }
});

app.delete('/api/turso/branches', async (req, res) => {
  try {
    const id = String(req.query.id || req.body?.id || '');
    const result = await deleteTursoBranch(id);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete Turso branch' });
  }
});

// Exchange Rates dedicated endpoints
app.post('/api/turso/exchange-rates', async (req, res) => {
  try {
    const payload = req.body;
    const rates = Array.isArray(payload) ? payload : (payload.rates || [payload]);
    const result = await saveTursoExchangeRates(rates);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save exchange rates' });
  }
});

app.delete('/api/turso/exchange-rates', async (req, res) => {
  try {
    const id = String(req.query.id || req.body?.id || '');
    const result = await deleteTursoExchangeRate(id);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete exchange rate' });
  }
});

// MTO & Myanmar Domestic Inward Remittance Limits endpoints
app.get('/api/turso/mto-limits', async (req, res) => {
  try {
    const limits = await getTursoMtoLimits();
    res.json({ success: true, limits });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to get MTO limits' });
  }
});

app.post('/api/turso/mto-limits', async (req, res) => {
  try {
    const limit = req.body;
    const result = await saveTursoMtoLimit(limit);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save MTO limit' });
  }
});

app.delete('/api/turso/mto-limits', async (req, res) => {
  try {
    const id = String(req.query.id || req.body?.id || '');
    const result = await deleteTursoMtoLimit(id);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete MTO limit' });
  }
});

app.post('/api/turso/clear-table', async (req, res) => {
  try {
    const { table } = req.body || {};
    const allowed = ['remittance_transactions', 'audit_logs', 'customer_profiles'];
    if (!allowed.includes(table)) {
      return res.status(400).json({ success: false, error: 'Table not allowed to clear' });
    }
    const result = await clearTursoTable(table);
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to clear table' });
  }
});

app.post('/api/turso/clear-all-test-data', async (req, res) => {
  try {
    const result = await clearAllTursoTestData();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to clear all test data' });
  }
});

app.post('/api/turso/seed-users', async (req, res) => {
  try {
    const result = await seedTursoSystemUsers();
    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to seed Turso users' });
  }
});

// NRC AI OCR Extraction endpoint (Universal Dynamic OCR)
app.post('/api/ocr-nrc', async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/png', fileName = '' } = req.body;
    if (!imageBase64) {
      return res.status(400).json({ error: 'imageBase64 is required' });
    }

    const cleanBase64 = imageBase64.includes('base64,') 
      ? imageBase64.split('base64,')[1] 
      : imageBase64;

    let detectedMime = mimeType;
    if (imageBase64.startsWith('data:image/png')) detectedMime = 'image/png';
    else if (imageBase64.startsWith('data:image/jpeg') || imageBase64.startsWith('data:image/jpg')) detectedMime = 'image/jpeg';
    else if (imageBase64.startsWith('data:image/webp')) detectedMime = 'image/webp';

    // Universal Prompt for Any Myanmar NRC Card without hardcoded values
    const prompt = `You are an expert Document Intelligence AI specializing in Myanmar National Registration Cards (NRC / နိုင်ငံသားစိစစ်ရေးကတ်ပြား).
Analyze the provided NRC image with extreme precision. The image can be the FRONT side, the BACK side, or BOTH sides.

CRITICAL READING RULES:
1. OVERLAPPING STAMPS & SEALS (တံဆိပ်တုံးများနှင့် မှင်ပြန့်မှုများ):
   - Official round or date ink stamps (purple, blue, red) are frequently stamped OVER "အမည်" (Name), "အဘအမည်" (Father Name), and "အမှတ်" (NRC Number).
   - NEVER skip a field because a stamp is overlapping it. Look beneath the stamp layer to reconstruct the handwritten Burmese characters.
   - Never return empty strings for "nameMm" or "nameEn" if handwriting exists. Provide the best accurate transcription.

2. NRC NUMBER SYNTAX RULES:
   - Standard syntax: [State]/[TownshipCode]([Type])[6-digit-number]
   - State code: Must be 1 to 14 (e.g., ၁၂ -> 12, ၁ -> 1, ၇ -> 7, ၁၃ -> 13).
   - Township code: Convert Myanmar letters to standard English abbreviation (e.g., သဃက -> THAGAKA, သလန -> THALANA, ဗဟန -> BAHANA, ရကန -> YAKANA, တခလ -> TAKHALA, ပမန -> PAMANA, မရက -> MAYAKA).
   - Type: Usually (နိုင်) -> (N), (ဧည့်) -> (A), (ပြု) -> (P).
   - Number: Always 6 digits. Convert Burmese numerals to English digits (၀-၉ -> 0-9).
   - Output both "nrcNumber" (English) and "nrcNumberMm" (Burmese).

3. NAME & FATHER NAME TRANSLITERATION:
   - "nameMm" & "fatherNameMm": Accurate Burmese text. Pay close attention to vowels, tone marks (နသတ်, ငသတ်, အောက်မြစ်, ဝစ္စပေါက်) and medials (ယပင့်, ရရစ်, ဝဆွဲ, ဟထိုး).
   - "nameEn" & "fatherNameEn": Standard Romanized uppercase English name (e.g., မကြည်ပြာဆွေ -> MA KYI PYAR SWE, မသင်းသဇင်လွင် -> MA THIN THAZIN LWIN, ဦးသိန်းလွင်ဦး -> U THEIN LWIN OO, ဦးချစ်ဆွေ -> U CHIT SWE).

4. BACK SIDE INFORMATION (အနောက်ခြမ်း):
   - "address": Complete residential address under "နေရပ်လိပ်စာ". Combine all handwritten lines (House/Street, Ward/Village, Township/City) into one clean string.
   - "occupation": Job under "အလုပ်အကိုင်" (e.g., ကုမ္ပဏီဝန်ထမ်း, ကျောင်းသူ, မှီခို, လုပ်ငန်းရှင်, နေ့စား).
   - "bloodGroup": Blood group under "သွေးအုပ်စု" (e.g., A, B, AB, O, B(+)).

5. DATE OF BIRTH:
   - "dob": Extract in DD/MM/YYYY format. Convert Myanmar numerals to English digits (e.g., ၁၄.၇.၁၉၈၈ -> 14/07/1988).

Return strictly valid JSON only. Do not include markdown wraps like \`\`\`json.
JSON Schema:
{
  "cardSide": "FRONT" | "BACK" | "BOTH",
  "nrcNumber": string,
  "nrcNumberMm": string,
  "nameEn": string,
  "nameMm": string,
  "fatherName": string,
  "fatherNameMm": string,
  "dob": string,
  "address": string,
  "occupation": string,
  "bloodGroup": string,
  "confidence": number
}`;

    const ai = getAiClient();
    // Use official active models with robust fallbacks
    const candidateModels = [
      'gemini-3.6-flash',
      'gemini-3.8-flash',
      'gemini-flash-latest'
    ];

    let responseText = '';
    let lastErr: any = null;

    for (const model of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              inlineData: {
                mimeType: detectedMime,
                data: cleanBase64,
              },
            },
            {
              text: prompt,
            },
          ],
          config: {
            responseMimeType: 'application/json',
          },
        });

        if (response.text) {
          responseText = response.text;
          break;
        }
      } catch (err: any) {
        lastErr = err;
        console.warn(`Model ${model} OCR failed, trying fallback:`, err?.message || err);
      }
    }

    if (!responseText) {
      throw lastErr || new Error('No text generated from Gemini OCR models');
    }

    let parsedData: any = {};
    try {
      parsedData = JSON.parse(responseText);
    } catch {
      const match = responseText.match(/\{[\s\S]*\}/);
      if (match) parsedData = JSON.parse(match[0]);
    }

    return res.json({
      success: true,
      data: parsedData,
      confidence: parsedData.confidence || 95,
      fileName,
    });
  } catch (error: any) {
    console.error('Error processing NRC OCR via Gemini:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'Failed to process NRC OCR',
      errorMessageMm: 'မှတ်ပုံတင် OCR ဖတ်ရှုခြင်း မအောင်မြင်ပါ။ VPN ချိတ်ဆက်ထားခြင်း ရှိမရှိနှင့် API Key စစ်ဆေးပေးပါရန်။',
    });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Full-stack Remittance & NRC OCR server running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;