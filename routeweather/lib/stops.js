const METERS_PER_MILE = 1609.344;

/**
 * Route = { coords: [lon, lat][], cumSeconds: number[], cumMeters: number[] }
 * Returns Stop[] = { lat, lon, secondsFromStart, arrivalMs, milesFromStart }
 */
export function sampleStops(route, departureMs, spacingSeconds = 3000, maxStops = 12) {
  const { coords, cumSeconds, cumMeters } = route;
  const total = cumSeconds[cumSeconds.length - 1];

  const at = (t) => {
    // Find bracketing coords for time t and interpolate.
    let i = 1;
    while (i < cumSeconds.length - 1 && cumSeconds[i] < t) i++;
    const t0 = cumSeconds[i - 1];
    const t1 = cumSeconds[i];
    const f = t1 === t0 ? 0 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const lerp = (a, b) => a + (b - a) * f;
    return {
      lat: lerp(coords[i - 1][1], coords[i][1]),
      lon: lerp(coords[i - 1][0], coords[i][0]),
      secondsFromStart: t,
      arrivalMs: departureMs + t * 1000,
      milesFromStart: lerp(cumMeters[i - 1], cumMeters[i]) / METERS_PER_MILE,
    };
  };

  if (!(total > 0) || coords.length < 2) return [at(0)];

  let spacing = spacingSeconds;
  if (Math.ceil(total / spacing) + 1 > maxStops) spacing = total / (maxStops - 1);

  const times = [];
  for (let t = 0; t < total - 1e-6; t += spacing) times.push(t);
  times.push(total);
  return times.map(at);
}
