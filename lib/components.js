// Statuslijst voor de overdracht: elk onderdeel van Demand Radar met een live controle (alleen kleine stand-bestanden en
// hartslagen, geen betaalde aanroepen). Nieuw onderdeel = hier een regel toevoegen én een sectie "### <id>" in docs/WERKING.md
// (de test controleert dat). Niveaus: ok · let op (oud of half) · fout · wacht (op een sleutel of op Henkjan).
import { getJSON, putJSON } from './store.js';

const H = 36e5, ago = t => (t ? Math.round((Date.now() - Date.parse(t)) / 6e4) : null);
const since = t => { const m = ago(t); return m == null ? 'nooit' : m < 90 ? `${m} min geleden` : m < 48 * 60 ? `${Math.round(m / 60)} uur geleden` : `${Math.round(m / 1440)} dagen geleden`; };
const R = (level, line) => ({ level, line });

// Hartslag van een geplande taak: tijdstip plus een korte samenvatting (alleen eenvoudige waarden).
export function brief(o, depth = 0) {
  if (o == null || typeof o !== 'object') return typeof o === 'string' ? o.slice(0, 120) : o;
  if (Array.isArray(o)) return o.length > 5 ? `${o.length} items` : o.map(x => brief(x, depth + 1));
  if (depth > 2) return '…';
  const out = {}; for (const [k, v] of Object.entries(o).slice(0, 14)) out[k] = brief(v, depth + 1); return out;
}
export async function heartbeat(store, job, summary) { if (store) await putJSON(store, `status/${job}.json`, { at: new Date().toISOString(), summary: brief(summary) }).catch(() => {}); }

export const COMPONENTS = [
  { id: 'localgaps', name: 'Lokale AI-gaten (bestaande ZICHT-meting)', async check() {
    return R('ok', 'leesroute /api/demand?view=localgaps → ZICHT; bronstatus en meetdekking staan bij de bron, geen eigen opbouw');
  } },
  { id: 'todayin', name: 'Todayin: aanvragen en ontbrekende edities', async check(s) {
    const t = await getJSON(s, 'signals/todayin.json', null).catch(() => null);
    return t ? R(ago(t.updated) > 3 * 60 ? 'let op' : 'ok', `${(t.rows || []).length} veilige aggregaten (drempel 3 signalen), ${since(t.updated)}; /api/feedback?todayin=1`) : R('let op', 'nog niet opgehaald; bestaande uurronde of /api/feedback?todayin=1');
  } },
  { id: 'zoekvraag', name: 'Zoekvraag per thema', async check(s) {
    const c = await getJSON(s, 'zoekvraag/curacao.json', null).catch(() => null);
    if (!c) return R('let op', 'curacao nog niet opgehaald (eerste aanroep van /api/zoekvraag?thema=curacao koopt de data)');
    const n = Object.values(c.markten || {}).reduce((t, m) => t + (m.termen || []).length, 0);
    return R(Date.now() - c.t < 8 * 864e5 ? 'ok' : 'let op', `curacao: ${n} termen, ${since(new Date(c.t).toISOString())}, $${c.kosten}`);
  } },
  { id: 'surgery-zoekvraag', name: 'Surgery: ingrepen, ogen en tanden', async check(s) {
    const c = await getJSON(s, 'zoekvraag/plastische-chirurgie.json', null).catch(() => null);
    if (!c) return R('let op', 'nog geen ingreepdata; bestaande aankooprem blijft gelden');
    return R(c.v === 3 ? 'ok' : 'let op', c.v === 3 ? 'uitgebreide ingreepsample, versie 3' : 'oude sample wordt bij lezen schoon gefilterd; ogen/tanden onbekend tot verversing vanaf 16 november');
  } },
  { id: 'radar', name: 'Radar (nachtelijke opbouw)', async check(s, x) {
    const w = x.warm, n = w && w.summary && w.summary.night, day = new Date(Date.now() - 4 * H).toISOString().slice(0, 10);
    const r = w && w.summary && w.summary.radar;
    const a = await getJSON(s, `demand/attempt-${day}.json`, null).catch(() => null);
    const built = x.demandDay === day;
    return R(built ? 'ok' : new Date().getUTCHours() < 5 ? 'ok' : 'fout', `${built ? 'van vandaag' : `laatste opbouw ${x.demandDay || '?'}`}${a ? ` · ${a.n} poging(en) vandaag` : ''}${n && n.note ? ` · ${n.note}` : ''}${r ? ` · overzicht ${since(r)}` : ''}`);
  } },
  { id: 'forecast', name: 'Voorspeller (Will rise)', async check() { const { ML } = await import('./ml.js'); return ML ? R('ok', `model v${ML.version}, getraind ${ML.trained}`) : R('fout', 'geen model geladen'); } },
  { id: 'ledger', name: 'Voorspellingsboek (live nakijken)', async check(s) {
    const L = await getJSON(s, 'ledger/summary.json', null).catch(() => null);
    if (!L) return R('let op', 'nog niets vastgelegd (de nachtelijke opbouw legt elke voorspelling vast)');
    const t = L.totals || {}, f = (k, label) => { const a = t[k] && t[k].all; return a && a.n ? `${label} ${Math.round(100 * a.hit / a.n)}% raak (${a.n}; toeval ${Math.round(100 * a.exp / a.n)}%)` : null; };
    const parts = [f('rise', 'stijgers'), f('now', 'nu'), f('src', 'bronnen'), f('event', 'events'), f('verrassing', 'verrassingen'), f('overslag', 'overslag')].filter(Boolean);
    return R(ago(L.at) > 2 * 1440 ? 'let op' : 'ok', `${L.open || 0} open, ${L.graded || 0} nagekeken${parts.length ? ' · ' + parts.join(' · ') : ' · eerste uitkomsten zodra de maanddata binnen is'} · nagekeken ${since(L.at)}`);
  } },
  { id: 'adapt', name: 'Model bijleren (maandelijks)', async check(s) {
    const A = await getJSON(s, 'learn/forecast-adapt.json', null).catch(() => null);
    if (!A || !A.fits) return R('let op', 'nog niet bijgesteld (zodra de kijklijst een nieuwe maand heeft)');
    return R('ok', Object.entries(A.fits).map(([cc, f]) => `${cc} ${f.month}: model zei ${f.said ?? '?'}%, kwam uit ${f.hit ?? '?'}% (${f.shown} stijgers) → ${f.use ? 'bijgesteld' : 'ongewijzigd'}`).join(' · '));
  } },
  { id: 'fabriek', name: 'Voorspelfabriek (toets op historie + voorspelmarkt)', async check(s) {
    const F = await getJSON(s, 'learn/fabriek.json', null).catch(() => null);
    if (!F || !F.landen) return R('let op', 'nog niet doorgerekend (uurronde, of /api/early?fabriek=1&run=1)');
    return R('ok', Object.entries(F.landen).map(([cc, r]) => { const t = r.toets || {}, tp = t.top100 || {}; return `${cc} ${r.month}: top-100 ${tp.hit ?? '?'}% raak tegen toeval ${tp.base ?? '?'}% (${tp.lift ?? '?'}×), winst ${t.winst ?? '?'}% op ${t.rijen ?? 0} nagekeken, ${(r.calls || []).length} tips`; }).join(' · '));
  } },
  { id: 'behoefte', name: 'Behoeftes (onderwerpen met alle meters)', async check(s) {
    const parts = []; for (const cc of ['NL', 'DE', 'US']) { const B = await getJSON(s, `behoefte/${cc}.json`, null).catch(() => null); if (B) parts.push(`${cc}: ${B.behoeftes} behoeftes uit ${B.termen} termen, ${since(B.at)}${B.toets && B.toets.top100 ? `, top-100 ${B.toets.top100.hit}% raak (toeval ${B.toets.top100.base}%)` : ''}`); }
    return parts.length ? R('ok', parts.join(' · ')) : R('let op', 'nog niet opgebouwd (uurronde, of /api/early?behoefte=1&cc=NL&run=1)');
  } },
  { id: 'overslag', name: 'Overslag VS/DE → NL (terugtoets + voorspellijst)', async check(s) {
    const O = await getJSON(s, 'overslag/NL.json', null).catch(() => null);
    if (!O || !O.bron) return R('let op', 'nog niet doorgerekend (uurronde, of /api/early?overslag=1&run=1)');
    const parts = Object.entries(O.bron).map(([b, x]) => (x.skip ? `${b}: ${x.skip}` : `${b}→NL ${x.koppelingen} koppelingen, ${x.gevallen} gevallen, ${x.raak ?? '?'}% volgde (toeval ${x.toeval ?? '?'}%), na ± ${x.vertraging ?? '?'} mnd`));
    return R(ago(O.at) > 2 * 1440 ? 'let op' : 'ok', `${parts.join(' · ')} · ${(O.items || []).length} op de lijst · ${since(O.at)}`);
  } },
  { id: 'aanbod', name: 'Aanbod vóór vraag (nieuwe domeinen)', async check(s) {
    const A = await getJSON(s, 'aanbod/domeinen.json', null).catch(() => null);
    if (!A || !A.maand) return R('let op', 'nog niets geteld (eerste uurronde haalt de WhoisDS-lijst van gisteren)');
    const ms = Object.keys(A.maand).sort(), m = ms[ms.length - 1], M = A.maand[m];
    return R(A.check && Date.now() - Date.parse(A.check) < 3 * 864e5 ? 'ok' : 'let op', `${m}: ${M.dagen.length} dagen, ${M.namen} nieuwe domeinen, ${Object.keys(M.tel).length} termen geraakt${(A.fouten || []).length ? ' · fout: ' + A.fouten[0] : ''}`);
  } },
  { id: 'extra', name: 'Extra gratis bronnen', async check(s) {
    const L = await getJSON(s, 'ledger/summary.json', null).catch(() => null), src = (L && L.totals && L.totals.src && L.totals.src.src) || {};
    const names = { mastodon: 'Mastodon', steam: 'Steam', hf: 'Hugging Face', off: 'Open Food Facts', rdw: 'RDW', bluesky: 'Bluesky', gtrend: 'Google trending', apple: 'Apple', bol: 'bol' };
    const tested = Object.entries(src).filter(([, v]) => v.n >= 20).map(([k, v]) => `${names[k] || k} ${Math.round(100 * v.hit / v.n)}% (toeval ${Math.round(100 * v.exp / v.n)}%)`);
    return R('ok', `Mastodon, Steam, Hugging Face, Open Food Facts, RDW, Manifold live; ${tested.length ? 'getoetst: ' + tested.join(', ') : 'toets per bron loopt (eerste uitkomsten na de volgende maanddata)'}`);
  } },
  { id: 'bingnow', name: 'Bing als gratis nu-signaal (toets)', async check(s) {
    const { bingNowState, MIN_N, MIN_AGREE } = await import('./bingnow.js'), st = await bingNowState(s), cc = Object.entries(st);
    if (!process.env.BING_WEBMASTER_KEY) return R('wacht', 'BING_WEBMASTER_KEY ontbreekt');
    if (!cc.length) return R('let op', 'toets start bij de volgende nachtelijke opbouw');
    return R('ok', cc.map(([k, c]) => `${k}: ${c.n} vergeleken, ${c.n ? Math.round(100 * c.agree / c.n) : 0}% gelijk met Google → ${c.n >= MIN_N && c.agree / c.n >= MIN_AGREE ? 'Bing in gebruik' : 'nog betaald (DataForSEO)'}`).join(' · '));
  } },
  { id: 'bing-zoekvragen', name: 'Bing-zoekvragen van eigen websites', async check(s) {
    const { BING_ZOEKVRAGEN_STAND } = await import('./bing-website.js');
    const b = await getJSON(s, BING_ZOEKVRAGEN_STAND, null).catch(() => null);
    if (!process.env.BING_WEBMASTER_KEY) return R('wacht', 'Bing Webmaster Tools wacht op toegang');
    if (!b) return R('let op', 'nog geen dagelijkse controle');
    return R(!b.sites || ago(b.t) > 36 * 60 ? 'let op' : 'ok', `${b.gemeten} sites, ${b.zoekvragen} zoekvragen · gecontroleerd ${since(b.t)}`);
  } },
  { id: 'gsc', name: 'Search Console eigen sites (gratis Google-bron)', async check(s) {
    const G = await getJSON(s, 'gsc/latest.json', null).catch(() => null);
    if (!G) return R('let op', 'nog niet opgehaald (uurronde, één keer per dag via hjdk-api /api/gsc?op=radar)');
    if (G.error) return R('fout', G.error);
    return R(ago(G.at) > 2 * 1440 ? 'let op' : 'ok', `${(G.sites || []).length} sites, ${(G.sites || []).reduce((t, x) => t + (x.rows || 0), 0)} zoekvragen per land, ${(G.risers || []).length} duidelijk stijgend (naar het voorspellingsboek) · ${since(G.at)}`);
  } },
  { id: 'early', name: 'Vroege signalen', async check(s) {
    const { latestEarly } = await import('./earlydata.js'), E = await latestEarly(s).catch(() => null);
    if (!E) return R('fout', 'geen uitkomst');
    const old = ago(E.made || E.at || (E.day ? E.day + 'T12:00:00Z' : null)) > 3 * 1440;
    return R(old ? 'let op' : 'ok', `data t/m ${E.month}, doorgerekend ${E.day}, ${E.items.length} getoond`);
  } },
  { id: 'wildcards', name: 'Wildcards (trackrecord)', async check(s) { const st = await getJSON(s, 'wild/state.json', null).catch(() => null); return st ? R('ok', `laatst nagekeken ${since(st.checked || st.at)}`) : R('let op', 'nog niet nagekeken'); } },
  { id: 'coming', name: 'Komende momenten (beleid, lanceringen)', async check(s) {
    const L = await getJSON(s, 'launches/all.json', null).catch(() => null), G = await getJSON(s, 'regulation/US.json', null).catch(() => null);
    const old = d => !d || Date.now() - Date.parse(d) > 9 * 864e5;
    return R(old(L && L.day) || old(G && G.day) ? 'let op' : 'ok', `lanceringen ${L ? `${L.day} (${(L.items || []).length})` : 'nog niet'} · beleid VS ${G ? `${G.day} (${(G.items || []).length})` : 'nog niet'}`);
  } },
  { id: 'moment', name: 'Momenten (nieuwjaar: frisse start, Lasting Change)', async check(s) {
    const { momentStand, MOMENTEN, seizoen } = await import('./moment.js');
    if (seizoen(MOMENTEN.nieuwjaar) == null) return R('ok', 'nieuwjaar buiten seizoen (actief 10 nov – 13 feb)');
    const S = await momentStand(s, 'nieuwjaar');
    if (!S) return R('let op', 'nog niet doorgerekend (cron /api/moment 06:35–12:35 UTC)');
    const p = S.producten[0], b = S.hoofd && S.bronnen[S.hoofd], l = b && b.live, f = S.fouten || [];
    return R(ago(S.at) > 30 * 60 || f.length ? 'let op' : 'ok', `${S.dag}: ${p ? `${p.naam} fase ${p.fase}, budget ${Math.round(p.budget * 100)}%` : ''}${b ? ` · verwacht open ${b.opent && b.opent.dag}, piek ${(b.piekband || []).join(' t/m ')} (${b.naam})` : ' · nog geen curve'}${l ? ` · dit jaar: ${l.oordeel}` : ''}${S.voorspelling ? ' · voorspelling vastgelegd' : ''}${f.length ? ` · fouten: ${f.join('; ').slice(0, 120)}` : ''} · pagina /moment, tekst /api/moment?format=text`);
  } },
  { id: 'events', name: 'Events (voorspellingsmarkten)', async check(s) {
    const e = await getJSON(s, 'events/latest.json', null).catch(() => null), today = new Date().toISOString().slice(0, 10);
    return e ? R(e.day === today ? 'ok' : 'let op', `${e.day}: ${(e.items || []).length} gebeurtenissen uit ${e.scanned || '?'} vragen${(e.errors || []).length ? ` · fouten: ${e.errors.join('; ').slice(0, 80)}` : ''}`) : R('let op', 'nog niet opgebouwd');
  } },
  { id: 'fill', name: 'Teksten door Claude (geen AI Gateway)', async check(s) {
    const d = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10), f = await getJSON(s, `fill/applied-${d}.json`, null).catch(() => null);
    if (process.env.ANTHROPIC_API_KEY) return R('ok', `Vercel schrijft de teksten zelf (eigen Anthropic-sleutel, rechtstreeks, goedkoopste model)${f ? ` · ook Claude-teksten toegepast ${since(f.at)}` : ''}`);
    return f ? R('ok', `${d}: ${f.res ? `${f.res.items} onderwerpen, ${f.res.rise} stijgers, ${f.res.today} vandaag, ${f.res.events} events` : ''} · toegepast ${since(f.at)}`) : R('let op', `${d}: nog niet ingevuld · wacht op ANTHROPIC_API_KEY in Vercel (dan schrijft Vercel ze zelf), of fill/${d}.json op tak fill`);
  } },
  { id: 'gaps', name: 'AI gaps (antwoorden van AI-assistenten)', async check(s) {
    const L = await getJSON(s, 'gaps/latest.json', null).catch(() => null);
    if (!L || !(L.items || []).length) return R('let op', 'nog niets gevraagd · GET /api/gaps geeft de vragen, antwoorden als gaps/<dag>.json op tak fill');
    const c = L.counts || {};
    // melding (Henkjan 19 nov: "40 hoeft niet perse maar melding vind ik fijn"): dagrem van de andere AI's geraakt = let op
    const oc = await getJSON(s, `gaps/others-${new Date().toISOString().slice(0, 10)}.json`, null).catch(() => null), cap = Math.max(0, +(process.env.AI_GAPS_MAX_DAY || 40)), hit = !!(oc && oc.n >= cap);
    return R(hit || ago(L.at) > 3 * 1440 ? 'let op' : 'ok', `${hit ? `DAGREM GERAAKT: ${oc.n} vragen aan andere AI's vandaag (max ${cap}) · ` : oc ? `${oc.n} vragen aan andere AI's vandaag · ` : ''}${L.items.length} onderwerpen · ${c.open || 0} zonder namen, ${c.generic || 0} alleen grote winkels, ${c.unclear || 0} zonder eerste keus, ${c.taken || 0} met favoriet · ${L.items.filter(r => r.level !== 'taken' && r.level !== 'misread' && !r.guide).length} gaten zonder eigen keuzehulp · andere AI's ${process.env.AI_GAPS_GATEWAY === 'on' || process.env.AI_GATEWAY === 'on' ? `aan, ${L.items.filter(r => r.others).length} gaten nagevraagd` : 'uit (AI_GATEWAY of AI_GAPS_GATEWAY)'} · ${L.model} · ${since(L.at)}`);
  } },
  { id: 'mine', name: 'Mijn bedrijf', async check(s) { const ix = (await getJSON(s, 'mine/index.json', null).catch(() => null)) || []; return R('ok', `${ix.length} gevolgde bedrijven`); } },
  { id: 'compete', name: 'Concurrenten en gaten', async check() { return R('ok', 'op verzoek per bedrijf, één keer per week bewaard'); } },
  { id: 'feed', name: 'Yoors-feed in Merchant Center', async check(s) {
    const m = await getJSON(s, 'feed/yoors-NL-meta.json', null).catch(() => null), t = (await getJSON(s, 'feed/yoors-titles-NL.json', null).catch(() => null)) || {};
    return m ? R(ago(m.at) > 26 * 60 ? 'let op' : 'ok', `${m.n} producten, ververst ${since(m.at)}${m.skipped && m.skipped.length ? ` · ${m.skipped.length} pagina's overgeslagen` : ''} · ${Object.keys(t).length} titels met zoektermen`) : R('let op', `feed-stand nog niet bewaard · ${Object.keys(t).length} titels met zoektermen`);
  } },
  { id: 'prices', name: 'Marktprijzen Yoors (prijsadvies)', async check(s) {
    const st = await getJSON(s, 'prices/yoors-state.json', null).catch(() => null);
    return st ? R('ok', `${st.done || 0} vergeleken, ${Object.keys(st.pending || {}).length} wachten, nog ${st.left ?? '?'} te doen`) : R('let op', 'nog niet gestart');
  } },
  { id: 'keepa', name: 'Keepa (Amazon-historie en -prijzen)', async check(s) {
    const { keepaReady, keepaState } = await import('./keepa.js');
    if (!keepaReady()) return R('wacht', 'KEEPA_KEY ontbreekt');
    const st = await keepaState(s).catch(() => ({}));
    return R('ok', `${st.done || 0} termen opgehaald, rij: ${Object.entries(st.left || {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'leeg'}, laatst ${since(st.last)}`);
  } },
  { id: 'amazonsales', name: 'Amazon gekocht vorige maand', async check(s) { const st = await getJSON(s, 'amzsales/state.json', null).catch(() => null); return st ? R('ok', `maand ${st.month || '?'} · ${Object.keys(st.open || {}).length} open taken · ${st.got || 0} opgehaald`) : R('let op', 'nog niet gestart'); } },
  { id: 'bol', name: 'Populair op bol.com', async check(s, x) { const l = x.loop && x.loop.summary && x.loop.summary.bol; return R('ok', l ? `laatste ronde: ${JSON.stringify(l).slice(0, 80)}` : 'dagelijkse momentopname'); } },
  { id: 'check', name: 'Idee-check', async check() { return R('ok', 'op verzoek (/check, connector)'); } },
  { id: 'news', name: 'Nieuwsophaler (Railway, GDELT)', async check() {
    const p = process.env.GDELT_PROXY; if (!p) return R('wacht', 'nog niet op Railway gezet (GDELT_PROXY ontbreekt)');
    try { const r = await fetch(`${p.replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(5000) }); const j = await r.json(); return R(r.ok ? 'ok' : 'fout', `${j.fetched || 0} opgehaald, ${j.errors || 0} fouten`); } catch (e) { return R('fout', `niet bereikbaar: ${String(e.message || e).slice(0, 60)}`); }
  } },
  { id: 'sources', name: 'Koppelingen met sleutel', async check() {
    const k = { Bing: 'BING_WEBMASTER_KEY', YouTube: 'YOUTUBE_API_KEY', Meta: 'META_AD_TOKEN', Keepa: 'KEEPA_KEY', Nieuws: 'GDELT_PROXY', Paddle: 'PADDLE_API_KEY', Mail: 'RESEND_API_KEY',
      'Google Shopping-bestsellers': 'MERCHANT_API_KEY', 'USPTO-merkaanvragen': 'USPTO_API_KEY', 'Copernicus seizoensweer en pollen': 'CDS_API_KEY' };
    const miss = Object.entries(k).filter(([, v]) => !process.env[v]).map(([n]) => n);
    return R(miss.length ? 'wacht' : 'ok', miss.length ? `nog niet ingesteld: ${miss.join(', ')}` : 'alles ingesteld');
  } },
  { id: 'learning', name: 'Leren (kliks, feedback, uitkomsten)', async check(s, x) { return x.loop ? R(ago(x.loop.at) > 3 * 60 ? 'fout' : 'ok', `uurronde ${since(x.loop.at)}`) : R('let op', 'nog geen hartslag van de uurronde'); } },
  { id: 'accounts', name: 'Inloggen en abonnement', async check() { return R(process.env.PADDLE_API_KEY ? 'ok' : 'wacht', process.env.PADDLE_API_KEY ? 'betalen ingesteld' : 'betalen nog niet live (Paddle-sleutels, domein)'); } },
  { id: 'connector', name: 'Connector voor andere chats', async check() { return R('ok', '/mcp?key=<teamsleutel>'); } },
  { id: 'handover', name: 'Overdracht', async check() { return R('ok', 'live, deze pagina'); } },
  { id: 'tools', name: 'Onderzoek en toetsen', async check() { return R('ok', 'alleen voor de eigenaar'); } },
];

export async function componentStatus(store) {
  const [warm, loop] = await Promise.all(['warm', 'loop'].map(j => getJSON(store, `status/${j}.json`, null).catch(() => null)));
  let demandDay = null; try { const m = await getJSON(store, 'demand/meta.json', null); demandDay = m && m.day; } catch {}
  const x = { warm, loop, demandDay };
  const rows = await Promise.all(COMPONENTS.map(async c => { try { return { id: c.id, name: c.name, ...(await c.check(store, x)) }; } catch (e) { return { id: c.id, name: c.name, level: 'fout', line: String(e.message || e).slice(0, 100) }; } }));
  return { jobs: { warm: warm ? since(warm.at) : 'nooit', loop: loop ? since(loop.at) : 'nooit' }, rows };
}


