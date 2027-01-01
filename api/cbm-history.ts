import type { VercelRequest, VercelResponse } from '@vercel/node';

// Vercel Serverless Function: Central Bank of Myanmar (CBM) Historical Rates (DD-MM-YYYY)
const CBM_API_HISTORY_BASE = 'https://forex.cbm.gov.mm/api/history';
const CBM_PER_100_CURRENCIES = new Set(['JPY', 'KRW', 'IDR', 'KHR', 'LAK', 'VND']);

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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const rawDate = Array.isArray(req.query.date) ? req.query.date[0] : req.query.date;
  const safeDate = parseValidatedDdMmYyyy(rawDate);
  if (!safeDate) {
    return res.status(400).json({
      success: false,
      error: 'Invalid date format. Please use DD-MM-YYYY (e.g. 25-03-2025).',
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`${CBM_API_HISTORY_BASE}/${safeDate}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Remittance-Pro-CBM-Sync/1.0',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        error: 'Unable to fetch historical rates from Central Bank of Myanmar API.',
      });
    }

    const payload = await response.json();
    if (!payload || typeof payload !== 'object' || !payload.rates || typeof payload.rates !== 'object') {
      return res.status(502).json({
        success: false,
        error: `No CBM exchange rate records found for ${safeDate}.`,
      });
    }

    const normalizedRates: Record<string, number> = {};
    const rawRates: Record<string, string> = {};

    for (const [code, rawVal] of Object.entries(payload.rates as Record<string, unknown>)) {
      const upperCode = String(code).trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(upperCode)) continue;
      const strVal = String(rawVal ?? '').trim();
      const parsed = Number(strVal.replace(/,/g, ''));
      if (!Number.isFinite(parsed) || parsed <= 0) continue;

      rawRates[upperCode] = strVal;
      const perUnit = CBM_PER_100_CURRENCIES.has(upperCode) ? parsed / 100 : parsed;
      normalizedRates[upperCode] = Number(perUnit.toFixed(2));
    }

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
      source: `${CBM_API_HISTORY_BASE}/${safeDate}`,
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
  } catch (error: any) {
    const isTimeout = error?.name === 'AbortError';
    return res.status(502).json({
      success: false,
      error: isTimeout
        ? 'Connection to CBM History API timed out. Please try again.'
        : 'Unable to fetch historical rates from Central Bank of Myanmar API.',
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
