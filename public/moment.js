// Momentenpagina: leest /api/moment en tekent fase, golf, timing, woorden en voorspelling.
(async () => {
  const $ = id => document.getElementById(id), esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const id = new URLSearchParams(location.search).get('id') || 'nieuwjaar';
  const dm = s => (s ? `${s.slice(8, 10)}-${s.slice(5, 7)}` : '?');
  const FASE = { voor: 'Nog niet', warm: 'Warm', open: 'Open', piek: 'Piek', uitdoven: 'Uitdoven', uit: 'Voorbij' };
  let S;
  try { S = await (await fetch(`/api/moment?id=${encodeURIComponent(id)}`)).json(); } catch { S = null; }
  if (!S || S.ready === false || !S.bronnen) { $('producten').innerHTML = '<p>Dit moment wordt nog voor het eerst doorgerekend.</p>'; return; }
  $('naam').textContent = S.naam; $('zin').textContent = `“${S.zin}”: de golf rond ${dm(S.anker)}, per dag gemeten.`;
  const dag = d => { const t = Date.parse(S.anker + 'T00:00:00Z') + d * 864e5; return new Date(t).toISOString().slice(0, 10); };
  // per product: fase, budget, advies
  $('producten').innerHTML = S.producten.map(p => `<div class="fase"><p class="f">${esc(FASE[p.fase] || p.fase)} <span>· ${esc(p.naam)}</span></p>
    <p>Budget: <b>${Math.round(p.budget * 100)}%</b> van het maximum. ${esc(p.advies)}</p>
    <p>${p.opent && p.opent > S.dag ? `Opent over <b>${Math.round((Date.parse(p.opent) - Date.parse(S.dag)) / 864e5)} dagen</b>. ` : ''}Verwacht: venster open <b>${dm(p.opent)}</b>, piek <b>${dm(p.piekVan)} t/m ${dm(p.piekTot)}</b>, voorbij <b>${dm(p.uit)}</b>.</p>
    ${p.eigen && p.eigen.rangNu ? `<p>Amazon-rang nu ${Number(p.eigen.rangNu).toLocaleString('nl-NL')}${p.eigen.vorigJaarPiek ? ` · vorig jaar ${String(p.eigen.vorigJaarPiek.keer).replace('.', ',')}× zo goed als begin december, op ${dm(p.eigen.vorigJaarPiek.dag)}` : ''}.</p>` : ''}</div>`).join('');
  // grafiek per bron
  const bronnen = Object.keys(S.bronnen);
  let actief = S.hoofd || bronnen[0];
  const teken = () => {
    const b = S.bronnen[actief], ds = Object.keys(b.curve).map(Number).sort((a, c) => a - c);
    const live = b.live ? Object.entries(b.live.dagen).map(([d, v]) => [+d, v]) : [];
    const max = Math.max(2, ...ds.map(d => b.curve[d][2] || 0), ...live.map(x => x[1])) * 1.05, lo = ds[0], hi = ds[ds.length - 1];
    const W = 860, H = 300, L = 40, R = 10, T = 10, B = 30, x = d => L + (d - lo) / (hi - lo) * (W - L - R), y = v => T + (1 - v / max) * (H - T - B);
    const pad = pts => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
    const band = pad(ds.map(d => [d, b.curve[d][2]])) + ds.slice().reverse().map(d => `L${x(d).toFixed(1)},${y(b.curve[d][0]).toFixed(1)}`).join('') + 'Z';
    const ticks = ds.filter(d => (Date.parse(dag(d)) / 864e5) % 7 === 3);
    const yt = [1, 2, 4, 6, 8, 12, 16, 24].filter(v => v < max);
    $('grafiek').innerHTML = `<svg class="cv" viewBox="0 0 ${W} ${H}" role="img" aria-label="Golf per dag">
      ${yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(v) + 5}" text-anchor="end" font-size="13" fill="var(--ink)">${v}×</text>`).join('')}
      <line x1="${L}" x2="${W - R}" y1="${y(S.drempel)}" y2="${y(S.drempel)}" stroke="var(--accent)" stroke-dasharray="4 4"/>
      <path d="${band}" fill="var(--accent-soft)"/>
      <path d="${pad(ds.map(d => [d, b.curve[d][1]]))}" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
      ${live.length ? `<path d="${pad(live)}" fill="none" stroke="var(--ink)" stroke-width="2.5"/>` : ''}
      ${S.vandaag >= lo && S.vandaag <= hi ? `<line x1="${x(S.vandaag)}" x2="${x(S.vandaag)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-dasharray="2 4"/><text x="${x(S.vandaag) + 4}" y="${T + 14}" font-size="13" fill="var(--ink)">vandaag</text>` : ''}
      ${ticks.map(d => `<text x="${x(d)}" y="${H - 8}" text-anchor="middle" font-size="13" fill="var(--ink)">${dm(dag(d))}</text>`).join('')}
    </svg>`;
    $('tabs').innerHTML = bronnen.map(k => `<button class="${k === actief ? 'on' : ''}" data-k="${k}">${esc(S.bronnen[k].naam)} · ${S.bronnen[k].reeksen}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach(el => el.onclick = () => { actief = el.dataset.k; teken(); });
  };
  teken();
  // wanneer: per bron en per jaar
  const rij = (n, o, p, u, k) => `<tr><td>${n}</td><td>${o}</td><td>${p}</td><td>${u}</td><td>${k}</td></tr>`;
  $('wanneer').innerHTML = `<table><tr><th>Bron</th><th>Open</th><th>Piek</th><th>Voorbij</th><th>Sterkte</th></tr>${bronnen.map(k => {
    const b = S.bronnen[k], l = b.live;
    return rij(`<b>${esc(b.naam)}</b>${l ? `<br>dit jaar: ${esc(l.oordeel)}` : ''}`, b.opent ? `${dm(b.opent.dag)}<br>(${dm(b.opent.van)}–${dm(b.opent.tot)})` : '–', b.piekband ? `${dm(b.piekband[0])} t/m ${dm(b.piekband[1])}` : '–', b.uit ? `${dm(b.uit.dag)}<br>(${dm(b.uit.van)}–${dm(b.uit.tot)})` : '–', b.piekKeer ? `${String(b.piekKeer).replace('.', ',')}×` : '–')
      + Object.entries(b.jaren).map(([j, t]) => rij(`${j}/${+j + 1}`, dm(t.opent), dm(t.piek), dm(t.uit), t.keer ? `${String(t.keer).replace('.', ',')}×` : '–')).join('');
  }).join('')}</table>`;
  // woorden
  $('woorden').innerHTML = Object.entries(S.woorden || {}).map(([cc, w]) => `<p><b>${cc}</b></p><ul class="wd">${w.lijst.map(s => `<li class="${w.nieuw.includes(s) ? 'n' : ''}">${esc(s)}</li>`).join('')}</ul>`).join('') || '<p>Nog niet opgehaald.</p>';
  // voorspelling
  const V = S.voorspelling;
  $('voorspelling').innerHTML = V ? `<p>Vastgelegd op ${dm(V.gemaakt.slice(0, 10))}, op ${esc(S.bronnen[V.bron] ? S.bronnen[V.bron].naam : V.bron)}: open tussen ${dm(V.regels.opent && V.regels.opent[0])} en ${dm(V.regels.opent && V.regels.opent[1])}, piek tussen ${dm(V.regels.piek && V.regels.piek[0])} en ${dm(V.regels.piek && V.regels.piek[1])}, voorbij tussen ${dm(V.regels.uit && V.regels.uit[0])} en ${dm(V.regels.uit && V.regels.uit[1])}, piek minstens ${String(V.regels.piekMinstens).replace('.', ',')}×.</p>${V.uitkomst ? `<p><b>Nagekeken: ${esc(V.uitkomst.score)} raak.</b></p>` : '<p>Wordt nagekeken als het venster voorbij is.</p>'}` : '<p>Wordt vastgelegd vóór het venster opengaat.</p>';
  $('meta').textContent = `Stand ${dm(S.dag)} · dag ${S.vandaag} t.o.v. ${dm(S.anker)} · per dag gemeten: Amazon-rang (Keepa), Google Trends, Wikipedia, Google-suggesties.`;
})();
