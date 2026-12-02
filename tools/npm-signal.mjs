// Trial only: worldwide npm download growth for developer-tool demand.
// Do not use in forecast or imply unique buyers. Validate against held-out search volumes first.
// Source: https://github.com/npm/registry/blob/main/docs/download-counts.md
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const DAY = 864e5;
export const PACKAGES = ['ai','langchain','typescript','vite','next','react','playwright','astro','tailwindcss','zod','fastify','drizzle-orm'];
const iso = t => new Date(t).toISOString().slice(0,10);
export function windows(now = Date.now()) {
  const end = Date.parse(iso(now)) - 3 * DAY; // skip two most recent complete days
  return Array.from({length:56}, (_,i) => iso(end-(55-i)*DAY));
}
export function score(body, days, name) {
  if (body?.package !== name || !Array.isArray(body.downloads) || body.downloads.length !== days.length) return null;
  const byDay = new Map();
  for (const r of body.downloads) {
    if (!days.includes(r.day) || byDay.has(r.day) || !Number.isSafeInteger(r.downloads) || r.downloads < 0) return null;
    byDay.set(r.day,r.downloads);
  }
  if (days.some(d => !byDay.has(d))) return null;
  const sum = ds => ds.reduce((s,d) => s+byDay.get(d),0);
  const prior = sum(days.slice(0,28)), recent = sum(days.slice(28));
  const ratio = prior >= 1000 ? recent/prior : null;
  return {package:name,prior,recent,ratio,signal:ratio !== null && ratio>=1.3,scope:'WW',source:'npm-downloads',start:days[0],end:days.at(-1)};
}
export async function collect(now=Date.now(), fetcher=fetch) {
  const days = windows(now), rows=[], failures=[];
  for (const name of PACKAGES) {
    const url=`https://api.npmjs.org/downloads/range/${days[0]}:${days.at(-1)}/${encodeURIComponent(name)}`;
    try {
      const response=await fetcher(url,{signal:AbortSignal.timeout(8000)});
      if(!response.ok) throw new Error(`HTTP ${response.status}`);
      const row=score(await response.json(),days,name);
      if(!row) throw new Error('incomplete or invalid dates');
      rows.push({...row,url});
    } catch(e) { failures.push({package:name,reason:String(e.message||e)}); }
  }
  return {trial:true,days:[days[0],days.at(-1)],rows,failures,coverage:rows.length/PACKAGES.length};
}
export function selfTest() {
  const days=windows(Date.parse('2026-12-02T14:00:00Z'));
  assert.equal(days.length,56); assert.equal(days.at(-1),'2026-11-29');
  const body={package:'ai',downloads:days.map((day,i)=>({day,downloads:i<28?100:140}))};
  assert.equal(score(body,days,'ai').ratio,1.4);
  assert.equal(score(body,days,'ai').signal,true);
  assert.equal(score({...body,downloads:body.downloads.slice(1)},days,'ai'),null);
  assert.equal(score({...body,downloads:[...body.downloads.slice(1),body.downloads[1]]},days,'ai'),null);
  assert.equal(score({...body,downloads:body.downloads.map(r=>({...r,downloads:1}))},days,'ai').ratio,null);
  assert.equal(score(body,days,'wrong'),null);
  console.log('8 fixture assertions passed');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if(process.argv.includes('--self-test')) selfTest();
  else console.log(JSON.stringify(await collect(),null,2));
}
