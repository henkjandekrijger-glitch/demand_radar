import { createHash } from 'node:crypto';
import { getJSON, putJSON } from './store.js';

export const BING_ZOEKVRAGEN_STAND = 'bing-site-query/laatste.json';
const SITES = 'bing-site-query/sites.json';
const DAG = 864e5;

function siteUrl(v) {
  try {
    const u = new URL(String(v || ''));
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) return null;
    return u.origin + u.pathname.replace(/\/$/, '');
  } catch {
    return null;
  }
}
function datum(v) {
  const match = /Date\((-?\d+)/.exec(String(v));
  const t = match ? Number(match[1]) : Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function bundelBingVragen(rows, now = Date.now()) {
  const van = new Date(now - 13 * DAG).toISOString().slice(0, 10), tot = new Date(now).toISOString().slice(0, 10);
  const gelezen = new Set(), perVraag = new Map();
  for (const r of rows) {
    const dag = datum(r?.Date), vraag = String(r?.Query || '').trim().slice(0, 250);
    const vertoningen = r?.Impressions == null ? NaN : Number(r.Impressions), kliks = r?.Clicks == null ? NaN : Number(r.Clicks), positie = Number(r?.AvgImpressionPosition);
    if (!dag || dag < van || dag > tot || !vraag || !Number.isFinite(vertoningen) || vertoningen < 0 || !Number.isFinite(kliks) || kliks < 0) continue;
    gelezen.add(dag);
    const q = perVraag.get(vraag) || { vraag, vertoningen: 0, kliks: 0, posSom: 0, posBasis: 0 };
    q.vertoningen += vertoningen;
    q.kliks += kliks;
    if (vertoningen && Number.isFinite(positie) && positie > 0) { q.posSom += positie * vertoningen; q.posBasis += vertoningen; }
    perVraag.set(vraag, q);
  }
  const dagen = [...gelezen].sort();
  const vragen = [...perVraag.values()].sort((a, b) => b.vertoningen - a.vertoningen || b.kliks - a.kliks).slice(0, 500)
    .map(({ posSom, posBasis, ...q }) => ({ ...q, positie: posBasis ? Math.round(posSom / posBasis * 10) / 10 : null }));
  return { aantal: perVraag.size, van: dagen[0] || null, tot: dagen.at(-1) || null, gemetenDagen: dagen.length, vragen };
}

async function bing(op, params = {}) {
  const url = new URL('https://ssl.bing.com/webmaster/api.svc/json/' + op);
  url.search = new URLSearchParams({ ...params, apikey: process.env.BING_WEBMASTER_KEY });
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error('Bing HTTP ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j.d)) throw new Error('Bing gaf geen leesbare meetgegevens');
  return j.d;
}

async function bingSites(store, now) {
  const saved = await getJSON(store, SITES, null).catch(() => null);
  if (saved && now - Date.parse(saved.t) < DAG) return saved.sites;
  const sites = (await bing('GetUserSites')).flatMap(x => {
    const url = siteUrl(x?.Url);
    return url && x.IsVerified === true ? [{ url, property: x.Url }] : [];
  });
  await putJSON(store, SITES, { t: new Date(now).toISOString(), sites });
  return sites;
}

export async function leesBingZoekvragen(store, input, now = Date.now(), knownSites = null) {
  const site = siteUrl(input);
  if (!site || !process.env.BING_WEBMASTER_KEY) return { site, status: 'niet-gekoppeld' };
  const path = 'bing-site-query/' + createHash('sha256').update(site).digest('hex') + '.json';
  const oud = await getJSON(store, path, null).catch(() => null);
  if (oud?.t && now - Date.parse(oud.t) < DAG) return oud;
  const t = new Date(now).toISOString();
  try {
    const sites = knownSites || await bingSites(store, now);
    const gevonden = sites.find(x => x.url === site);
    const nieuw = gevonden
      ? { site, t, status: 'gemeten', ...bundelBingVragen(await bing('GetQueryStats', { siteUrl: gevonden.property }), now) }
      : { site, t, status: 'geen-eigendom' };
    await putJSON(store, path, nieuw);
    return nieuw;
  } catch {
    return { ...(oud || { site }), status: 'bronfout', gecontroleerd: t };
  }
}

export async function bingZoekvragenDag(store, now = Date.now()) {
  if (!process.env.BING_WEBMASTER_KEY) return { status: 'niet-gekoppeld' };
  const dag = new Date(now).toISOString().slice(0, 10);
  const stand = await getJSON(store, BING_ZOEKVRAGEN_STAND, null).catch(() => null);
  if (stand?.dag === dag) return stand;
  const gsc = await getJSON(store, 'gsc/latest.json', null).catch(() => null);
  if (!gsc?.sites?.length) return { status: 'wacht op eigen sites' };
  const sites = await bingSites(store, now).catch(() => null);
  if (!sites) return { status: 'bronfout' };
  const eigen = new Set(gsc.sites.flatMap(({ prop }) => {
    if (!prop) return [];
    return [siteUrl(prop.startsWith('sc-domain:') ? 'https://' + prop.slice(10) : prop)];
  }));
  const teMeten = sites.filter(s => eigen.has(s.url));
  const uit = [];
  for (let i = 0; i < teMeten.length; i += 4) {
    uit.push(...await Promise.all(teMeten.slice(i, i + 4).map(s => leesBingZoekvragen(store, s.url, now, sites))));
  }
  const gemeten = uit.filter(r => r.status === 'gemeten').length;
  const sam = { dag, t: new Date(now).toISOString(), gemeten, sites: teMeten.length, zoekvragen: uit.reduce((n, r) => n + (r.status === 'gemeten' ? r.aantal : 0), 0) };
  if (gemeten === teMeten.length) await putJSON(store, BING_ZOEKVRAGEN_STAND, sam);
  return sam;
}
