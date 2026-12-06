// GET /api/moment — momenten (lib/moment.js): ?id=nieuwjaar (standaard) → curve per bron, stand van dit jaar, fase en advies per
// product, woorden en de vooraf vastgelegde voorspelling. &format=text → korte tekst voor andere chats (KDP-chat, dashboard).
// Vercel Cron (06:35–12:35 UTC elk uur) en ?run=1: ophalen en doorrekenen als de stand niet van vandaag is; het betaalde deel
// (Google Trends via DataForSEO) koopt per land per dag hooguit één keer, de vorige jaren maar één keer. Eigenaar (teamsleutel): &run=1 rekent altijd opnieuw.
import { getStore } from '../lib/store.js';
import { isPro } from '../lib/access.js';
import { MOMENTEN, momentRonde, momentStand, momentTekst } from '../lib/moment.js';

export default async function handler(req, res) {
  const store = getStore();
  if (!store) return res.status(503).json({ error: 'no storage' });
  const id = String(req.query.id || 'nieuwjaar');
  if (!MOMENTEN[id]) return res.status(404).json({ error: 'onbekend moment', momenten: Object.keys(MOMENTEN) });
  try {
    const cron = /vercel-cron/i.test(String(req.headers['user-agent'] || ''));
    let ran = null;
    if (cron || req.query.run === '1') {
      ran = await momentRonde(store, { id, force: req.query.run === '1' && isPro(req) }).catch(e => ({ error: String(e.message || e).slice(0, 200) }));
      const { heartbeat } = await import('../lib/components.js'); await heartbeat(store, `moment-${id}`, ran).catch(() => {});
    }
    const S = await momentStand(store, id);
    res.setHeader('Cache-Control', ran ? 'no-store' : 'public, max-age=300');
    if (req.query.format === 'text') { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.status(200).send(momentTekst(S)); }
    return res.status(200).json({ ...(ran ? { ran } : {}), ...(S || { ready: false, id }) });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e).slice(0, 200) });
  }
}
