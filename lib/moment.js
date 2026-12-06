// Momenten (6 dec 2026, Henkjan: "Maak de radar zo dat ie werkt voor LC maar maak radar ook zo dat je al deze momenten kunt
// gaan voorspellen" en "Ja"). Vraag = behoefte × moment × omstandigheid. Een moment (eerst: nieuwjaar, de frisse start na de
// kerst) krijgt per bron een dagcurve uit de vorige jaren: wanneer het venster opengaat, wanneer de piek is, wanneer het
// uitdooft. Elke dag de stand van dit jaar tegen dezelfde dag van de vorige jaren, een fase per product (warm, open, piek,
// uitdoven, uit) met budgetstand en advies, en een voorspelling die vóór het venster vastligt en daarna wordt nagekeken.
// Bronnen, per dag:
//   kopen     Amazon-verkooprang (Keepa, KEEPA_KEY) van een mand vergelijkbare boeken, journals en planners; lager = beter
//   zoeken    Google Trends dagcijfers (DataForSEO, ± $0,01 per land per dag; de vorige jaren één keer)
//   aandacht  Wikipedia-weergaven per dag (gratis, elke taal)
//   woorden   zoeksuggesties van Google voor zaadzinnen (gratis): hoe mensen het nu zelf zeggen
// Opslag: moment/<id>/data.json (ruwe dagwaarden binnen de vensters), moment/<id>/stand.json (uitkomst),
// moment/<id>/voorspelling-<jaar>.json (vooraf vastgelegd, nooit overschreven). Eén keer per dag vanuit de uurronde.
import { getJSON, putJSON } from './store.js';
import { get, UA } from './core.js';

const DAG = 864e5;
const isoD = t => new Date(t).toISOString().slice(0, 10);
const dagNr = s => Date.parse(`${s}T00:00:00Z`);
const med = a => { const s = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const kw = (a, q) => { const s = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * q, l = Math.floor(i); return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l); };
const r2 = x => (x == null ? null : Math.round(x * 100) / 100);

export const MOMENTEN = {
  nieuwjaar: {
    naam: 'Nieuwjaar: frisse start',
    zin: 'Niet nog een jaar verspillen',
    anker: y => Date.UTC(y, 11, 25), // dag 0 = 25 december van jaar y
    van: -24, tot: 40, // venster rond het anker: 1 december tot 3 februari
    basis: [-24, -10], // 1 t/m 15 december = de gewone stand
    open: 1.5, // het venster is open vanaf 1,5× de gewone stand (3 dagen gemiddeld, 2 dagen op rij)
    wiki: {
      en: ["New Year's resolution", 'Habit', 'Dry January', 'Bullet journal', 'Atomic Habits', 'Dieting', 'Goal setting', 'Self-help'],
      de: ['Neujahrsvorsatz', 'Gewohnheit', 'Dry January', 'Bullet Journal', 'Diät'],
      nl: ['Goed voornemen', 'Gewoonte', 'Dry January', 'Bullet journal', 'Dieet'],
    },
    trends: {
      US: ['new year resolution', 'habit tracker', 'self improvement', 'how to be disciplined', 'journal prompts'],
      DE: ['neujahrsvorsätze', 'gewohnheiten', 'abnehmen', 'fitnessstudio', 'tagebuch'],
      NL: ['goede voornemens', 'gewoontes', 'afvallen', 'sportschool', 'dagboek'],
    },
    // Amazon.com: boeken, workbooks, journals en planners die al minstens drie jaarwisselingen verkopen (gekozen 6 dec 2026)
    // controle: romans en memoires zonder nieuwjaarseffect; hun rangverschuiving rond de kerst (cadeaus weg, minder boeken
    // verkocht in januari, dus dezelfde verkoop geeft een betere rang) wordt van de mand afgetrokken, zodat de stemming overblijft
    controle: { US: ['1501110365', '1501161938', '1538724731', '1250301696', '0525559477', '0399590528', '1250178606'] },
    keepa: {
      US: ['0735211299', 'B09WPP7R6S', '1524761818', '1462526780', '1641521481', '1647397294', 'B0C2RH7K8N', 'B09M98WGBF', 'B091GWWRL8', 'B0BFVVKNGG', 'B08RYB3FVR', 'B07W75MMTL', 'B0CK2PPLTJ'],
    },
    woorden: j => ({
      US: ['how to change my life', 'how to stop wasting my life', `goals for ${j}`, 'how to be consistent', 'how to build habits'],
      DE: ['mein leben ändern', `vorsätze ${j}`, 'gewohnheiten ändern'],
      NL: ['mijn leven veranderen', `goede voornemens ${j}`, 'gewoontes veranderen'],
    }),
    ruis: /\b(meme|gif|song|lyrics|movie|film|life ?360|pfp|auf englisch|auf italienisch|ziggy|haas|sprüche)\b/i,
    producten: [{ id: 'lc', naam: 'Lasting Change Workbook', cc: 'US', asin: 'B0F1SM1L5J', kanaal: 'KDP (Amazon) en lastingchange.works' }],
  },
};

export const BRONNEN = { kopen: 'kopen (Amazon-rang, t.o.v. gewone boeken)', zoeken: 'zoeken (Google Trends)', aandacht: 'aandacht (Wikipedia)' };
const PAD = id => `moment/${id}`;
// Versie van de vooraf vastgelegde voorspelling. v1 (6 dec 2026 20:39 UTC) is dezelfde avond ingetrokken voordat er iets was
// nagekeken: de mand was nog niet gecorrigeerd voor de rangverschuiving van alle boeken na de kerst (controle hierboven).
const PV = 2, SV = 2; // SV: versie van de stand; een nieuwe versie rekent dezelfde dag opnieuw door

// Welk seizoen hoort bij vandaag (het jaar van het anker), of null buiten het seizoen.
export function seizoen(m, now = Date.now()) {
  const y = new Date(now).getUTCFullYear();
  for (const j of [y, y - 1]) { const d = Math.floor((now - m.anker(j)) / DAG); if (d >= m.van - 21 && d <= m.tot + 10) return j; }
  return null;
}
const venster = (m, y) => [isoD(m.anker(y) + m.van * DAG), isoD(m.anker(y) + m.tot * DAG)];
const offset = (m, y, s) => Math.round((dagNr(s) - m.anker(y)) / DAG);

// ---------- rekenen (zuiver, getest) ----------
// Eén reeks in één jaar → stijging per dag t.o.v. de gewone stand. punten: { 'YYYY-MM-DD': waarde }, laag = lager is beter (rang).
export function stijging(m, y, punten, laag = false) {
  const per = new Map();
  for (const [s, v] of Object.entries(punten || {})) { if (v == null || !(v > 0)) continue; const d = offset(m, y, s); if (d >= m.van && d <= m.tot) per.set(d, v); }
  const basis = med([...per].filter(([d]) => d >= m.basis[0] && d <= m.basis[1]).map(([, v]) => v));
  const nb = [...per.keys()].filter(d => d >= m.basis[0] && d <= m.basis[1]).length;
  if (basis == null || nb < 5 || (!laag && basis < 3)) return null;
  const out = {};
  for (const [d, v] of per) out[d] = laag ? basis / v : v / basis;
  return out;
}
// Glad maken: gemiddelde van 3 dagen rond d (alleen dagen die er zijn).
export function glad(rij) {
  const out = {};
  for (const k of Object.keys(rij)) { const d = +k, w = [d - 1, d, d + 1].map(x => rij[x]).filter(x => x != null); out[d] = w.reduce((a, b) => a + b, 0) / w.length; }
  return out;
}
// Timing van één jaarcurve: open (eerste dag ≥ drempel, 2 dagen op rij, vanaf dag -10), piek, uit (eerste dag na de piek
// met 2 dagen op rij onder de drempel). Waarden in dagen t.o.v. het anker.
export function timing(rij, drempel) {
  const g = glad(rij), ds = Object.keys(g).map(Number).sort((a, b) => a - b);
  const boven = d => g[d] != null && g[d] >= drempel;
  let open = null; for (const d of ds) if (d >= -10 && boven(d) && boven(d + 1)) { open = d; break; }
  let piek = null, max = -Infinity; for (const d of ds) if (d >= -10 && d <= 30 && g[d] > max) { max = g[d]; piek = d; }
  let uit = null;
  if (open != null) for (const d of ds) if (d > piek && !boven(d) && g[d + 1] != null && !boven(d + 1)) { uit = d; break; }
  return { open, piek, uit, max: r2(max) };
}
// Alle reeksen (per bron, per jaar) → verwachte curve met band, timing per jaar en samen.
export function curve(m, reeksen, jaren) {
  const uit = {};
  for (const bron of Object.keys(BRONNEN)) {
    const rs = reeksen.filter(r => r.bron === bron);
    if (!rs.length) continue;
    const perJaar = {}, perDag = {};
    for (const y of jaren) {
      const rijen = rs.map(r => stijging(m, y, r.jaren[y], r.laag)).filter(Boolean);
      if (rijen.length < 2) continue;
      const mid = {}; for (let d = m.van; d <= m.tot; d++) { const v = med(rijen.map(x => x[d])); if (v != null) { mid[d] = v; (perDag[d] = perDag[d] || []).push(...rijen.map(x => x[d]).filter(x => x != null)); } }
      perJaar[y] = { reeksen: rijen.length, ...timing(mid, m.open) };
    }
    const js = Object.values(perJaar);
    if (!js.length) continue;
    const dagen = {}; for (const [d, l] of Object.entries(perDag)) dagen[d] = [r2(kw(l, 0.25)), r2(med(l)), r2(kw(l, 0.75))];
    const t = k => { const l = js.map(j => j[k]).filter(x => x != null); return l.length ? { mid: Math.round(med(l)), min: Math.min(...l), max: Math.max(...l) } : null; };
    const midMax = Math.max(...Object.values(dagen).map(v => v[1]));
    const band = Object.entries(dagen).filter(([, v]) => v[1] >= 1 + 0.6 * (midMax - 1)).map(([d]) => +d);
    uit[bron] = { jaren: perJaar, dagen, open: t('open'), piek: t('piek'), uit: t('uit'), max: r2(med(js.map(j => j.max))), piekband: band.length ? [Math.min(...band), Math.max(...band)] : null };
  }
  return uit;
}
// Stand van dit jaar tegen de curve: laatste 3 dagen, open al gezien?
export function live(m, y, reeksen, cv, vandaag) {
  const uit = {};
  for (const [bron, c] of Object.entries(cv)) {
    const rijen = reeksen.filter(r => r.bron === bron).map(r => stijging(m, y, r.jaren[y], r.laag)).filter(Boolean);
    if (!rijen.length) continue;
    const mid = {}; for (let d = m.van; d < vandaag; d++) { const v = med(rijen.map(x => x[d])); if (v != null) mid[d] = v; }
    const ds = Object.keys(mid).map(Number).sort((a, b) => a - b);
    if (!ds.length) continue;
    const laatste = ds.slice(-3), nu = med(laatste.map(d => mid[d])), verwacht = med(laatste.map(d => c.dagen[d] && c.dagen[d][1]));
    const t = timing(mid, m.open), verhouding = nu && verwacht ? nu / verwacht : null;
    const telt = verwacht != null && verwacht >= 1.3; // vóór het venster zegt de verhouding niets
    uit[bron] = { tot: laatste[laatste.length - 1], reeksen: rijen.length, nu: r2(nu), verwacht: r2(verwacht), verhouding: r2(verhouding),
      oordeel: !telt ? 'gewone stand' : verhouding >= 1.25 ? 'sterker dan vorige jaren' : verhouding <= 0.8 ? 'zwakker dan vorige jaren' : 'zoals vorige jaren',
      open: t.open != null && t.open < vandaag ? t.open : null, uit: t.uit != null && t.uit < vandaag ? t.uit : null, dagen: Object.fromEntries(ds.map(d => [d, r2(mid[d])])) };
  }
  return uit;
}
const FASEN = {
  voor: [0, 'Gewone stand. Creatives en pagina voor het moment klaarzetten.'],
  warm: [0.25, 'Warm: remarketing aan, nieuwe creatives in de lucht, klein budget, biedingen nog niet omhoog.'],
  open: [0.75, 'Venster open: budget omhoog en biedingen omhoog, de boodschap van het moment overal.'],
  piek: [1, 'Piek: volle kracht binnen de regels, elke ochtend de beste ads kopiëren, rang pushen.'],
  uitdoven: [0.5, 'Uitdoven: budget stap voor stap terug, alleen wat winst maakt blijft aan.'],
  uit: [0, 'Venster dicht: terug naar de gewone stand. Wat werkte vastleggen voor het volgende moment.'],
};
// Fase op dag d met de verwachte curve (c) en wat dit jaar al gezien is (l).
export function fase(c, l, d) {
  const open = (l && l.open != null ? l.open : c.open && c.open.mid);
  const band = c.piekband || [open, open];
  const einde = (l && l.uit != null ? l.uit : c.uit && c.uit.mid);
  if (open == null) return { fase: 'voor', budget: 0, advies: FASEN.voor[1] };
  const f = d < open - 5 ? 'voor' : d < open ? 'warm' : d < band[0] ? 'open' : d <= band[1] ? 'piek' : einde == null || d < einde ? 'uitdoven' : 'uit';
  let advies = FASEN[f][1];
  if ((f === 'open' || f === 'piek') && l && /zwakker/.test(l.oordeel)) advies += ' Zwakker dan vorige jaren: niet verder opschalen, eerst boodschap en ads verbeteren.';
  if ((f === 'open' || f === 'piek') && l && /sterker/.test(l.oordeel)) advies += ' Sterker dan vorige jaren: ruimte om binnen de regels harder te gaan.';
  return { fase: f, budget: FASEN[f][0], advies, opent: open, piekVan: band[0], piekTot: band[1], uit: einde };
}

// ---------- ophalen ----------
async function wikiPunten(lang, titel, van, tot) {
  const t = encodeURIComponent(String(titel).replace(/ /g, '_')), ymd = s => s.replace(/-/g, '');
  const j = await get(`https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${t}/daily/${ymd(van)}00/${ymd(tot)}00`, { timeout: 15000 });
  const out = {}; for (const x of j.items || []) out[`${String(x.timestamp).slice(0, 4)}-${String(x.timestamp).slice(4, 6)}-${String(x.timestamp).slice(6, 8)}`] = x.views;
  return out;
}
async function wikiTitel(lang, q) { // eerst de titel zelf, anders de zoek-API van die taal (alleen als de titel echt past)
  const { wikiFind, wikiMatch } = await import('./core.js');
  const t = await wikiFind(lang, q).catch(() => null);
  return t && (t.toLowerCase() === q.toLowerCase() || wikiMatch(q, t)) ? t : null;
}
const KEEPA_DOMEIN = { US: 1, GB: 2, DE: 3 };
async function keepaRangen(cc, asins) {
  const u = `https://api.keepa.com/product?key=${encodeURIComponent(process.env.KEEPA_KEY || '')}&domain=${KEEPA_DOMEIN[cc]}&asin=${asins.join(',')}&days=1500`;
  const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(50000) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Keepa ${r.status}${j && j.error ? ': ' + (j.error.message || j.error.type || '') : ''}`);
  return { producten: (j.products || []).map(p => ({ asin: p.asin, titel: String(p.title || '').slice(0, 80), rang: p.csv && p.csv[3] })), tokens: j.tokensLeft };
}
// Keepa-trap [tijd, waarde, …] → rang per dag (stand om 12:00 UTC) binnen de gegeven dagen.
export function rangPerDag(paren, dagen) {
  const out = {}; if (!Array.isArray(paren) || paren.length < 2) return out;
  const pts = []; for (let i = 0; i < paren.length; i += 2) pts.push([(paren[i] + 21564000) * 60000, paren[i + 1]]);
  let i = 0, cur = null;
  for (const s of dagen) { const t = dagNr(s) + DAG / 2; while (i < pts.length && pts[i][0] <= t) cur = pts[i++][1]; if (cur != null && cur > 0) out[s] = cur; }
  return out;
}
const dagenIn = (van, tot) => { const l = []; for (let t = dagNr(van); t <= dagNr(tot); t += DAG) l.push(isoD(t)); return l; };

// Eén keer per dag (vanaf 06:00 UTC, dan zijn de cijfers van gisteren er): ophalen wat ontbreekt, dan doorrekenen.
export async function momentRonde(store, { id = 'nieuwjaar', now = new Date(), force = false } = {}) {
  const m = MOMENTEN[id], y = seizoen(m, now.getTime());
  if (y == null) return { moment: 'buiten seizoen' };
  const vandaag = isoD(now), gisteren = isoD(now.getTime() - DAG);
  const oud = await getJSON(store, `${PAD(id)}/stand.json`, null).catch(() => null);
  if (!force && oud && oud.dag === vandaag && oud.v === SV && !oud.fouten?.length) return { moment: 'up to date' };
  if (!force && now.getUTCHours() < 6 && oud) return { moment: 'wacht tot 06:00 UTC' };
  const D = (await getJSON(store, `${PAD(id)}/data.json`, null).catch(() => null)) || { wiki: {}, keepa: {}, trends: {}, woorden: {} };
  const jaren = [y - 3, y - 2, y - 1, y], fouten = [], t0 = Date.now(), stap = {};
  const vensters = Object.fromEntries(jaren.map(j => [j, venster(m, j)]));
  const binnen = s => jaren.some(j => s >= vensters[j][0] && s <= vensters[j][1]);
  // aandacht: Wikipedia, alles in één keer per artikel (gratis)
  let w = 0;
  for (const [lang, qs] of Object.entries(m.wiki)) for (const q of qs) {
    const k = `${lang}|${q}`, e = D.wiki[k] || {};
    if (e.dag === vandaag || e.geen) continue;
    try {
      const titel = e.titel || q;
      let p = await wikiPunten(lang, titel, vensters[y - 3][0], gisteren).catch(() => null);
      if (!p || !Object.keys(p).length) { const t2 = await wikiTitel(lang, q); if (!t2) { D.wiki[k] = { geen: true }; continue; } p = await wikiPunten(lang, t2, vensters[y - 3][0], gisteren); e.titel = t2; }
      D.wiki[k] = { titel: e.titel || titel, lang, dag: vandaag, punten: Object.fromEntries(Object.entries(p).filter(([s]) => binnen(s))) }; w++;
    } catch (x) { fouten.push(`wiki ${k}: ${String(x.message || x).slice(0, 60)}`); }
  }
  stap.aandacht = w;
  // kopen: Keepa-rang van de mand plus de eigen producten (1 token per product per dag)
  if (process.env.KEEPA_KEY) {
    for (const [cc, mand] of Object.entries(m.keepa)) {
      const asins = [...new Set([...mand, ...((m.controle || {})[cc] || []), ...m.producten.filter(p => p.cc === cc && p.asin).map(p => p.asin)])];
      if (D.keepa[cc] && D.keepa[cc].dag === vandaag && asins.every(a => D.keepa[cc].producten && D.keepa[cc].producten[a])) continue;
      try {
        const r = await keepaRangen(cc, asins), dagen = jaren.flatMap(j => dagenIn(vensters[j][0], vensters[j][1] < gisteren ? vensters[j][1] : gisteren));
        D.keepa[cc] = { dag: vandaag, tokens: r.tokens, producten: Object.fromEntries(r.producten.map(p => [p.asin, { titel: p.titel, punten: rangPerDag(p.rang, dagen) }])) };
        stap.kopen = r.producten.length;
      } catch (x) { fouten.push(`keepa ${cc}: ${String(x.message || x).slice(0, 80)}`); }
    }
  } else stap.kopen = 'wacht op KEEPA_KEY';
  // zoeken: Google Trends per land per jaar (vorige jaren één keer, dit jaar elke dag), binnen de DataForSEO-dagrem
  try {
    const { dfsReady, budget, googleTrends, underCap } = await import('./dfs.js'), { COUNTRIES } = await import('./niches.js');
    if (!dfsReady()) stap.zoeken = 'DataForSEO niet ingesteld';
    else {
      const b = budget(0.2); let n = 0;
      for (const [cc, termen] of Object.entries(m.trends)) for (const j of jaren) {
        const k = `${cc}|${j}`, e = D.trends[k];
        if (e && (j < y || e.dag === vandaag)) continue;
        if (Date.now() - t0 > 150000 || !(await underCap(0.02))) { stap.zoekenRem = 'dagrem of tijd'; break; }
        const tot = j < y ? vensters[j][1] : gisteren; if (tot < vensters[j][0]) continue;
        const r = await googleTrends(termen, COUNTRIES[cc], b, `${vensters[j][0]}:${tot}`).catch(x => { fouten.push(`trends ${k}: ${String(x.message || x).slice(0, 60)}`); return null; });
        if (r && Object.keys(r).length) { D.trends[k] = { dag: vandaag, termen: Object.fromEntries(Object.entries(r).map(([t, pts]) => [t, Object.fromEntries(pts.filter(p => !p.missing && p.d === p.e && p.v != null).map(p => [p.d, p.v]))])) }; n++; }
      }
      stap.zoeken = n; stap.zoekenKosten = r2(b.spent);
    }
  } catch (x) { fouten.push(`trends: ${String(x.message || x).slice(0, 60)}`); }
  // woorden: zoeksuggesties van Google (gratis), één keer per dag per land
  try {
    const { suggest } = await import('./sources.js');
    for (const [cc, zaden] of Object.entries(m.woorden(y + 1))) {
      if (D.woorden[cc] && D.woorden[cc].dag === vandaag && D.woorden[cc].v === 2) continue;
      const lijst = []; for (const z of zaden) for (const s of await suggest(z, cc).catch(() => [])) if (!lijst.includes(s) && !(m.ruis && m.ruis.test(s))) lijst.push(s);
      const vorige = (D.woorden[cc] && D.woorden[cc].alle) || [];
      D.woorden[cc] = { v: 2, dag: vandaag, lijst, nieuw: lijst.filter(s => !vorige.includes(s)), alle: [...new Set([...vorige, ...lijst])].slice(-400) };
    }
  } catch (x) { fouten.push(`woorden: ${String(x.message || x).slice(0, 60)}`); }
  await putJSON(store, `${PAD(id)}/data.json`, D);
  const S = bereken(m, id, y, D, now);
  S.stappen = stap; S.fouten = fouten;
  // voorspelling vóór het venster vastleggen (één keer per jaar, nooit overschreven) en na het venster nakijken
  const vp = `${PAD(id)}/voorspelling-${y}-v${PV}.json`;
  let V = await getJSON(store, vp, null).catch(() => null);
  const hb = S.hoofd && S.bronnen[S.hoofd];
  if (!V && hb && Object.keys(hb.jaren).length >= 2 && (S.hoofd === 'kopen' || S.vandaag >= -7) && S.vandaag <= -5) { V = voorspelling(S, y); await putJSON(store, vp, V); }
  const lv = V && S.bronnen[V.bron] && S.bronnen[V.bron].live;
  if (V && !V.uitkomst && (S.vandaag >= m.tot || (lv && lv.uit != null && S.vandaag >= lv.uit + 3))) { V.uitkomst = nakijken(V, S); await putJSON(store, vp, V); }
  S.voorspelling = V || null;
  await putJSON(store, `${PAD(id)}/stand.json`, S);
  return { moment: id, fase: S.producten.map(p => `${p.id} ${p.fase}`).join(', '), fouten: fouten.length, ...stap };
}

// Controle: per jaar per dag de mediane rangstijging van de controleboeken (1 = gewone stand).
export function controleStijging(m, jaren, controle) {
  const out = {};
  for (const y of jaren) {
    const rijen = controle.map(c => stijging(m, y, c[y], true)).filter(Boolean);
    if (rijen.length < 3) continue;
    out[y] = {}; for (let d = m.van; d <= m.tot; d++) { const v = med(rijen.map(r => r[d])); if (v != null) out[y][d] = v; }
  }
  return out;
}
// Rang × controlestijging: wat overblijft is de stijging bovenop de verschuiving van alle boeken. Zonder controle: ongewijzigd.
export function gecorrigeerd(m, perJaar, cs) {
  if (!cs || !Object.keys(cs).length) return perJaar;
  const out = {};
  for (const [y, p] of Object.entries(perJaar)) {
    const c = cs[y]; if (!c) continue;
    out[y] = {}; for (const [s, v] of Object.entries(p)) { const f = c[offset(m, +y, s)]; if (f != null) out[y][s] = v * f; }
  }
  return out;
}

// Van ruwe data naar de stand (zuiver: geen netwerk).
export function bereken(m, id, y, D, now = new Date()) {
  const jaren = [y - 3, y - 2, y - 1, y], vandaag = Math.floor((now.getTime() - m.anker(y)) / DAG);
  const perJaar = punten => Object.fromEntries(jaren.map(j => [j, Object.fromEntries(Object.entries(punten || {}).filter(([s]) => { const [a, b] = venster(m, j); return s >= a && s <= b; }))]));
  const reeksen = [];
  for (const [k, e] of Object.entries(D.wiki || {})) if (e && e.punten) reeksen.push({ bron: 'aandacht', key: k, laag: false, jaren: perJaar(e.punten) });
  const eigen = new Set(m.producten.map(p => p.asin));
  for (const [cc, e] of Object.entries(D.keepa || {})) {
    const P = (e && e.producten) || {}, ctrl = new Set((m.controle || {})[cc] || []);
    const cs = controleStijging(m, jaren, [...ctrl].filter(a => P[a]).map(a => perJaar(P[a].punten)));
    for (const [asin, p] of Object.entries(P)) if (!eigen.has(asin) && !ctrl.has(asin)) reeksen.push({ bron: 'kopen', key: `${cc}|${asin}`, laag: true, jaren: gecorrigeerd(m, perJaar(p.punten), cs) });
  }
  const tr = {};
  for (const [k, e] of Object.entries(D.trends || {})) { const [cc, j] = k.split('|'); for (const [t, p] of Object.entries((e && e.termen) || {})) { const key = `${cc}|${t}`; (tr[key] = tr[key] || { bron: 'zoeken', key, laag: false, jaren: {} }).jaren[j] = p; } }
  reeksen.push(...Object.values(tr));
  const cv = curve(m, reeksen, jaren.slice(0, 3)), lv = live(m, y, reeksen, cv, vandaag);
  const hoofd = ['kopen', 'zoeken', 'aandacht'].find(b => cv[b]) || null;
  const datum = d => (d == null ? null : isoD(m.anker(y) + d * DAG));
  const producten = m.producten.map(p => {
    const f = hoofd ? fase(cv[hoofd], lv[hoofd], vandaag) : { fase: 'voor', budget: 0, advies: 'Nog geen curve: eerst de historie ophalen.' };
    const k = D.keepa && D.keepa[p.cc] && D.keepa[p.cc].producten && D.keepa[p.cc].producten[p.asin];
    let eigenStand = null;
    if (k) {
      const pj = perJaar(k.punten), vorig = stijging(m, y - 1, pj[y - 1], true), nu = stijging(m, y, pj[y], true);
      const laatste = Object.entries(pj[y]).sort().slice(-1)[0];
      const top = vorig ? Object.entries(glad(vorig)).sort((a, b) => b[1] - a[1])[0] : null;
      eigenStand = { rangNu: laatste ? laatste[1] : null, op: laatste ? laatste[0] : null, vorigJaarPiek: top ? { keer: r2(top[1]), dag: datum(+top[0]) } : null,
        nuTegenBasis: nu ? r2(nu[Math.max(...Object.keys(nu).map(Number))]) : null };
    }
    return { ...p, ...f, opent: datum(f.opent), piekVan: datum(f.piekVan), piekTot: datum(f.piekTot), uit: datum(f.uit), eigen: eigenStand };
  });
  const bronnen = Object.fromEntries(Object.entries(cv).map(([b, c]) => [b, { naam: BRONNEN[b], reeksen: reeksen.filter(r => r.bron === b).length,
    opent: c.open && { dag: datum(c.open.mid), van: datum(c.open.min), tot: datum(c.open.max) }, piek: c.piek && { dag: datum(c.piek.mid), van: datum(c.piek.min), tot: datum(c.piek.max) },
    uit: c.uit && { dag: datum(c.uit.mid), van: datum(c.uit.min), tot: datum(c.uit.max) }, piekKeer: c.max, piekband: c.piekband && c.piekband.map(datum),
    jaren: Object.fromEntries(Object.entries(c.jaren).map(([j, t]) => { const dj = d => (d == null ? null : isoD(m.anker(+j) + d * DAG)); return [j, { reeksen: t.reeksen, opent: dj(t.open), piek: dj(t.piek), uit: dj(t.uit), keer: t.max }]; })),
    curve: c.dagen, live: lv[b] || null }]));
  const woorden = Object.fromEntries(Object.entries(D.woorden || {}).map(([cc, e]) => [cc, { lijst: (e.lijst || []).slice(0, 25), nieuw: (e.nieuw || []).slice(0, 10) }]));
  return { v: SV, id, naam: m.naam, zin: m.zin, jaar: y, anker: isoD(m.anker(y)), dag: isoD(now), at: now.toISOString(), vandaag, hoofd, drempel: m.open, bronnen, producten, woorden };
}

// Vooraf vastgelegde meetlat (vóór het venster): opent, piek en uit binnen de spreiding van de vorige jaren (± 1 dag),
// piek minstens 0,7× de mediaan van de vorige jaren. Na het venster: zelfde rekensom op dit jaar.
export function voorspelling(S, y) {
  const b = S.bronnen[S.hoofd], plus = (s, n) => s && isoD(dagNr(s) + n * DAG);
  return { jaar: y, bron: S.hoofd, gemaakt: S.at, regels: {
    opent: b.opent && [plus(b.opent.van, -1), plus(b.opent.tot, 1)], piek: b.piek && [plus(b.piek.van, -1), plus(b.piek.tot, 1)],
    uit: b.uit && [plus(b.uit.van, -1), plus(b.uit.tot, 1)], piekMinstens: b.piekKeer && r2(0.7 * b.piekKeer) } };
}
export function nakijken(V, S) {
  const b = S.bronnen[V.bron], l = b && b.live; if (!l) return { stand: 'geen data' };
  const t = timing(l.dagen, S.drempel), dag = d => (d == null ? null : isoD(dagNr(S.anker) + d * DAG));
  const echt = { opent: dag(t.open), piek: dag(t.piek), uit: dag(t.uit), piekKeer: t.max };
  const in_ = (s, r) => !!(s && r && s >= r[0] && s <= r[1]);
  const raak = { opent: in_(echt.opent, V.regels.opent), piek: in_(echt.piek, V.regels.piek), uit: in_(echt.uit, V.regels.uit), piekMinstens: t.max != null && V.regels.piekMinstens != null && t.max >= V.regels.piekMinstens };
  return { op: S.dag, echt, raak, score: `${Object.values(raak).filter(Boolean).length}/4` };
}

export async function momentStand(store, id = 'nieuwjaar') { return getJSON(store, `${PAD(id)}/stand.json`, null).catch(() => null); }

// Korte tekst voor andere chats (KDP-chat, dashboard): fase, budget, advies en de stand.
export function momentTekst(S) {
  if (!S) return 'Moment nog niet doorgerekend.';
  const f = s => (s ? s.slice(5).split('-').reverse().join('-') : '?');
  const b = S.hoofd && S.bronnen[S.hoofd], l = b && b.live;
  const regels = [`${S.naam} (${S.jaar}/${S.jaar + 1}), stand ${S.dag}, dag ${S.vandaag} t.o.v. ${f(S.anker)}`];
  if (b) regels.push(`Verwacht (${b.naam}, ${Object.keys(b.jaren).length} jaar): opent ${f(b.opent && b.opent.dag)} (${f(b.opent && b.opent.van)}–${f(b.opent && b.opent.tot)}), piek ${f(b.piekband && b.piekband[0])} t/m ${f(b.piekband && b.piekband[1])} (${b.piekKeer}×), uit ${f(b.uit && b.uit.dag)}`);
  if (l) regels.push(`Dit jaar: ${l.oordeel}${l.open != null ? `, open sinds ${f(isoD(dagNr(S.anker) + l.open * DAG))}` : ''}`);
  for (const p of S.producten) regels.push(`${p.naam}: fase ${p.fase.toUpperCase()}, budget ${Math.round(p.budget * 100)}% van het maximum. ${p.advies}${p.eigen && p.eigen.rangNu ? ` Rang nu ${p.eigen.rangNu.toLocaleString('nl-NL')}${p.eigen.vorigJaarPiek ? `, vorig jaar piek ${p.eigen.vorigJaarPiek.keer}× op ${f(p.eigen.vorigJaarPiek.dag)}` : ''}.` : ''}`);
  const w = S.woorden && (S.woorden.US || Object.values(S.woorden)[0]);
  if (w && w.lijst.length) regels.push(`Woorden nu: ${w.lijst.slice(0, 8).join(' · ')}`);
  if (S.voorspelling) regels.push(`Voorspelling vastgelegd ${S.voorspelling.gemaakt.slice(0, 10)}${S.voorspelling.uitkomst ? `, nagekeken: ${S.voorspelling.uitkomst.score} raak` : ', nakijken na het venster'}`);
  return regels.join('\n');
}
