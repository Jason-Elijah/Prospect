import * as maplibregl from '/lib/maplibre/maplibre-gl.mjs';
import { GROUPS, normalizeOsm, normalizeGoogle, haversine, circlePolygon } from './data.js';

const api = window.api;
const SG = { lat: 1.3521, lon: 103.8198 };
const SG_MAIN = [103.59, 1.15, 104.1, 1.48]; // w, s, e, n of the main island + nearby islands
const MIN_KM = 0.5, MAX_KM = 50;            // 50 km = "All of Singapore" (Tuas to Changi is ~48 km)
const PANEL_PAD = { left: 380, top: 60, right: 40, bottom: 120 };
const VIEW_PAD = { left: 40, top: 90, right: 40, bottom: 170 };
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  stage: 'intro', me: null, home: null, label: '',
  all: [], groupsOn: new Set(), hotOnly: false, hideChains: true, q: '',
  searching: false, popup: null, cached: false,
  settings: { source: 'osm', googleKey: '', density: 'quick', radiusKm: 15 },
};

// ---------------------------------------------------------------- Singapore border + radius
let SGB = null;
const sgReady = fetch('sg-boundary.json').then((r) => r.json()).then((j) => (SGB = j));
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inSG = (lat, lon) => !!SGB && SGB.coordinates.some((p) => inRing(p[0], lon, lat) && !p.slice(1).some((hole) => inRing(hole, lon, lat)));

const clampKm = (km) => Math.min(MAX_KM, Math.max(MIN_KM, km));
const isAllSG = () => state.settings.radiusKm >= MAX_KM;
const radiusM = () => state.settings.radiusKm * 1000;
const fmtKm = (km) => (Number.isInteger(km) ? String(km) : km.toFixed(1));
const scopeText = () => (isAllSG() ? 'all of Singapore' : `${fmtKm(state.settings.radiusKm)} km around you`);

// Camera that frames the search area, trimmed to Singapore (no point showing JB).
function camFor(pad = VIEW_PAD) {
  const { lat, lon } = state.me;
  const [W, S, E, N] = SG_MAIN;
  let b;
  if (isAllSG()) b = [W, S, E, N];
  else {
    const dl = radiusM() / 111320, dn = dl / Math.cos((lat * Math.PI) / 180);
    b = [Math.max(lon - dn, W), Math.max(lat - dl, S), Math.min(lon + dn, E), Math.min(lat + dl, N)];
    // keep the marker in frame even if it sits on the edge of SG_MAIN
    b = [Math.min(b[0], lon), Math.min(b[1], lat), Math.max(b[2], lon), Math.max(b[3], lat)];
  }
  const midLat = (b[1] + b[3]) / 2;
  const wM = (b[2] - b[0]) * 111320 * Math.cos((midLat * Math.PI) / 180), hM = (b[3] - b[1]) * 111320;
  const mpp = Math.max(wM / Math.max(200, innerWidth - pad.left - pad.right), hM / Math.max(200, innerHeight - pad.top - pad.bottom), 8);
  // -0.4: the camera is tilted ~45°, which makes the near edge wider than a flat fit
  const zoom = Math.min(16, Math.log2((156543.03 * Math.cos((midLat * Math.PI) / 180)) / mpp) - 0.4);
  return { center: [(b[0] + b[2]) / 2, midLat], zoom, padding: pad };
}

// How far the pulse should travel: the radius, or for "All of Singapore" the farthest corner.
function pulseReach() {
  if (!isAllSG()) return radiusM();
  const [W, S, E, N] = SG_MAIN;
  return Math.max(...[[S, W], [S, E], [N, W], [N, E]].map(([la, lo]) => haversine(state.me, { lat: la, lon: lo })));
}

function updateRangeRing() {
  if (!state.me || !map.getSource('range')) return;
  const { lat, lon } = state.me;
  map.getSource('range').setData(isAllSG() ? empty
    : { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circlePolygon(lon, lat, radiusM(), 128)] } });
}

// ---------------------------------------------------------------- helpers
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only used with our own static SVG strings
    else el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}
const ICON = {
  pin: '<svg viewBox="0 0 24 24" class="ico"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24" class="ico"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
  clock: '<svg viewBox="0 0 24 24" class="ico"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  star: '<svg viewBox="0 0 24 24" class="ico"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/></svg>',
  mail: '<svg viewBox="0 0 24 24" class="ico"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
  info: '<svg viewBox="0 0 24 24" class="ico"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h0"/></svg>',
  x: '<svg viewBox="0 0 24 24" class="ico"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};
const ico = (name) => h('span', { html: ICON[name], style: 'display:contents' });

let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast ' + kind), kind === 'error' ? 7000 : 4200);
}
function setStatus(text, live = false) {
  const s = $('#status');
  s.replaceChildren();
  if (!text) return;
  if (live) s.append(h('span', { class: 'live' }));
  s.append(text);
}
function setStage(stage) {
  state.stage = stage;
  document.body.classList.remove('stage-intro', 'stage-flying', 'stage-ready');
  document.body.classList.add('stage-' + stage);
}
const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const km = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km');
const domain = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// ---------------------------------------------------------------- map
const startZoom = Math.max(0.6, Math.log2(Math.min(innerWidth, innerHeight) / 900) + 1.55);
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/dark',
  center: [30, 12],
  zoom: startZoom,
  maxPitch: 70,
  attributionControl: { compact: true },
});

window.__debug = { map, state, inSG }; // handy for debugging from devtools and the smoke test
const empty = { type: 'FeatureCollection', features: [] };
map.on('style.load', () => {
  map.setProjection({ type: 'globe' });
  map.setSky({
    'sky-color': '#05070a', 'horizon-color': '#0f2a4a', 'fog-color': '#05070a',
    'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.9,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 6, 0.8, 10, 0.2],
  });

  map.addSource('range', { type: 'geojson', data: empty });
  map.addSource('pulse', { type: 'geojson', data: empty });
  map.addSource('biz', { type: 'geojson', data: empty });

  map.addLayer({ id: 'range-fill', type: 'fill', source: 'range', paint: { 'fill-color': '#ff8a50', 'fill-opacity': 0.035 } });
  map.addLayer({ id: 'range-line', type: 'line', source: 'range', paint: { 'line-color': '#ffb36b', 'line-opacity': 0.4, 'line-width': 1.2, 'line-dasharray': [2, 3] } });
  map.addLayer({ id: 'pulse-fill', type: 'fill', source: 'pulse', paint: { 'fill-color': '#ff8a50', 'fill-opacity': ['*', ['get', 'o'], 0.09] } });
  map.addLayer({ id: 'pulse-line', type: 'line', source: 'pulse', paint: { 'line-color': '#ffc08a', 'line-opacity': ['get', 'o'], 'line-width': 2, 'line-blur': 1.5 } });

  map.addLayer({
    id: 'biz-heat', type: 'heatmap', source: 'biz',
    paint: {
      'heatmap-weight': 1,
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 13, 1.4, 16, 2.2],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 12, 12, 16, 26],
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'],
        0, 'rgba(0,0,0,0)', 0.15, 'rgba(14,52,120,0.35)', 0.4, 'rgba(24,110,220,0.55)',
        0.7, 'rgba(61,169,255,0.8)', 1, 'rgba(200,236,255,0.95)'],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.9, 14, 0.45, 17, 0.2],
    },
  });
  map.addLayer({
    id: 'biz-glow', type: 'circle', source: 'biz',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 13, 8, 16, 16],
      'circle-color': '#3da9ff', 'circle-blur': 1, 'circle-opacity': 0.3,
    },
  });
  map.addLayer({
    id: 'biz-dot', type: 'circle', source: 'biz',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.3, 13, 2.6, 16, 4.5],
      'circle-color': ['case', ['==', ['get', 's'], 1], '#4fb1ff', '#e3f4ff'],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 13, 1],
    },
  });
  map.addLayer({
    id: 'biz-active', type: 'circle', source: 'biz', filter: ['==', ['get', 'i'], -1],
    paint: { 'circle-radius': 9, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
  });

  // Dim everything outside Singapore so it is obvious the search stops at the border.
  sgReady.then(() => {
    const holes = SGB.coordinates.map((p) => p[0]);
    map.addSource('sg-mask', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[95, -12], [115, -12], [115, 14], [95, 14], [95, -12]], ...holes] } } });
    map.addSource('sg-border', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: SGB } });
    // fade in only once we are close, so the globe intro has no dark box on it
    map.addLayer({ id: 'sg-mask', type: 'fill', source: 'sg-mask', paint: { 'fill-color': '#030406', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8.5, 0.62] } }, 'range-fill');
    map.addLayer({ id: 'sg-border', type: 'line', source: 'sg-border', paint: { 'line-color': '#5fb8ff', 'line-width': 1.2, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8.5, 0.35] } }, 'range-fill');
  });
});

// ---------------------------------------------------------------- intro spin
let spinning = true, interacting = false, lastT = 0;
['mousedown', 'touchstart', 'dragstart'].forEach((ev) => map.on(ev, () => (interacting = true)));
['mouseup', 'touchend', 'dragend'].forEach((ev) => map.on(ev, () => setTimeout(() => (interacting = false), 1500)));
function spin(t) {
  if (!spinning) return;
  const dt = lastT ? Math.min(t - lastT, 50) : 16;
  lastT = t;
  if (!interacting && !map.isMoving()) {
    const c = map.getCenter();
    map.jumpTo({ center: [c.lng + dt * 0.0045, c.lat] });
  }
  requestAnimationFrame(spin);
}
map.once('load', () => { map.setPadding({ top: 0, left: 0, right: 0, bottom: Math.round(innerHeight * 0.3) }); requestAnimationFrame(spin); });

const fly = (opts) => new Promise((res) => { map.once('moveend', res); map.flyTo({ essential: true, ...opts }); });
const ease = (opts) => new Promise((res) => { map.once('moveend', res); map.easeTo({ essential: true, ...opts }); });

$('#startBtn').addEventListener('click', async () => {
  spinning = false;
  setStage('flying');
  await fly({ center: [103.83, 1.33], zoom: 4.6, pitch: 0, bearing: 0, duration: 3400, curve: 1.4, padding: { top: 0, left: 0, right: 0, bottom: 0 } });
  await ease({ zoom: 9.2, pitch: 52, bearing: -14, duration: 2800, easing: (t) => 1 - Math.pow(1 - t, 3) });
  await locate();
});

// ---------------------------------------------------------------- location
function browserGeo() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('no geolocation'));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
      rej, { enableHighAccuracy: true, timeout: 8000, maximumAge: 120000 },
    );
  });
}

async function locate() {
  setStatus('Locating you', true);
  setStage('ready');
  let pos = await browserGeo().catch(() => null);
  let label = 'Your location';
  if (!pos) {
    const ip = await api.ipLocate().catch(() => null);
    if (ip) { pos = ip; label = 'Your area (approximate)'; }
  }
  await sgReady;
  if (!pos) {
    pos = SG; label = 'Central Singapore';
    toast("Couldn't get your location, so you're in central Singapore. Search a place at the top left to move.");
  } else if (!inSG(pos.lat, pos.lon)) {
    pos = SG; label = 'Central Singapore';
    toast("You seem to be outside Singapore, so you're in central Singapore. Search a place at the top left to move.");
  }
  state.home = { ...pos, label };
  await placeMe(pos, label);
}

let meMarker;
function meElement() {
  return h('div', { class: 'me warp' }, h('div', { class: 'glow' }), h('div', { class: 'ring' }), h('div', { class: 'ring r2' }), h('div', { class: 'core' }));
}
async function placeMe(pos, label) {
  closePopup();
  clearResults();
  state.me = { lat: pos.lat, lon: pos.lon };
  state.label = label;
  if (!meMarker) {
    meMarker = new maplibregl.Marker({ element: meElement(), anchor: 'center', pitchAlignment: 'map' }).setLngLat([pos.lon, pos.lat]).addTo(map);
  } else {
    meMarker.getElement().classList.add('warp');
    await sleep(450);
  }
  updateRangeRing();
  await fly({ ...camFor(), pitch: 45, bearing: -10, duration: 2800 });
  meMarker.setLngLat([pos.lon, pos.lat]);
  requestAnimationFrame(() => meMarker.getElement().classList.remove('warp'));
  setReadyStatus();
  // Start downloading Singapore's free business data now, so "Start search" is quick.
  if (state.settings.source === 'osm') api.prefetch({ lat: pos.lat, lon: pos.lon, radius: radiusM() });
}
function setReadyStatus() {
  setStatus(`${state.label} · ready to scan ${scopeText()}`);
}

// ---------------------------------------------------------------- place search
const placeInput = $('#placeInput'), placeResults = $('#placeResults');
let placeItems = [], placeActive = -1;
function showPlaces(items, emptyMsg) {
  placeItems = items; placeActive = items.length ? 0 : -1;
  placeResults.replaceChildren(...(items.length
    ? items.map((it, i) => h('li', { role: 'option', class: i === 0 ? 'active' : '', onmousedown: (e) => { e.preventDefault(); pickPlace(i); } }, it.name))
    : [h('li', { class: 'empty' }, emptyMsg)]));
  placeResults.classList.add('open');
}
function pickPlace(i) {
  const it = placeItems[i];
  if (!it) return;
  placeResults.classList.remove('open');
  placeInput.value = it.name.split(',')[0];
  placeInput.blur();
  moveTo({ lat: it.lat, lon: it.lon }, it.name.split(',').slice(0, 2).join(','));
}
async function runPlaceSearch() {
  const q = placeInput.value.trim();
  if (!q) return;
  const ll = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (ll) return moveTo({ lat: +ll[1], lon: +ll[2] }, `${(+ll[1]).toFixed(4)}, ${(+ll[2]).toFixed(4)}`);
  showPlaces([], 'Searching Singapore…');
  try {
    const query = /^\d{6}$/.test(q) ? `${q}, Singapore` : q;
    const items = await api.geocode(query);
    showPlaces(items, 'No places in Singapore match. Try a street, area or postcode.');
  } catch (e) { showPlaces([], 'Search failed: ' + cleanErr(e)); }
}
placeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); if (placeResults.classList.contains('open') && placeActive >= 0) pickPlace(placeActive); else runPlaceSearch(); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!placeItems.length) return;
    e.preventDefault();
    placeActive = (placeActive + (e.key === 'ArrowDown' ? 1 : -1) + placeItems.length) % placeItems.length;
    [...placeResults.children].forEach((li, i) => li.classList.toggle('active', i === placeActive));
  } else if (e.key === 'Escape') { placeResults.classList.remove('open'); placeInput.blur(); }
});
placeInput.addEventListener('input', () => { placeResults.classList.remove('open'); placeItems = []; });
placeInput.addEventListener('blur', () => setTimeout(() => placeResults.classList.remove('open'), 150));
$('#recenterBtn').addEventListener('click', () => state.home && moveTo(state.home, state.home.label));

async function moveTo(pos, label) {
  if (state.searching) return toast('Wait for the current scan to finish.');
  await sgReady;
  if (!inSG(pos.lat, pos.lon)) return toast('That spot is outside Singapore. Prospect only covers Singapore.', 'error');
  await placeMe(pos, label);
}

// ---------------------------------------------------------------- pulse
const pulse = { waves: [], spawning: false, raf: 0, lastSpawn: 0, done: null };
const WAVE_MS = 2600, SPAWN_MS = 900;
function pulseFrame(t) {
  if (pulse.spawning && t - pulse.lastSpawn > SPAWN_MS) { pulse.waves.push(t); pulse.lastSpawn = t; }
  pulse.waves = pulse.waves.filter((w) => t - w < WAVE_MS);
  const { lat, lon } = state.me;
  const reach = pulseReach();
  const feats = pulse.waves.map((w) => {
    const p = (t - w) / WAVE_MS;
    const e = 1 - Math.pow(1 - p, 3);
    return { type: 'Feature', properties: { o: (1 - p) * 0.9 }, geometry: { type: 'Polygon', coordinates: [circlePolygon(lon, lat, Math.max(30, e * reach), 80)] } };
  });
  map.getSource('pulse')?.setData({ type: 'FeatureCollection', features: feats });
  if (!pulse.spawning && !pulse.waves.length) { pulse.raf = 0; pulse.done?.(); return; }
  pulse.raf = requestAnimationFrame(pulseFrame);
}
function startPulse() {
  pulse.spawning = true; pulse.lastSpawn = -1e9;
  if (!pulse.raf) pulse.raf = requestAnimationFrame(pulseFrame);
}
function stopPulse() {
  pulse.spawning = false;
  return new Promise((res) => { if (!pulse.raf) return res(); pulse.done = res; });
}

// glow breathing on business markers
let glowRaf = 0;
function glowFrame(t) {
  if (!document.body.classList.contains('has-results')) { glowRaf = 0; return; }
  map.setPaintProperty('biz-glow', 'circle-opacity', 0.22 + 0.14 * (0.5 + 0.5 * Math.sin(t / 650)));
  glowRaf = requestAnimationFrame(glowFrame);
}

// ---------------------------------------------------------------- search
const SKIP_OFFICE = new Set(['government', 'diplomatic', 'religion', 'political_party', 'association', 'ngo', 'charity', 'union', 'quango', 'yes']);
function usableOsm(el) {
  const t = el.tags || {};
  if (!t.name) return false;
  if (t.office && SKIP_OFFICE.has(t.office) && !t.shop && !t.craft) return false;
  if (t.shop === 'vacant' || t.disused || t['disused:shop']) return false;
  return true;
}

async function startSearch(fresh = false) {
  if (state.searching || !state.me) return;
  const s = state.settings;
  if (s.source === 'google' && !s.googleKey) {
    openSettings();
    return toast('Add a Google API key, or switch to OpenStreetMap (free).');
  }
  state.searching = true;
  radiusCtl.classList.add('locked');
  const btn = $('#searchBtn');
  btn.classList.add('scanning'); btn.disabled = true; btn.querySelector('span').textContent = 'Scanning';
  closePopup(); clearResults();
  const { lat, lon } = state.me;
  const R = radiusM(), allSG = isAllSG();
  ease({ ...camFor(), pitch: 40, duration: 1200 });
  startPulse();

  let offProgress = () => {};
  let slowTimer;
  try {
    let list;
    if (s.source === 'google') {
      setStatus('Scanning Google Places', true);
      offProgress = api.onProgress((p) => setStatus(`Scanning Google Places · ${p.done} of ${p.total} areas`, true));
      const r = await api.searchGoogle({ lat, lon, radius: R, apiKey: s.googleKey, density: s.density, fresh });
      if (r.errors?.length) console.warn('Google errors', r.errors);
      if (!r.places.length && r.errors?.length) throw new Error('Google returned no results: ' + r.errors[0]);
      state.cached = r.cached;
      list = r.places.map(normalizeGoogle);
    } else {
      const pack = await api.packStatus({ lat, lon, radius: R });
      if (pack.ready && !fresh) {
        setStatus('Scanning', true);
        await sleep(1800); // let the pulse breathe even when the data is already on disk
      } else {
        setStatus(`Downloading business data for ${pack.name}. First time only, 1 to 3 minutes.`, true);
        slowTimer = setTimeout(() => state.searching && setStatus('Still downloading. The free map servers are busy, hang tight.', true), 100000);
      }
      const r = await api.searchOsm({ lat, lon, radius: R, fresh });
      state.cached = r.cached;
      list = r.elements.filter(usableOsm).map((el) => ({ ...normalizeOsm(el), chain: !!(el.tags.brand || el.tags['brand:wikidata']) }));
    }
    const seen = new Set();
    state.all = list
      .filter((b) => b.lat != null && b.name && !b.closed && inSG(b.lat, b.lon))
      .map((b) => ({ ...b, d: haversine(state.me, b) }))
      .filter((b) => allSG || b.d <= R)
      .filter((b) => { const k = b.name.toLowerCase() + '|' + b.lat.toFixed(4) + '|' + b.lon.toFixed(4); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => a.d - b.d)
      .map((b, i) => ({ ...b, idx: i }));
    state.groupsOn = new Set(state.all.map((b) => b.group));
    await stopPulse();
    searchedKm = allSG ? MAX_KM : R / 1000;
    updateRangeRing();
    document.body.classList.add('has-results');
    renderChips();
    map.easeTo({ ...camFor(PANEL_PAD), duration: 900 });
    await reveal();
    if (!glowRaf) glowRaf = requestAnimationFrame(glowFrame);
    updateStatusSummary();
    if (!state.all.length) toast('No businesses found here. Try another spot.');
  } catch (e) {
    await stopPulse();
    toast(cleanErr(e), 'error');
    setReadyStatus();
  } finally {
    clearTimeout(slowTimer);
    offProgress();
    state.searching = false;
    radiusCtl.classList.remove('locked');
    btn.classList.remove('scanning'); btn.disabled = false; btn.querySelector('span').textContent = 'Search again';
  }
}
$('#searchBtn').addEventListener('click', (e) => startSearch(e.shiftKey));

// ---------------------------------------------------------------- radius control
const radiusCtl = $('#radiusCtl'), radiusRange = $('#radiusRange'), radiusNum = $('#radiusNum');
function syncRadiusUI() {
  const km = state.settings.radiusKm;
  radiusRange.value = String(Math.max(1, Math.min(MAX_KM, Math.round(km))));
  radiusRange.style.setProperty('--p', ((radiusRange.value - 1) / (MAX_KM - 1)) * 100 + '%');
  radiusNum.value = isAllSG() ? 'All of Singapore' : `${fmtKm(km)} km`;
  radiusRange.setAttribute('aria-valuetext', isAllSG() ? 'All of Singapore' : `${fmtKm(km)} kilometres`);
  radiusCtl.classList.toggle('all', isAllSG());
}
// "8", "2.5km", "800 m", "100000", "all" -> kilometres (unclamped), or null if unreadable
function parseKm(text) {
  const t = text.trim().toLowerCase().replace(/,/g, '');
  if (!t) return null;
  if (/^(all|max|sg|singapore|all of singapore|everything|whole)$/.test(t)) return Infinity;
  const m = t.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(km|k|kilomet(?:re|er)s?|m|met(?:re|er)s?)?$/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return m[2] && m[2].startsWith('m') ? v / 1000 : v;
}
function setRadius(km) {
  state.settings.radiusKm = clampKm(Math.round(km * 10) / 10);
  syncRadiusUI();
  updateRangeRing();
  if (state.me && !state.searching && !document.body.classList.contains('has-results')) setReadyStatus();
}
let radiusSaveTimer;
function radiusCommitted() {
  clearTimeout(radiusSaveTimer);
  radiusSaveTimer = setTimeout(() => api.setSettings(state.settings), 300);
  if (!state.me || state.searching) return;
  if (document.body.classList.contains('has-results')) {
    if (state.settings.radiusKm === searchedKm) return;
    // free data is already on disk, so re-scan straight away; Google costs money, so ask first
    if (state.settings.source === 'osm') return startSearch();
    return setStatus('Radius changed. Press "Search again" to update (this uses Google requests).');
  }
  map.easeTo({ ...camFor(), pitch: 45, duration: 900 });
}
radiusRange.addEventListener('input', () => setRadius(+radiusRange.value));
radiusRange.addEventListener('change', () => { setRadius(+radiusRange.value); radiusCommitted(); });
radiusNum.addEventListener('focus', () => radiusNum.select());
radiusNum.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); radiusNum.blur(); }
  else if (e.key === 'Escape') { e.stopPropagation(); syncRadiusUI(); radiusNum.blur(); }
});
radiusNum.addEventListener('blur', () => {
  const v = parseKm(radiusNum.value);
  if (v == null) {
    toast('Type a distance like 8, 2.5 km or 800 m, or "all" for all of Singapore.');
    return syncRadiusUI();
  }
  if (v > MAX_KM) toast("That reaches past Singapore's borders, so it's set to all of Singapore.");
  else if (v < MIN_KM) toast('The smallest radius is 500 m.');
  const prev = state.settings.radiusKm;
  setRadius(v);
  if (state.settings.radiusKm !== prev) radiusCommitted();
});

function updateStatusSummary() {
  const base = baseList();
  const hot = base.filter((b) => !b.website).length;
  setStatus(`${base.length.toLocaleString()} businesses ${resultScope()} · ${hot.toLocaleString()} without a website${state.cached ? ' · saved scan (Shift+click to refresh)' : ''}`);
}
// the scope the current results were searched with (the slider may have moved since)
let searchedKm = 15;
const resultScope = () => (searchedKm >= MAX_KM ? 'across Singapore' : `within ${fmtKm(searchedKm)} km`);

function clearResults() {
  state.all = [];
  document.body.classList.remove('has-results');
  ['biz', 'pulse'].forEach((id) => map.getSource(id)?.setData(empty));
  $('#searchBtn').querySelector('span').textContent = 'Start search';
  if (map.loaded()) map.easeTo({ padding: { left: 0, top: 0, right: 0, bottom: 0 }, duration: 600 });
}

// ---------------------------------------------------------------- results + filters
const baseList = () => state.all.filter((b) => !(state.hideChains && b.chain));
function filtered() {
  const q = state.q.toLowerCase();
  return baseList().filter((b) => state.groupsOn.has(b.group)
    && (!state.hotOnly || !b.website)
    && (!q || b.name.toLowerCase().includes(q) || b.industry.toLowerCase().includes(q) || b.services.some((s) => s.toLowerCase().includes(q))));
}
const toFeatures = (list) => ({
  type: 'FeatureCollection',
  features: list.map((b) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [b.lon, b.lat] }, properties: { i: b.idx, s: b.website ? 1 : 0 } })),
});
async function reveal() {
  const list = filtered();
  const steps = 9;
  for (let i = 1; i <= steps; i++) {
    map.getSource('biz').setData(toFeatures(list.slice(0, Math.ceil((list.length * i) / steps))));
    renderList(list);
    await sleep(150);
  }
}
function applyFilters() {
  const list = filtered();
  map.getSource('biz').setData(toFeatures(list));
  renderList(list);
  updateStatusSummary();
}

function renderChips() {
  const base = baseList();
  const counts = {};
  for (const b of base) counts[b.group] = (counts[b.group] || 0) + 1;
  const present = Object.keys(GROUPS).filter((g) => counts[g]).sort((a, b) => counts[b] - counts[a]);
  const allOn = present.every((g) => state.groupsOn.has(g));
  const chip = (label, n, on, onclick) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick, 'aria-pressed': String(on) }, label, h('span', {}, n.toLocaleString()));
  $('#chips').replaceChildren(
    chip('All', base.length, allOn, () => { state.groupsOn = new Set(present); renderChips(); applyFilters(); }),
    ...present.map((g) => chip(GROUPS[g].label, counts[g], !allOn && state.groupsOn.has(g), () => {
      if (allOn) state.groupsOn = new Set([g]);
      else if (state.groupsOn.has(g)) { state.groupsOn.delete(g); if (!state.groupsOn.size) state.groupsOn = new Set(present); }
      else state.groupsOn.add(g);
      renderChips(); applyFilters();
    })),
  );
  const hot = base.filter((b) => !b.website).length;
  $('#statScope').textContent = `businesses ${resultScope()}`;
  $('#statTotal').textContent = base.length.toLocaleString();
  $('#statHot').textContent = hot.toLocaleString();
}

const LIST_MAX = 300;
function renderList(list) {
  const items = list.slice(0, LIST_MAX).map((b) => h('li', { 'data-i': b.idx, onclick: () => focusBiz(b.idx) },
    h('div', { class: 'r-name' }, b.name),
    h('div', { class: 'r-meta' }, b.industry, b.website ? '' : ' · ', b.website ? '' : h('span', { class: 'tag-hot' }, 'No website')),
    h('div', { class: 'r-dist' }, km(b.d))));
  $('#results').replaceChildren(...items);
  $('#shownCount').textContent = list.length > LIST_MAX ? `Nearest ${LIST_MAX} of ${list.length.toLocaleString()} shown` : `${list.length.toLocaleString()} shown`;
}

$('#hotOnly').addEventListener('change', (e) => { state.hotOnly = e.target.checked; applyFilters(); });
let qTimer;
$('#nameFilter').addEventListener('input', (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value.trim(); applyFilters(); }, 180); });

// chains toggle is injected under the hot-leads switch
const chainSwitch = h('label', { class: 'switch' },
  h('input', { type: 'checkbox', checked: 'checked', onchange: (e) => { state.hideChains = e.target.checked; renderChips(); applyFilters(); } }),
  h('span', { class: 'track' }, h('span', { class: 'thumb' })), 'Hide big chains ', h('span', { class: 'muted' }, '(7-Eleven, banks…)'));
$('#hotOnly').closest('.switch').after(chainSwitch);

// ---------------------------------------------------------------- card
function closePopup() {
  state.popup?.remove();
  state.popup = null;
  if (map.getLayer('biz-active')) map.setFilter('biz-active', ['==', ['get', 'i'], -1]);
  document.querySelectorAll('.results li.active').forEach((li) => li.classList.remove('active'));
}

function focusBiz(idx) {
  const b = state.all[idx];
  if (!b) return;
  map.flyTo({ center: [b.lon, b.lat], zoom: Math.max(map.getZoom(), 15.5), pitch: 50, duration: 1400, padding: PANEL_PAD, essential: true });
  openCard(b);
}

function openCard(b) {
  closePopup();
  map.setFilter('biz-active', ['==', ['get', 'i'], b.idx]);
  document.querySelector(`.results li[data-i="${b.idx}"]`)?.classList.add('active');

  const rows = [];
  if (b.address) rows.push(h('div', {}, ico('pin'), h('span', { class: 'clip' }, b.address)));
  if (b.phone) rows.push(h('div', {}, ico('phone'), h('span', {}, b.phone)));
  if (b.email) rows.push(h('div', {}, ico('mail'), h('span', {}, b.email)));
  if (b.hours) rows.push(h('div', {}, ico('clock'), h('span', { class: 'clip' }, b.hours)));
  if (b.rating != null) rows.push(h('div', {}, ico('star'), h('span', {}, `${b.rating.toFixed(1)} rating · ${(b.reviews || 0).toLocaleString()} reviews`)));
  if (b.summary) rows.push(h('div', {}, ico('info'), h('span', { class: 'clip' }, b.summary)));

  const lead = b.website
    ? h('div', { class: 'lead' },
        h('div', {}, h('b', {}, 'Has a website'), h('small', {}, domain(b.website))),
        h('button', { class: 'btn btn-primary btn-sm', onclick: () => openBrowser(b.website) }, 'View site'))
    : h('div', { class: 'lead hot' },
        h('div', {}, h('b', {}, 'No website listed'), h('small', {}, 'Hot lead for your WaaS pitch')),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => openBrowser('https://www.google.com/search?q=' + encodeURIComponent(`${b.name} ${b.address || 'Singapore'}`)) }, 'Double-check'));

  const links = [];
  if (b.mapsUrl) links.push(h('button', { onclick: () => openBrowser(b.mapsUrl) }, 'Google Maps'));
  if (b.social?.facebook) links.push(h('button', { onclick: () => openBrowser(/^https?:/.test(b.social.facebook) ? b.social.facebook : 'https://facebook.com/' + b.social.facebook) }, 'Facebook'));
  if (b.social?.instagram) links.push(h('button', { onclick: () => openBrowser(/^https?:/.test(b.social.instagram) ? b.social.instagram : 'https://instagram.com/' + b.social.instagram.replace(/^@/, '')) }, 'Instagram'));
  links.push(h('button', { onclick: (e) => {
    const txt = [b.name, b.industry, b.address, b.phone, b.email, b.website || 'No website'].filter(Boolean).join('\n');
    navigator.clipboard.writeText(txt).then(() => { e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy details'), 1400); });
  } }, 'Copy details'));

  const card = h('div', { class: 'card' },
    h('div', { class: 'card-top' },
      h('span', { class: 'pill' }, GROUPS[b.group]?.label || 'Business'),
      h('button', { class: 'icon-btn sm card-x', 'aria-label': 'Close', onclick: closePopup, html: ICON.x })),
    h('div', {}, h('h3', {}, b.name), h('div', { class: 'sub' }, `${b.industry} · ${km(b.d)} away`)),
    b.services.length ? h('div', { class: 'svc' }, b.services.map((s) => h('span', {}, s))) : null,
    rows.length ? h('div', { class: 'rows' }, rows) : null,
    lead,
    h('div', { class: 'card-links' }, links));

  state.popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, maxWidth: '340px', offset: 14, className: 'biz-popup', focusAfterOpen: false })
    .setLngLat([b.lon, b.lat]).setDOMContent(card).addTo(map);
}

function bizAt(point) {
  if (!document.body.classList.contains('has-results')) return null;
  const pad = 7;
  const feats = map.queryRenderedFeatures([[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]], { layers: ['biz-dot', 'biz-glow'] });
  if (!feats.length) return null;
  let best = null, bestD = Infinity;
  for (const f of feats) {
    const p = map.project(f.geometry.coordinates);
    const d = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (d < bestD) { bestD = d; best = f; }
  }
  return state.all[best.properties.i];
}
map.on('click', (e) => {
  const b = bizAt(e.point);
  if (b) openCard(b); else closePopup();
});
let hoverRaf = 0;
map.on('mousemove', (e) => {
  if (hoverRaf) return;
  hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; map.getCanvas().style.cursor = bizAt(e.point) ? 'pointer' : ''; });
});

// ---------------------------------------------------------------- floating browser
const browser = $('#browser');
let wv = null;
function openBrowser(url) {
  browser.hidden = false;
  if (!wv) {
    wv = document.createElement('webview');
    wv.setAttribute('partition', 'persist:preview');
    wv.setAttribute('allowpopups', '');
    const prog = $('#bProgress');
    wv.addEventListener('did-start-loading', () => { prog.className = 'browser-progress'; requestAnimationFrame(() => (prog.className = 'browser-progress loading')); });
    wv.addEventListener('did-stop-loading', () => { prog.className = 'browser-progress done'; showUrl(wv.getURL()); });
    wv.addEventListener('did-navigate', (e) => showUrl(e.url));
    wv.addEventListener('did-navigate-in-page', (e) => e.isMainFrame && showUrl(e.url));
    wv.addEventListener('did-fail-load', (e) => {
      if (e.errorCode === -3 || !e.isMainFrame) return; // -3 = aborted by a redirect
      toast(`This site didn't load (${e.errorDescription}). A broken site is a good reason to pitch too.`, 'error');
    });
    $('#browserBody').append(wv);
  }
  wv.src = url;
  showUrl(url);
}
function showUrl(u) {
  $('#bUrl').textContent = u.replace(/^https?:\/\//, '');
  $('#bLock').className = 'lock' + (u.startsWith('https:') ? '' : ' insecure');
  $('#bLock').title = u.startsWith('https:') ? 'Secure (HTTPS)' : 'Not secure (no HTTPS)';
}
function closeBrowser() { browser.hidden = true; wv?.remove(); wv = null; }
$('#bClose').addEventListener('click', closeBrowser);
$('#bBack').addEventListener('click', () => wv?.canGoBack() && wv.goBack());
$('#bFwd').addEventListener('click', () => wv?.canGoForward() && wv.goForward());
$('#bReload').addEventListener('click', () => wv?.reload());
$('#bExternal').addEventListener('click', () => wv && api.openExternal(wv.getURL()));

// drag the window by its bar
$('#browserBar').addEventListener('pointerdown', (e) => {
  if (e.target.closest('button')) return;
  const r = browser.getBoundingClientRect();
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  browser.classList.add('dragging');
  e.currentTarget.setPointerCapture(e.pointerId);
  const move = (ev) => {
    const x = Math.min(Math.max(ev.clientX - dx, 8 - r.width + 120), innerWidth - 120);
    const y = Math.min(Math.max(ev.clientY - dy, 40), innerHeight - 50);
    Object.assign(browser.style, { left: x + 'px', top: y + 'px', right: 'auto' });
  };
  const up = () => { browser.classList.remove('dragging'); removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
});

// ---------------------------------------------------------------- export
$('#exportBtn').addEventListener('click', async () => {
  const list = filtered();
  if (!list.length) return toast('Nothing to export with the current filters.');
  const cols = ['Name', 'Industry', 'Category', 'Has website', 'Website', 'Phone', 'Email', 'Address', 'Opening hours', 'Rating', 'Reviews', 'Distance (km)', 'Latitude', 'Longitude', 'Map link'];
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [cols.join(',')].concat(list.map((b) => [b.name, b.industry, GROUPS[b.group]?.label, b.website ? 'Yes' : 'No', b.website, b.phone, b.email, b.address, b.hours, b.rating, b.reviews, (b.d / 1000).toFixed(2), b.lat, b.lon, b.mapsUrl].map(esc).join(',')));
  const place = state.label.replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'area';
  const saved = await api.exportCsv(`prospect-${place}-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\r\n'));
  if (saved) toast(`Saved ${list.length.toLocaleString()} businesses to ${saved}`);
});

// ---------------------------------------------------------------- settings
const settingsEl = $('#settings');
function openSettings() {
  const s = state.settings;
  settingsEl.querySelector(`input[value="${s.source}"]`).checked = true;
  $('#gKey').value = s.googleKey || '';
  $('#gDensity').value = s.density || 'quick';
  settingsEl.hidden = false;
}
$('#settingsBtn').addEventListener('click', openSettings);
$('#settingsCancel').addEventListener('click', () => (settingsEl.hidden = true));
settingsEl.addEventListener('click', (e) => { if (e.target === settingsEl) settingsEl.hidden = true; });
$('#settingsSave').addEventListener('click', async () => {
  const before = state.settings.source;
  state.settings = {
    ...state.settings, // keeps the saved radius
    source: settingsEl.querySelector('input[name="source"]:checked').value,
    googleKey: $('#gKey').value.trim(),
    density: $('#gDensity').value,
  };
  await api.setSettings(state.settings);
  settingsEl.hidden = true;
  if (state.settings.source === 'google' && !state.settings.googleKey) toast('Google needs an API key before you can search.', 'error');
  else toast(before !== state.settings.source && state.all.length ? 'Saved. Press "Search again" to scan with the new source.' : 'Settings saved.');
});

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!settingsEl.hidden) settingsEl.hidden = true;
  else if (state.popup) closePopup();
  else if (!browser.hidden) closeBrowser();
});

api.getSettings().then((s) => {
  state.settings = { ...state.settings, ...s };
  state.settings.radiusKm = clampKm(Number(state.settings.radiusKm) || 15);
  syncRadiusUI();
});
syncRadiusUI();
