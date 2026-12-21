const ROAD_RELEVANT = /winter|ice|snow|blizzard|freez|wind|avalanche/i;

export function alertsUrl(lat, lon) {
  return `https://api.weather.gov/alerts/active?point=${Number(lat.toFixed(4))},${Number(lon.toFixed(4))}`;
}

/** Returns Alert[] = { event, headline, severity } active at arrivalMs. */
export function alertsActiveAt(geojson, arrivalMs) {
  return (geojson.features ?? [])
    .map((f) => f.properties)
    .filter((p) => ROAD_RELEVANT.test(p.event ?? ''))
    .filter((p) => {
      const start = Date.parse(p.onset ?? p.effective);
      const end = Date.parse(p.ends ?? p.expires);
      return start <= arrivalMs && arrivalMs < end;
    })
    .map((p) => ({ event: p.event, headline: p.headline, severity: p.severity }));
}

export async function fetchAlerts(stop, fetchFn = fetch) {
  const res = await fetchFn(alertsUrl(stop.lat, stop.lon), { headers: { Accept: 'application/geo+json' } });
  if (res.status === 404) return { type: 'FeatureCollection', features: [] };
  if (!res.ok) throw new Error(`Alerts request failed (${res.status})`);
  return res.json();
}
