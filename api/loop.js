// Elk uur (Vercel Cron): gebeurtenissen optellen en de kansen van de varianten opnieuw verdelen.
import { getStore } from '../lib/store.js';
import { runLoop } from '../lib/learn.js';
import { aggregate } from '../lib/signals.js';
import { bolSnapshot } from '../lib/bolpop.js';
import { autoEarly } from '../lib/earlydata.js';
import { dailyWild } from '../lib/wildcards.js';
import { amazonSales } from '../lib/amazonsales.js';
import { feedTitles } from '../lib/feedopt.js';
import { gatewayToken } from '../lib/ai.js';

export default async function handler(req, res) {
  const store = getStore();
  if (!store) return res.status(200).json({ ok: false, reason: 'no storage yet (connect a Blob store in Vercel)' });
  try { const todayin = await (await import('../lib/todayin.js')).todayinSignals(store).then(x => ({ rows: x.rows.length, updated: x.updated })).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    const sig = await aggregate(store).catch(e => ({ error: String(e.message || e) })); const bol = await bolSnapshot(store).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // gratis, één keer per dag
    const early = await autoEarly(store).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // vroege signalen: dagelijks doorrekenen, nieuwe termen ophalen, maandelijks vers
    const wild = await dailyWild(store).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // wildcards nakijken (gratis)
    const amzSales = await amazonSales(store).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // Amazon gekocht vorige maand (maandelijks)
    const heavy = early && (early.refresh || early.pending || early.grow); // zwaar uur: titels het volgende uur
    // Leren (13 nov 2026): voorspellingsboek nakijken (dagelijks, gratis) en de kansen bijstellen op de nieuwste maand (maandelijks, gratis)
    const ledger = heavy ? { wait: 'busy hour' } : await (await import('../lib/ledger.js')).gradeLedger(store).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    const adapt = heavy ? { wait: 'busy hour' } : await (await import('../lib/adapt.js')).adaptForecast(store).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    // Voorspelfabriek (21 nov 2026): terugtoets op de historie + interne voorspelmarkt, één land per ronde bij een nieuwe datamaand (gratis)
    const fabriek = heavy ? { wait: 'busy hour' } : await (await import('../lib/fabriek.js')).fabriekRonde(store).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    // Behoeftes (21 nov 2026): termen gegroepeerd per onderwerp met alle meters en een eigen voorspelling; één land per ronde, dagelijks
    const behoefte = heavy || (fabriek && fabriek.fabriek && fabriek.fabriek !== 'up to date') ? { wait: 'busy hour' } : await (await import('../lib/behoefte.js')).behoefteRonde(store, { oidc: String(req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || '') }).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    // Overslag (24 nov 2026): stijgt in de VS of DE, nog niet in NL; één keer per dag, gratis (alleen lezen en rekenen)
    const overslag = heavy || (fabriek && fabriek.fabriek && fabriek.fabriek !== 'up to date') || (behoefte && behoefte.behoefte && behoefte.behoefte !== 'up to date') ? { wait: 'busy hour' } : await (await import('../lib/overslag.js')).overslagRonde(store).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    // Aanbod vóór vraag: nieuw geregistreerde domeinen per zoekterm (WhoisDS, gratis, één keer per dag)
    const aanbod = await (await import('../lib/aanbod.js')).aanbodDag(store).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    // Search Console van alle eigen sites via hjdk-api (gratis Google-bron, één keer per dag; eigen Vercel OIDC-token als bewijs)
    const gsc = heavy ? { wait: 'busy hour' } : await (await import('../lib/gscfeed.js')).gscDaily(store, String(req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || '')).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    const bingZoek = heavy ? { wait: 'busy hour' } : await (await import('../lib/bing-website.js')).bingZoekvragenDag(store).catch(() => ({ status: 'bronfout' }));
    const feedOpt = heavy ? { wait: 'busy hour' } : await feedTitles(store, 'yoors', 'NL', { token: gatewayToken(req) }).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // Yoors-titels met radar-zoektermen (tot alles klaar is)
    const { shopPrices } = await import('../lib/prices.js'); // marktprijzen per Yoors-product (bol, Amazon.nl, Amazon.de) voor het prijsadvies
    const prices = heavy ? { wait: 'busy hour' } : await shopPrices(store, 'yoors', { token: gatewayToken(req) }).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    const { keepaCollect } = await import('../lib/keepa.js'); // Keepa: Amazon-historie per zoekterm, binnen de tokens van het uur
    const keepa = heavy ? { wait: 'busy hour' } : await keepaCollect(store, { max: 110 }).catch(e => ({ error: String(e.message || e).slice(0, 120) }));
    const bing = await (await import('../lib/bingsubmit.js')).bingIndienen(store, 'yoors', { max: 2000 }).catch(e => ({ error: String(e.message || e).slice(0, 120) })); // Yoors-productpagina's bij Bing (dagquotum, elke URL één keer)
    const out = { ok: true, signals: sig, todayin, bol, early, wild, ledger, adapt, fabriek, behoefte, overslag, aanbod, gsc, amzSales, feedOpt, prices, keepa, bing, bingZoek, ...(await runLoop(store)) };
    const { heartbeat } = await import('../lib/components.js'); await heartbeat(store, 'loop', out); // hartslag voor de overdracht
    res.status(200).json(out); }
  catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
}

