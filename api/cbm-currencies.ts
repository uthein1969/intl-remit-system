import type { VercelRequest, VercelResponse } from '@vercel/node';

// Vercel Serverless Function: Central Bank of Myanmar (CBM) Currencies Directory
const CBM_API_CURRENCIES_URL = 'https://forex.cbm.gov.mm/api/currencies';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(CBM_API_CURRENCIES_URL, {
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
        error: 'Unable to fetch currency directory from Central Bank of Myanmar API.',
      });
    }

    const payload = await response.json();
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
      source: CBM_API_CURRENCIES_URL,
      info: typeof payload.info === 'string' ? payload.info : 'Central Bank of Myanmar',
      description:
        typeof payload.description === 'string'
          ? payload.description
          : 'Official Website of Central Bank of Myanmar',
      count: Object.keys(currencies).length,
      currencies,
      fetchedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    const isTimeout = error?.name === 'AbortError';
    return res.status(502).json({
      success: false,
      error: isTimeout
        ? 'Connection to CBM Currencies API timed out. Please try again.'
        : 'Unable to fetch currency directory from Central Bank of Myanmar API.',
    });
  } finally {
    clearTimeout(timeoutId);
  }
}
