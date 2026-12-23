/**
 * RoadEvent = { state: 'ID'|'OR'|'WA'|'UT', stopIndex, kind: 'closure'|'chains'|'incident'|'pass'|'other', text }
 * Returns { status: 'not-configured'|'ok'|'unavailable', events: RoadEvent[] }
 */
export async function fetchRoadEvents(workerUrl, stops, fetchFn = fetch) {
  if (!workerUrl) return { status: 'not-configured', events: [] };
  try {
    const res = await fetchFn(workerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stops: stops.map(({ lat, lon }) => ({ lat, lon })) }),
    });
    if (!res.ok) return { status: 'unavailable', events: [] };
    const { events } = await res.json();
    return { status: 'ok', events: events ?? [] };
  } catch {
    return { status: 'unavailable', events: [] };
  }
}
