// First-party Todayin demand signals. Reuse api/loop and private Blob; no research calls, cron or credentials.
export const TODAYIN_PATH = 'signals/todayin.json';
const FEED = 'https://curacao.day/api/todayin?op=aggregates';
const HOUR = 36e5;
const SAFE = { place: ['Amsterdam', 'Rotterdam', 'Utrecht', 'Den Haag', 'Eindhoven', 'Groningen', 'Delft', 'Leiden', 'Haarlem', 'Breda', 'Tilburg', 'Maastricht', 'Almere', 'Aruba', 'Bonaire', 'Curaçao', 'Willemstad', 'Suriname', 'Antwerpen', 'Brussel', 'Gent', 'New York', 'London', 'Berlin'], topic: ['AI', 'Kunstmatige intelligentie', 'Energie', 'Zonnepanelen', 'Duurzaamheid', 'Klimaat', 'Cultuur', 'Muziek', 'Sport', 'Voetbal', 'Onderwijs', 'Technologie', 'Wetenschap', 'Reizen', 'Wonen', 'Natuur'] };
const read = async store => { const t = await store.get(TODAYIN_PATH); return t ? JSON.parse(t) : null; };
export function cleanTodayin(feed) {
  if (!feed || feed.ok !== true || feed.source !== 'todayin' || feed.version !== 1 || !Array.isArray(feed.rows) || feed.rows.length > 200) throw new Error('invalid Todayin aggregate feed');
  return feed.rows.map(r => {
    if (!SAFE[r.kind]?.includes(r.term) || !Number.isSafeInteger(r.requests) || !Number.isSafeInteger(r.searches) || r.requests < 0 || r.searches < 0 || r.requests + r.searches < 3 || r.requests + r.searches > 1e7) throw new Error('unsafe Todayin aggregate');
    // Explicit projection; never carry contact details, arbitrary text, ids or test events from a source.
    return { kind: r.kind, term: r.term, requests: r.requests, searches: r.searches };
  });
}
export async function todayinSignals(store, { fetcher = fetch, now = new Date() } = {}) {
  const prev = await read(store).catch(() => null);
  if (prev?.updated && now.getTime() - Date.parse(prev.updated) < HOUR) return prev;
  const response = await fetcher(FEED, { signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!response.ok) throw new Error(`Todayin source ${response.status}`);
  const feed = await response.json();
  const next = { ok: true, source: FEED, updated: now.toISOString(), sourceUpdated: feed.updated || null, window: '30 days', minimumSignals: 3, rows: cleanTodayin(feed), note: 'First-party requests and unmet searches; not unique people, subscribers, Google search volume or an outcome forecast.' };
  await store.put(TODAYIN_PATH, JSON.stringify(next), 'application/json');
  return next;
}
