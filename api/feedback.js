// POST /api/feedback {cc, k, cat, vote: 1|-1, view} — "klopt / klopt niet" op een onderwerp van de radar.
import { getStore } from '../lib/store.js';
import { feedback } from '../lib/signals.js';
import { isBot } from '../lib/bots.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && req.query.todayin === '1') {
    try { const store = getStore(); if (!store) return res.status(503).json({ ok: false, error: 'no storage' }); return res.status(200).json(await (await import('../lib/todayin.js')).todayinSignals(store)); }
    catch { return res.status(503).json({ ok: false, error: 'Todayin aggregate source unavailable; no signal counts inferred' }); }
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (isBot(req)) return res.status(204).end();
  let b = req.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const ok = await feedback(getStore(), b || {}).catch(() => false);
  res.status(ok ? 200 : 400).json({ ok: !!ok });
}

