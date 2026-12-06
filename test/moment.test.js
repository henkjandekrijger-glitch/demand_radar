import test from 'node:test';
import assert from 'node:assert/strict';
import { MOMENTEN, seizoen, stijging, timing, curve, live, fase, bereken, rangPerDag, voorspelling, nakijken, momentTekst } from '../lib/moment.js';

const m = MOMENTEN.nieuwjaar, DAG = 864e5, iso = t => new Date(t).toISOString().slice(0, 10);
// Een jaar met de golf: gewone stand tot 26 dec, 5× van 28 dec t/m 6 jan, daarna terug.
const golf = (y, basis, hoog, tot = m.tot) => { const p = {}; for (let d = m.van; d <= tot; d++) p[iso(m.anker(y) + d * DAG)] = d >= 3 && d <= 12 ? hoog : basis; return p; };

test('seizoen: actief rond de jaarwisseling, buiten seizoen in de zomer', () => {
  assert.equal(seizoen(m, Date.UTC(2026, 11, 6)), 2026);
  assert.equal(seizoen(m, Date.UTC(2027, 0, 20)), 2026);
  assert.equal(seizoen(m, Date.UTC(2026, 6, 1)), null);
});

test('stijging en timing van één golf', () => {
  const s = stijging(m, 2025, golf(2025, 100, 500));
  assert.equal(s[-20], 1); assert.equal(s[5], 5);
  const r = stijging(m, 2025, golf(2025, 90000, 18000), true); // rang: lager = beter
  assert.equal(r[5], 5);
  const t = timing(s, 1.5);
  assert.equal(t.open, 2); assert.equal(t.uit, 14); assert.ok(t.max >= 5);
  assert.equal(stijging(m, 2025, { '2025-12-01': 100 }), null); // te weinig dagen voor een gewone stand
});

test('curve over drie jaar, dit jaar, fase en voorspelling', () => {
  const reeks = (key, laag, b, h) => ({ bron: laag ? 'kopen' : 'zoeken', key, laag, jaren: { 2023: golf(2023, b, h), 2024: golf(2024, b, h), 2025: golf(2025, b, h) } });
  const rs = [reeks('a', true, 90000, 15000), reeks('b', true, 50000, 10000), reeks('c', false, 40, 120), reeks('d', false, 20, 70)];
  const cv = curve(m, rs, [2023, 2024, 2025]);
  assert.ok(cv.kopen && cv.zoeken);
  assert.equal(cv.kopen.open.mid, 2); assert.deepEqual(cv.kopen.piekband, [3, 12]);
  // dit jaar: tot 6 december (dag -19), gewone stand
  for (const r of rs) r.jaren[2026] = Object.fromEntries(Object.entries(golf(2026, r.laag ? 90000 : 40, r.laag ? 15000 : 120)).filter(([s]) => s < '2026-12-06'));
  const lv = live(m, 2026, rs, cv, -19);
  assert.equal(lv.kopen.oordeel, 'gewone stand');
  assert.equal(fase(cv.kopen, lv.kopen, -19).fase, 'voor');
  assert.equal(fase(cv.kopen, lv.kopen, -1).fase, 'warm');
  assert.equal(fase(cv.kopen, lv.kopen, 2).fase, 'open');
  assert.equal(fase(cv.kopen, null, 5).fase, 'piek');
  assert.equal(fase(cv.kopen, null, 13).fase, 'uitdoven'); assert.equal(fase(cv.kopen, null, 14).fase, 'uit');
  // zwakker dan vorige jaren komt in het advies
  assert.match(fase(cv.kopen, { oordeel: 'zwakker dan vorige jaren' }, 5).advies, /niet verder opschalen/);
});

test('bereken: van ruwe data naar stand, voorspelling en nakijken', () => {
  const D = { wiki: {}, trends: {}, woorden: { US: { lijst: ['new year new me 2027'], nieuw: [] } }, keepa: { US: { producten: {} } } };
  for (const [i, b] of [[1, 90000], [2, 40000], [3, 70000]]) D.keepa.US.producten['ASIN' + i] = { punten: { ...golf(2023, b, b / 6), ...golf(2024, b, b / 6), ...golf(2025, b, b / 6), ...Object.fromEntries(Object.entries(golf(2026, b, b / 6)).filter(([s]) => s < '2026-12-06')) } };
  D.keepa.US.producten.B0F1SM1L5J = { punten: { ...golf(2025, 90000, 12000), '2026-12-05': 1050000, '2026-12-01': 1000000, '2026-12-02': 1000000, '2026-12-03': 1000000, '2026-12-04': 1000000 } };
  const S = bereken(m, 'nieuwjaar', 2026, D, new Date(Date.UTC(2026, 11, 6, 8)));
  assert.equal(S.hoofd, 'kopen'); assert.equal(S.vandaag, -19);
  assert.equal(S.bronnen.kopen.reeksen, 3); // eigen product niet in de mand
  const lc = S.producten[0];
  assert.equal(lc.fase, 'voor'); assert.equal(lc.opent, '2026-12-27'); assert.equal(lc.eigen.rangNu, 1050000); assert.equal(lc.eigen.vorigJaarPiek.keer, 7.5);
  const V = voorspelling(S, 2026);
  assert.deepEqual(V.regels.opent, ['2026-12-26', '2026-12-28']);
  // na het venster: dezelfde golf dit jaar = alles raak
  for (const p of Object.values(D.keepa.US.producten)) Object.assign(p.punten, Object.fromEntries(Object.entries(golf(2026, 90000, 15000))));
  const S2 = bereken(m, 'nieuwjaar', 2026, D, new Date(Date.UTC(2027, 1, 4, 8)));
  assert.equal(nakijken(V, S2).score, '4/4');
  assert.match(momentTekst(S), /Lasting Change Workbook: fase VOOR/);
});

test('Keepa-trap naar rang per dag', () => {
  const kt = s => Date.parse(s) / 60000 - 21564000; // ms → Keepa-minuten
  const r = rangPerDag([kt('2025-12-26T19:28:00Z'), 50815, kt('2025-12-27T19:32:00Z'), 16333, kt('2025-12-28T23:52:00Z'), 11914], ['2025-12-26', '2025-12-27', '2025-12-28', '2025-12-29']);
  assert.deepEqual(r, { '2025-12-27': 50815, '2025-12-28': 16333, '2025-12-29': 11914 });
});

test('controle: de rangverschuiving van alle boeken gaat eraf', async () => {
  const { controleStijging, gecorrigeerd } = await import('../lib/moment.js');
  const jaren = [2025], pj = p => ({ 2025: p });
  const ctrl = [1, 2, 3].map(i => pj(golf(2025, 1000 * i, 500 * i))); // alle boeken 2× betere rang na de kerst
  const cs = controleStijging(m, jaren, ctrl);
  assert.equal(cs[2025][5], 2); assert.equal(cs[2025][-20], 1);
  const gelijk = gecorrigeerd(m, pj(golf(2025, 90000, 45000)), cs), sterker = gecorrigeerd(m, pj(golf(2025, 90000, 15000)), cs);
  assert.equal(stijging(m, 2025, gelijk[2025], true)[5], 1); // net zo veel als alle boeken: geen eigen golf
  assert.equal(stijging(m, 2025, sterker[2025], true)[5], 3); // 6× tegen 2× = 3× eigen golf
  assert.deepEqual(gecorrigeerd(m, pj({ a: 1 }), {}), pj({ a: 1 }));
});
