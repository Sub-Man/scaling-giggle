export class RouteError extends Error {}

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const MIN_GAP_MS = 1100;
let lastCall = -Infinity;

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Keeps successive Nominatim calls at least MIN_GAP_MS apart. */
async function throttle({ sleep = realSleep, now = Date.now } = {}) {
  // Reserve the next slot before sleeping so concurrent callers queue up instead of firing together.
  const slot = Math.max(now(), lastCall + MIN_GAP_MS);
  lastCall = slot;
  const wait = slot - now();
  if (wait > 0) await sleep(wait);
}

/** Place = { name, lat, lon } */
export async function geocode(query, fetchFn = fetch, opts = {}) {
  await throttle(opts);
  const p = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5' });
  const res = await fetchFn(`${NOMINATIM}/search?${p}`, { headers: { 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const rows = await res.json();
  return rows.map((r) => ({ name: r.display_name, lat: Number(r.lat), lon: Number(r.lon) }));
}

export function osrmUrl(from, to) {
  return (
    `https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}` +
    '?overview=full&geometries=geojson&steps=true'
  );
}

const rad = (d) => (d * Math.PI) / 180;
function segLen([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * Math.asin(Math.sqrt(a));
}

/** Route = { coords: [lon, lat][], cumSeconds, cumMeters } (parallel arrays). */
export function parseOsrm(json) {
  if (json.code !== 'Ok' || !json.routes?.length) throw new RouteError('No route found');
  const coords = [];
  const cumSeconds = [];
  const cumMeters = [];
  let baseS = 0;
  let baseM = 0;
  for (const leg of json.routes[0].legs) {
    for (const step of leg.steps) {
      const pts = step.geometry.coordinates;
      if (coords.length === 0) { coords.push(pts[0]); cumSeconds.push(0); cumMeters.push(0); }
      const lens = pts.slice(1).map((p, i) => segLen(pts[i], p));
      const total = lens.reduce((a, b) => a + b, 0);
      let run = 0;
      pts.slice(1).forEach((p, i) => {
        run += lens[i];
        const last = i === lens.length - 1;
        const f = last || total === 0 ? 1 : run / total;
        coords.push(p);
        cumSeconds.push(baseS + step.duration * f);
        cumMeters.push(baseM + step.distance * f);
      });
      baseS += step.duration;
      baseM += step.distance;
    }
  }
  return { coords, cumSeconds, cumMeters };
}

export async function fetchRoute(from, to, fetchFn = fetch) {
  let res;
  try { res = await fetchFn(osrmUrl(from, to)); } catch { throw new RouteError('Routing service unreachable'); }
  if (!res.ok) {
    // The public OSRM server answers an unroutable pair with HTTP 400 and { code: 'NoRoute' }.
    const body = await res.json().catch(() => null);
    if (body?.code === 'NoRoute') throw new RouteError('No route found');
    throw new RouteError(`Routing service error (${res.status})`);
  }
  return parseOsrm(await res.json());
}

export async function nameStop(lat, lon, fetchFn = fetch, opts = {}) {
  const fallback = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
  try {
    await throttle(opts);
    const p = new URLSearchParams({ lat: String(lat), lon: String(lon), format: 'jsonv2', zoom: '10' });
    const res = await fetchFn(`${NOMINATIM}/reverse?${p}`, { headers: { 'Accept-Language': 'en' } });
    if (!res.ok) return fallback;
    const a = (await res.json()).address ?? {};
    const place = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.county;
    if (!place) return fallback;
    const st = a['ISO3166-2-lvl4']?.split('-')[1] ?? a.state;
    return st ? `${place}, ${st}` : place;
  } catch {
    return fallback;
  }
}
