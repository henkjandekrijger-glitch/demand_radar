// GET /api/demand — de Demand Radar: wat mensen nu willen, per categorie en land. Eén keer per dag opgebouwd (en dan bijgeleerd).
import { buildDemand, worthKeepingDemand, presentDemand } from '../lib/demand.js';
import { RAW_TOKEN, isPro } from '../lib/access.js';
import { gatewayToken } from '../lib/ai.js';
import { getDemand, storedMap, saveMap, demandDay } from '../lib/data.js';
import { getStore, getJSON } from '../lib/store.js';
import { STATE } from '../lib/learn.js';
import { demandText } from './mcp.js';
import { latestEarly } from '../lib/earlydata.js';
import { EARLY } from '../lib/early.js';
import { wildList } from '../lib/wildcards.js';
import { latestGaps, presentGaps } from '../lib/aigaps.js';

// Volgorde van de categorieën leren uit wat bezoekers openen (pas vanaf 30 kliks).
async function learnedOrder() {
  const store = getStore(); if (!store) return null;
  const st = await getJSON(store, STATE, null).catch(() => null);
  const r = st && st.radar; if (!r || (r.open || 0) < 30) return null;
  const c = r.cats || {}, ids = ['products', 'courses', 'books', 'services', 'apps', 'trips', 'money', 'unexpected', 'missing', 'coming'];
  const sc = id => (c[id] || 0) + (c[`tab-${id}`] || 0) + (id === 'unexpected' ? c.today || 0 : 0);
  return ids.sort((a, b) => sc(b) - sc(a));
}

// Vroege signalen (lib/earlydata.js, dagelijks doorgerekend) als eigen tabblad naast "Will rise".
const oneIn = pct => `1 in ${Math.max(2, Math.round(100 / Math.max(pct, 0.5)))}`;
async function withEarly(d) {
  const L = await latestEarly(getStore());
  d.early = L ? L.items.map(x => ({ ...x, name: x.k.charAt(0).toUpperCase() + x.k.slice(1), keyword: x.k })) : [];
  const t = EARLY && EARLY.test, desc = t ? `Not broken out yet, but the pattern matches searches that did. Tested: ${oneIn(t.hidden.hit)} "not visible yet" broke out within 6 months (normally ${oneIn(t.hidden.base)}); ${Math.round(t.starting.hit)}% of the "starting" ones did.` : 'Not broken out yet, but the pattern matches searches that did';
  const v = { id: 'early', name: 'Early signals', desc, n: d.early.length };
  const views = (d.views || []).filter(x => x.id !== 'early'), at = views.findIndex(x => x.id === 'rise');
  views.splice(at < 0 ? 0 : at + 1, 0, v); d.views = views;
  if (L) d.earlyMonth = L.month;
}

// Wildcards + trackrecord (lib/wildcards.js) als tegel na de vroege signalen.
async function withWild(d) {
  const W = await wildList(getStore()), r = W.record;
  d.wild = W;
  const rec = r.checked ? `${r.hit} of ${r.checked} checked came true${r.partly ? `, ${r.partly} partly` : ''}` : `nothing checked yet${r.next ? `; next check ${+r.next.slice(8)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+r.next.slice(5, 7) - 1]}` : ''}`;
  const v = { id: 'wild', name: 'Wildcards', desc: `Bold calls the model cannot test yet. Each says how sure we are, and is checked against the real numbers on a date fixed in advance. Track record: ${rec}.`, n: r.made };
  const views = (d.views || []).filter(x => x.id !== 'wild'), at = views.findIndex(x => x.id === 'early');
  views.splice(at < 0 ? views.length : at + 1, 0, v); d.views = views;
}

// AI gaps (lib/aigaps.js): wat een AI-assistent antwoordt op de koopvraag achter de grootste onderwerpen; tegel na de wildcards.
async function withGaps(d, req) {
  const L = await latestGaps(getStore()); d.gaps = presentGaps(L);
  // of wij er zelf al een keuzehulp voor hebben is alleen voor het team (met sleutel), niet voor bezoekers
  if (!(req && isPro(req))) d.gaps = d.gaps.map(({ guide, ...g }) => (g.others ? { ...g, others: (({ cited, ...o }) => o)(g.others) } : g));
  if (!d.gaps.length) return;
  const open = d.gaps.filter(x => x.level === 'open' || x.level === 'generic').length;
  const v = { id: 'gaps', name: 'AI gaps', desc: `We ask an AI assistant the buying question behind the biggest searches and read the answer. A gap is a lot of demand with an answer that names nobody, or only the big general stores: whoever becomes the best answer there gets named. Asked to ${L.model || 'Claude'}, last on ${L.day}; ${open} of ${d.gaps.length} are open.`, n: d.gaps.length };
  const views = (d.views || []).filter(x => x.id !== 'gaps'), at = views.findIndex(x => x.id === 'wild');
  views.splice(at < 0 ? views.length : at + 1, 0, v); d.views = views;
}

export default async function handler(req, res) {
  try {
    if (req.query.raw) return res.status(410).json({ error: 'gone' });
    if (req.query.view === 'bing-zoekvragen') {
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const { isHnkjnProductie } = await import('../lib/projectvragen-toegang.js');
      if (!(await isHnkjnProductie(req.headers.authorization))) return res.status(403).json({ ok: false });
      const { getStore } = await import('../lib/store.js');
      const store = getStore();
      if (!store) return res.status(503).json({ ok: false });
      const { leesBingZoekvragen } = await import('../lib/bing-website.js');
      return res.status(200).json({ ok: true, ...(await leesBingZoekvragen(store, req.query.site)) });
    }
    // Alleen de bestaande meting lezen; geen radaropbouw, AI-aanroep of sleutel doorgeven.
    if (req.query.view === 'localgaps') {
      const target = new URL('https://hjdk-api-henq.vercel.app/api/zicht');
      target.searchParams.set('op', 'localgaps');
      for (const name of ['niveau', 'stad']) {
        if (typeof req.query[name] === 'string') target.searchParams.set(name, req.query[name]);
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Location', target.href);
      return res.status(307).end();
    }
    // Eigenaar: ?rebuild=1&key=… bouwt vandaag opnieuw (na een update), anders één opbouw per dag.
    if (req.query.rebuild && isPro(req)) { const nd = await getDemand(req, { build: true }); return res.status(200).json({ rebuilt: !nd.stale, day: nd.day, spent: nd.spent, items: (nd.items || []).length, rise: (nd.rise || []).length, note: nd.buildNote || null }); }
    const d = presentDemand(await getDemand(req));
    if (d && d.ready) { await withEarly(d).catch(() => {}); await withWild(d).catch(() => {}); await withGaps(d, req).catch(() => {}); }
    const order = await learnedOrder().catch(() => null);
    res.setHeader('Cache-Control', 'private, no-store');
    // Voor tools en collega's: ?view=courses&cc=NL&limit=20 geeft een korte lijst; ?format=text geeft leesbare tekst.
    const { view, cc, limit, format } = req.query;
    // ?view=gaps&guide=none: alleen de gaten (geen favoriet bij de AI) waar wij zelf nog geen keuzehulp voor hebben
    if (String(req.query.guide || '') === 'none' && isPro(req) && d && d.gaps) d.gaps = d.gaps.filter(g => g.level !== 'taken' && !g.guide);
    if (view || cc || limit || format) {
      const v = String(view || 'rise'), c = ['NL', 'DE', 'US'].includes(String(cc || '').toUpperCase()) ? String(cc).toUpperCase() : 'ALL', n = Math.max(1, Math.min(100, +limit || 20));
      if (format === 'text') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.status(200).send(demandText(d, v, c, n)); }
      const on = x => c === 'ALL' || x.cc === c;
      const pick = v === 'gaps' ? (d.gaps || []).filter(on) : v === 'wild' ? ((d.wild && d.wild.items) || []).filter(x => c === 'ALL' || x.ccs.includes(c)) : v === 'early' ? (d.early || []).filter(on) : v === 'rise' ? (d.rise || []).filter(on) : v === 'missing' ? d.missing.filter(on) : v === 'coming' ? d.coming.filter(on) : v === 'unexpected' ? [...d.today.filter(on), ...d.items.filter(on).filter(x => x.unexpected)] : d.items.filter(on).filter(x => v === 'now' || x.cat === v);
      return res.status(200).json({ day: d.day, period: d.period, view: v, country: c, items: pick.slice(0, n).map(x => { const { series, members, srcs, weight, base, ...rest } = x; return { ...rest, also: members ? members.slice(1, 4).map(m => m.k) : undefined }; }) });
    }
    res.status(200).json(order ? { ...d, order } : d);
  } catch (e) {
    res.status(500).json({ error: 'The radar could not load right now.' });
  }
}
