const DAY = 86400000;
const HOUR = 3600000;

export function confidenceLabel(arrivalMs, nowMs) {
  const diff = arrivalMs - nowMs;
  if (diff < -HOUR || diff > 16 * DAY) return 'unavailable';
  if (diff <= 3 * DAY) return 'firm';
  if (diff <= 7 * DAY) return 'likely';
  return 'rough';
}

export function weatherUrl(lat, lon) {
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: 'temperature_2m,precipitation_probability,snowfall,weather_code,wind_speed_10m,wind_gusts_10m',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    forecast_days: '16',
    timezone: 'auto',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

const SUMMARIES = [
  [[0], 'Clear'], [[1, 2], 'Partly cloudy'], [[3], 'Cloudy'], [[45, 48], 'Fog'],
  [[51, 53, 55], 'Drizzle'], [[56, 57], 'Freezing drizzle'], [[61, 63], 'Rain'], [[65], 'Heavy rain'],
  [[66, 67], 'Freezing rain'], [[71], 'Light snow'], [[73], 'Snow'], [[75, 77], 'Heavy snow'],
  [[80, 81, 82], 'Rain showers'], [[85], 'Snow showers'], [[86], 'Heavy snow showers'],
  [[95, 96, 99], 'Thunderstorm'],
];
const summarize = (code) => SUMMARIES.find(([codes]) => codes.includes(code))?.[1] ?? 'Unknown';

export function pickHour(forecast, arrivalMs) {
  const h = forecast.hourly;
  // Treat the stop-local clock string as UTC so it can be compared with arrival shifted to local time.
  const localArrival = arrivalMs + forecast.utc_offset_seconds * 1000;
  let best = -1;
  let bestDiff = Infinity;
  h.time.forEach((t, i) => {
    const d = Math.abs(Date.parse(`${t}:00Z`) - localArrival);
    if (d < bestDiff) { bestDiff = d; best = i; }
  });
  if (best < 0 || bestDiff > HOUR / 2) return null;
  return {
    localTime: h.time[best],
    tempF: h.temperature_2m[best],
    precipProb: h.precipitation_probability[best],
    snowIn: h.snowfall[best],
    windMph: h.wind_speed_10m[best],
    gustMph: h.wind_gusts_10m[best],
    code: h.weather_code[best],
    summary: summarize(h.weather_code[best]),
  };
}

const SNOW_CODES = [71, 73, 75, 77, 85, 86];
const FREEZING_RAIN_CODES = [56, 57, 66, 67];

export function warningFlags(r) {
  const reasons = [];
  let level = 0;
  const raise = (lv, why) => { level = Math.max(level, lv); reasons.push(why); };
  if (FREEZING_RAIN_CODES.includes(r.code)) raise(2, 'Freezing rain');
  if (r.snowIn >= 0.2) raise(2, 'Heavy snow');
  else if (SNOW_CODES.includes(r.code) || r.snowIn > 0) raise(1, 'Snow');
  if (r.gustMph >= 45) raise(2, `Gusts ${Math.round(r.gustMph)} mph`);
  else if (r.gustMph >= 30) raise(1, `Gusts ${Math.round(r.gustMph)} mph`);
  if (r.tempF <= 32 && r.precipProb >= 40) raise(1, 'Possible ice');
  return { level, reasons };
}

export async function fetchStopWeather(stop, fetchFn = fetch) {
  const res = await fetchFn(weatherUrl(stop.lat, stop.lon));
  if (!res.ok) throw new Error(`Weather request failed (${res.status})`);
  return res.json();
}
