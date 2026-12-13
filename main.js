// Prospect: main process.
// Serves the UI from a private localhost server (MapLibre's worker needs an
// http origin) and does all network calls here, so the page never hits CORS.
const { app, BrowserWindow, ipcMain, session, shell, dialog } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'Prospect-desktop/1.0';
const ROOTS = {
  '/app/': path.join(__dirname, 'app'),
  '/lib/maplibre/': path.join(__dirname, 'node_modules', 'maplibre-gl', 'dist'),
};
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.map': 'application/json',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const prefix = Object.keys(ROOTS).find((p) => url.startsWith(p));
      if (!prefix) { res.writeHead(404); return res.end(); }
      const root = ROOTS[prefix];
      const file = path.normalize(path.join(root, url.slice(prefix.length) || 'index.html'));
      if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(buf);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function fetchJson(url, opts = {}, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text);
  } finally { clearTimeout(t); }
}

// ---------- Singapore only ----------
// Official border (OSM relation 536780, incl. territorial waters). Anything outside it is dropped.
const SG_BORDER = JSON.parse(fs.readFileSync(path.join(__dirname, 'app', 'sg-boundary.json'), 'utf8'));
const MAX_RADIUS = 50000; // Tuas to Changi is ~48 km, so 50 km from anywhere covers the country
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inSG(lat, lon) {
  const [w, s, e, n] = SG_BORDER.bbox;
  if (lat < s || lat > n || lon < w || lon > e) return false;
  return SG_BORDER.coordinates.some((p) => inRing(p[0], lon, lat) && !p.slice(1).some((h) => inRing(h, lon, lat)));
}
const clampRadius = (r) => Math.max(200, Math.min(Number(r) || 15000, MAX_RADIUS));

// ---------- disk cache ----------
const cacheDir = () => path.join(app.getPath('userData'), 'search-cache');
const cacheKey = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');
function cacheGet(key, maxAgeMs) {
  try {
    const f = path.join(cacheDir(), key + '.json');
    if (Date.now() - fs.statSync(f).mtimeMs > maxAgeMs) return null;
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch { return null; }
}
function cachePut(key, data) {
  try {
    fs.mkdirSync(cacheDir(), { recursive: true });
    fs.writeFileSync(path.join(cacheDir(), key + '.json'), JSON.stringify(data));
  } catch {}
}
const WEEK = 7 * 24 * 3600 * 1000;

// ---------- OpenStreetMap (free) ----------
// The public Overpass servers are slow and often overloaded, so instead of a live
// query per search we download a whole region once ("pack"), keep it on disk for
// two weeks, and answer every search inside it instantly.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const PACK_AGE = 14 * 24 * 3600 * 1000;
// Prospect covers Singapore only, so there is a single pack: the whole country.
const SG_PACK = { key: 'osm-sg', bbox: [1.15, 103.55, 1.52, 104.1], name: 'Singapore' };

function overpassQuery([s, w, n, e]) {
  return `[out:json][timeout:300][bbox:${s},${w},${n},${e}];(
  nwr["shop"]["name"];
  nwr["craft"]["name"];
  nwr["office"]["name"];
  nwr["healthcare"]["name"];
  nwr["beauty"]["name"];
  nwr["amenity"~"^(restaurant|cafe|fast_food|bar|pub|food_court|ice_cream|dentist|doctors|clinic|veterinary|pharmacy|kindergarten|childcare|driving_school|language_school|music_school|prep_school|training|car_wash|car_rental|vehicle_inspection|nightclub|studio|events_venue|coworking_space)$"]["name"];
  nwr["leisure"~"^(fitness_centre|sports_centre|dance|escape_game|amusement_arcade)$"]["name"];
  nwr["tourism"~"^(hotel|hostel|guest_house|apartment)$"]["name"];
);out center tags;`;
}

function bboxAround(lat, lon, r) {
  const dl = r / 111320, dn = dl / Math.cos((lat * Math.PI) / 180);
  return [lat - dl, lon - dn, lat + dl, lon + dn];
}
const packFor = () => SG_PACK;

async function overpassFetch(bbox) {
  const body = new URLSearchParams({ data: overpassQuery(bbox) }).toString();
  let lastErr;
  for (let round = 0; round < 2; round++) {
    for (const ep of OVERPASS) {
      try {
        const j = await fetchJson(ep, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 330000);
        if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark) && !(j.elements || []).length) throw new Error(j.remark);
        return (j.elements || []).map((el) => ({
          id: `${el.type}/${el.id}`, lat: el.lat ?? el.center?.lat, lon: el.lon ?? el.center?.lon, tags: el.tags,
        })).filter((el) => el.lat != null);
      } catch (err) { lastErr = err; await new Promise((r) => setTimeout(r, 2500)); }
    }
  }
  throw new Error('The free OpenStreetMap servers are overloaded right now. Try again in a few minutes. (' + String(lastErr?.message || '').slice(0, 120) + ')');
}

const packMemo = new Map();   // key -> elements
const packLoading = new Map(); // key -> Promise
function loadPack(pack, fresh) {
  if (!fresh) {
    if (packMemo.has(pack.key)) return Promise.resolve({ elements: packMemo.get(pack.key), cached: true });
    const hit = cacheGet(pack.key, PACK_AGE);
    if (hit) { packMemo.set(pack.key, hit); return Promise.resolve({ elements: hit, cached: true }); }
  }
  if (!packLoading.has(pack.key)) {
    packLoading.set(pack.key, overpassFetch(pack.bbox)
      .then((elements) => { cachePut(pack.key, elements); packMemo.set(pack.key, elements); return { elements, cached: false }; })
      .finally(() => packLoading.delete(pack.key)));
  }
  return packLoading.get(pack.key);
}

ipcMain.handle('search:packStatus', (_e, { lat, lon, radius }) => {
  const pack = packFor(lat, lon, radius);
  const ready = packMemo.has(pack.key) || !!cacheGet(pack.key, PACK_AGE);
  return { ready, loading: packLoading.has(pack.key), name: pack.name };
});
ipcMain.handle('search:prefetch', (_e, { lat, lon, radius }) => { loadPack(packFor(lat, lon, radius)).catch(() => {}); });
const sgOnlyMemo = new WeakMap(); // pack elements array -> only those inside Singapore
ipcMain.handle('search:osm', async (_e, { lat, lon, radius, fresh }) => {
  radius = clampRadius(radius);
  const { elements, cached } = await loadPack(packFor(lat, lon, radius), fresh);
  if (!sgOnlyMemo.has(elements)) sgOnlyMemo.set(elements, elements.filter((el) => inSG(el.lat, el.lon)));
  const [s, w, n, e] = bboxAround(lat, lon, radius);
  return { cached, elements: sgOnlyMemo.get(elements).filter((el) => el.lat >= s && el.lat <= n && el.lon >= w && el.lon <= e) };
});

// ---------- Google Places API (New) ----------
const GOOGLE_GROUPS = {
  home: ['plumber', 'electrician', 'roofing_contractor', 'painter', 'locksmith', 'moving_company', 'general_contractor', 'home_improvement_store', 'hardware_store', 'furniture_store', 'home_goods_store', 'laundry', 'storage'],
  food: ['restaurant', 'cafe', 'bakery', 'bar', 'meal_takeaway', 'meal_delivery'],
  health: ['dentist', 'doctor', 'physiotherapist', 'pharmacy', 'veterinary_care', 'hospital'],
  beauty: ['beauty_salon', 'hair_care', 'spa', 'gym', 'nail_salon', 'hair_salon', 'massage'],
  pro: ['lawyer', 'accounting', 'real_estate_agency', 'insurance_agency', 'travel_agency', 'car_repair', 'car_wash', 'car_dealer'],
  retail: ['clothing_store', 'electronics_store', 'jewelry_store', 'shoe_store', 'pet_store', 'book_store', 'florist', 'gift_shop', 'preschool', 'child_care_agency'],
};
const FIELD_MASK = ['id', 'displayName', 'formattedAddress', 'location', 'primaryType', 'primaryTypeDisplayName', 'types',
  'websiteUri', 'nationalPhoneNumber', 'rating', 'userRatingCount', 'editorialSummary', 'businessStatus', 'googleMapsUri',
  'regularOpeningHours.weekdayDescriptions'].map((f) => 'places.' + f).join(',');

function hexGrid(lat, lon, radius, spacing) {
  const pts = [];
  const mLat = 111320, mLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const rowH = spacing * Math.sqrt(3) / 2;
  const n = Math.ceil(radius / rowH) + 1;
  for (let row = -n; row <= n; row++) {
    for (let col = -n; col <= n; col++) {
      const x = col * spacing + (row % 2 ? spacing / 2 : 0), y = row * rowH;
      if (Math.hypot(x, y) <= radius + spacing * 0.3) pts.push({ lat: lat + y / mLat, lon: lon + x / mLon });
    }
  }
  return pts;
}

ipcMain.handle('search:google', async (e, { lat, lon, radius, apiKey, density, fresh }) => {
  radius = clampRadius(radius);
  const key = cacheKey(['g', lat.toFixed(3), lon.toFixed(3), radius, density]);
  if (!fresh) { const hit = cacheGet(key, WEEK); if (hit) return { cached: true, places: hit, errors: [] }; }
  const spacing = density === 'thorough' ? 5000 : 9000;
  const cellR = spacing * 0.72;
  // Only query grid cells that overlap Singapore: no paying for JB or Batam results.
  const mLon = 111320 * Math.cos((lat * Math.PI) / 180);
  const touchesSG = (c) => inSG(c.lat, c.lon) || Array.from({ length: 12 }, (_, k) => (k / 12) * Math.PI * 2)
    .some((a) => inSG(c.lat + (Math.sin(a) * cellR) / 111320, c.lon + (Math.cos(a) * cellR) / mLon));
  const cells = hexGrid(lat, lon, radius, spacing).filter(touchesSG);
  const jobs = [];
  for (const c of cells) for (const [group, types] of Object.entries(GOOGLE_GROUPS)) jobs.push({ c, group, types });

  const badTypes = new Set();
  const errors = [];
  const places = new Map();
  let done = 0;
  const call = (c, types) => fetchJson('https://places.googleapis.com/v1/places:searchNearby', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELD_MASK },
    body: JSON.stringify({ includedTypes: types, maxResultCount: 20, locationRestriction: { circle: { center: { latitude: c.lat, longitude: c.lon }, radius: cellR } } }),
  });
  async function run(job) {
    const types = job.types.filter((t) => !badTypes.has(t));
    try {
      const j = await call(job.c, types);
      for (const p of j.places || []) places.set(p.id, { ...p, _group: job.group });
    } catch (err) {
      const msg = String(err.message);
      if (/API key|PERMISSION_DENIED|403|billing/i.test(msg)) throw new Error('Google rejected the API key: ' + msg.slice(0, 200));
      const bad = types.filter((t) => msg.includes(`'${t}'`) || msg.includes(`"${t}"`) || msg.includes(` ${t}`));
      if (bad.length) { bad.forEach((t) => badTypes.add(t)); return run(job); }
      errors.push(msg.slice(0, 160));
    } finally {
      done++;
      if (!e.sender.isDestroyed()) e.sender.send('search:progress', { done, total: jobs.length });
    }
  }
  const queue = [...jobs];
  const workers = Array.from({ length: 6 }, async () => { while (queue.length) await run(queue.shift()); });
  await Promise.all(workers);
  const list = [...places.values()].filter((p) => p.location && inSG(p.location.latitude, p.location.longitude));
  if (list.length) cachePut(key, list);
  return { cached: false, places: list, errors: [...new Set(errors)].slice(0, 3), requests: jobs.length };
});

// ---------- geocode + IP location ----------
ipcMain.handle('geo:search', async (_e, q) => {
  const j = await fetchJson('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=sg&q=' + encodeURIComponent(q));
  return j.map((r) => ({ name: r.display_name, lat: +r.lat, lon: +r.lon })).filter((r) => inSG(r.lat, r.lon)).slice(0, 6);
});
ipcMain.handle('geo:ip', async () => {
  try { const j = await fetchJson('https://ipwho.is/', {}, 8000); if (j.success !== false && j.latitude) return { lat: j.latitude, lon: j.longitude, label: j.city }; } catch {}
  try { const j = await fetchJson('https://ipapi.co/json/', {}, 8000); if (j.latitude) return { lat: j.latitude, lon: j.longitude, label: j.city }; } catch {}
  return null;
});

// ---------- settings (stored on disk; the page origin's port changes each launch) ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
ipcMain.handle('settings:get', () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } });
ipcMain.handle('settings:set', (_e, s) => { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); return true; });

// ---------- misc ----------
ipcMain.handle('open:external', (_e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
ipcMain.handle('export:csv', async (e, { filename, csv }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: filename, filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (canceled || !filePath) return null;
  fs.writeFileSync(filePath, '﻿' + csv, 'utf8');
  return filePath;
});

// ---------- window ----------
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (_ev, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
  });
  if (contents.getType() === 'webview') {
    // Keep popups ("open in new tab" links) inside the preview window.
    contents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) contents.loadURL(url); return { action: 'deny' }; });
  }
});

app.whenReady().then(async () => {
  const port = await startServer();
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'geolocation'));
  session.fromPartition('persist:preview').setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640,
    backgroundColor: '#05070a',
    title: 'Prospect',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#05070a', symbolColor: '#8b95a7', height: 38 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, webviewTag: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  if (process.env.PROSPECT_SMOKE) require('./smoke')(win, process.env.PROSPECT_SMOKE);
  win.loadURL(`http://127.0.0.1:${port}/app/index.html`);
});
app.on('window-all-closed', () => app.quit());
