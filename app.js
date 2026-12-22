{
const C = Core, $ = id => document.getElementById(id);
const API = {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  search: 'https://nominatim.openstreetmap.org',
  tiles: 'https://tiles.openfreemap.org/planet',
  signals: ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'],
  autobahn: 'https://verkehr.autobahn.de/o/autobahn',
  tomtom: 'https://api.tomtom.com',
  route: { car: 'https://router.project-osrm.org/route/v1/driving/', bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving/', foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving/' }
};
const KINDS = {
  fuel: { label: 'Benzin', one: 'Benzin istasyonu', color: '#c1121f', zoom: 12, icon: 'M5 21V5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2v16M3 21h13M7 7h5v4H7zM14 12h2a2 2 0 0 1 2 2v3a1.500 1.500 0 0 0 3 0V9l-3-3' },
  ev: { label: 'Elektrik şarjı', one: 'Şarj istasyonu', color: '#00796b', zoom: 12, icon: 'M13 2L5 14h6l-1 8l9-13h-7z' },
  market: { label: 'Market ve AVM', one: 'Market / AVM', color: '#8a3ab9', zoom: 12, icon: 'M2 4h3l3 11h10l3-8H6M9 20h.01M17 20h.01' },
  shop: { label: 'Mağazalar', one: 'Mağaza', color: '#b3541e', zoom: 14, icon: 'M5 8h14l1 13H4zM8 10V6a4 4 0 0 1 8 0v4' },
  parking: { label: 'Otopark', one: 'Otopark', color: '#0b4a9e', zoom: 14, icon: 'M8 21V3h5a5 5 0 0 1 0 11H8' },
  service: { label: 'Servis ve lastik', one: 'Araç servisi', color: '#455a64', zoom: 12, icon: 'M14 6a5 5 0 0 1 6-3l-3 3l1 2l2 1l3-3a5 5 0 0 1-7 6L8 21a2 2 0 0 1-4-3l9-9a5 5 0 0 1 1-3z' },
  signal: { label: 'Trafik lambaları', one: 'Trafik lambası', color: '#263238', zoom: 14, icon: 'M8 2h8v20H8zM12 6h.01M12 12h.01M12 18h.01' },
  works: { label: 'Yol çalışmaları', one: 'Yol çalışması', color: '#ffcc00', ink: '#1c1600', zoom: 12, icon: 'M10 3h4l5 18H5zM8.500 9h7M7 15h10' }
};
const MODES = { car: 'Araba', bike: 'Bisiklet', foot: 'Yürüyüş' };
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('nav.' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('nav.' + k, JSON.stringify(v)); } catch {} }
};
const S = {
  on: new Set(store.get('layers', ['fuel', 'works', 'signal'])), mode: store.get('mode', 'car'), key: store.get('tomtom', ''),
  me: null, heading: null, from: null, to: null, vias: [], routes: [], pick: 0, along: { fuel: [], ev: [], signal: [], works: [] },
  places: new Map(), loaded: null, nav: null, muted: false, sheet: null
};
if (!(S.mode in MODES)) S.mode = 'car';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null && k !== false)); return e; };
const btn = (text, onclick, main) => el('button', { type: 'button', textContent: text, onclick, className: main ? 'main' : '' });
const iconSvg = k => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><circle cx="32" cy="32" r="29" fill="${KINDS[k].color}" stroke="#fff" stroke-width="4"/><path transform="translate(14 14) scale(1.5)" d="${KINDS[k].icon}" fill="none" stroke="${KINDS[k].ink || '#fff'}" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const iconUrl = k => 'data:image/svg+xml,' + encodeURIComponent(iconSvg(k));
let noticeTimer;
const notice = (text, ms = 6000) => { clearTimeout(noticeTimer); $('notice').textContent = text || ''; $('notice').hidden = !text; if (text && ms) noticeTimer = setTimeout(() => $('notice').hidden = true, ms); };
const getJson = async (url, opt = {}, ms = 25000) => {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { ...opt, signal: ctl.signal }); if (r.status === 204) return {}; if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
};

// ---------- Harita ----------
const map = new maplibregl.Map({ container: 'map', style: API.style, center: store.get('center', [13.405, 52.52]), zoom: store.get('zoom', 13), attributionControl: false, maxPitch: 60 });
map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap katkıcıları · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Haritayı düzelt</a>' }), 'bottom-left');
const fc = features => ({ type: 'FeatureCollection', features });
const pt = p => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p.at }, properties: { id: p.id, kind: p.kind, name: p.name } });
let ready = false;
map.on('error', e => { if (!ready) notice('Harita yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.', 0); else console.warn(e.error?.message); });
map.on('style.load', async () => {
  await Promise.all(Object.keys(KINDS).map(k => new Promise(done => {
    const im = new Image(64, 64); im.onload = () => { map.addImage('k-' + k, im, { pixelRatio: 2 }); done(); }; im.onerror = done; im.src = iconUrl(k);
  })));
  map.addSource('routes', { type: 'geojson', data: fc([]) });
  map.addSource('places', { type: 'geojson', data: fc([]) });
  const firstLabel = map.getStyle().layers.find(l => l.type === 'symbol')?.id;
  const join = { 'line-cap': 'round', 'line-join': 'round' };
  map.addLayer({ id: 'route-alt', type: 'line', source: 'routes', filter: ['!', ['get', 'on']], layout: join, paint: { 'line-color': '#7f95b5', 'line-width': 7 } }, firstLabel);
  map.addLayer({ id: 'route-case', type: 'line', source: 'routes', filter: ['get', 'on'], layout: join, paint: { 'line-color': '#fff', 'line-width': 12 } }, firstLabel);
  map.addLayer({ id: 'route', type: 'line', source: 'routes', filter: ['get', 'on'], layout: join, paint: { 'line-color': '#1565d8', 'line-width': 7 } }, firstLabel);
  const layout = { 'icon-image': ['concat', 'k-', ['get', 'kind']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 0.95] };
  map.addLayer({ id: 'signals', type: 'symbol', source: 'places', filter: ['==', ['get', 'kind'], 'signal'], minzoom: 13, layout: { ...layout, 'icon-size': 0.55, 'icon-allow-overlap': true } });
  map.addLayer({ id: 'places', type: 'symbol', source: 'places', filter: ['!=', ['get', 'kind'], 'signal'], layout: { ...layout, 'text-field': ['step', ['zoom'], '', 15, ['get', 'name']], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 }, paint: { 'text-color': '#10203a', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
  ready = true; notice('');
  setTraffic(); drawPlaces(); drawRoutes(); loadArea();
});
const setTraffic = () => {
  if (!ready) return;
  if (map.getLayer('traffic')) map.removeLayer('traffic');
  if (map.getSource('traffic')) map.removeSource('traffic');
  if (!S.key) return;
  map.addSource('traffic', { type: 'raster', tileSize: 256, maxzoom: 20, attribution: '© TomTom', tiles: [`${API.tomtom}/maps/orbis/traffic/flow/raster/tile/{z}/{x}/{y}?apiVersion=2&style=light&tileSize=256&key=${encodeURIComponent(S.key)}`] });
  map.addLayer({ id: 'traffic', type: 'raster', source: 'traffic', paint: { 'raster-opacity': 0.8 } }, 'route-alt');
};

// ---------- Çevredeki yerler ----------
const visible = () => [...S.places.values()].filter(p => S.on.has(p.kind));
const drawPlaces = () => {
  if (!ready) return;
  const extra = S.routes.length ? Object.entries(S.along).filter(([k]) => S.on.has(k)).flatMap(([, v]) => v) : [];
  map.getSource('places').setData(fc([...new Map([...visible(), ...extra].map(p => [p.id, p])).values()].map(pt)));
};
let areaTimer, areaRun = 0, tileUrl = null;
const loadArea = () => { clearTimeout(areaTimer); areaTimer = setTimeout(loadNow, 600); };
// Yerler, haritanın kendi z14 karolarından okunur; böylece haritada ne varsa listede de o olur.
const tiles = new Map();
const tile = async key => {
  if (!tiles.has(key)) tiles.set(key, (async () => {
    tileUrl ??= getJson(API.tiles).then(j => j.tiles[0]).catch(e => { tileUrl = null; throw e; });
    const [x, y] = key.split('/').map(Number), r = await fetch((await tileUrl).replace('{z}', 14).replace('{x}', x).replace('{y}', y));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = await r.arrayBuffer();
    return buf.byteLength ? C.tilePlaces(new MVT.VectorTile(new MVT.PbfReader(new Uint8Array(buf))), x, y) : [];
  })().catch(e => { tiles.delete(key); throw e; }));
  if (tiles.size > 500) tiles.delete(tiles.keys().next().value);
  return tiles.get(key);
};
const tileSet = async keys => { const res = await Promise.allSettled(keys.map(tile)); if (keys.length && res.every(r => r.status === 'rejected')) throw res[0].reason; return { items: C.unique(res.flatMap(r => r.value || [])), partial: res.some(r => r.status === 'rejected') }; };
const fetchSignals = async (inner, ms = 15000) => {
  let err;
  for (const url of API.signals) {
    try { const j = await getJson(url, { method: 'POST', body: new URLSearchParams({ data: `[out:json][timeout:20];(node[highway=traffic_signals]${inner};node[crossing=traffic_signals]${inner};);out skel 8000;` }) }, ms); if (j.remark || !j.elements) throw new Error(j.remark || 'boş yanıt'); return C.signals(j); }
    catch (e) { err = e; }
  }
  throw err;
};
const areaKinds = () => [...S.on].filter(k => map.getZoom() >= KINDS[k].zoom);
const swap = (test, items) => { for (const [id, p] of S.places) if (test(p)) S.places.delete(id); items.forEach(p => S.places.set(p.id, p)); };
const refresh = () => { drawPlaces(); if (S.sheet === 'list') showList(S.listKind); };
const loadNow = async () => {
  if (!ready || S.nav || !S.on.size) return;
  const run = ++areaRun, kinds = areaKinds(), far = [...S.on].filter(k => !kinds.includes(k));
  if (far.length && !S.routes.length) notice(`${far.map(k => KINDS[k].label).join(', ')} için haritayı yakınlaştır.`, 4000);
  const b = map.getBounds(), box = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  const jobs = [];
  if (kinds.includes('works')) jobs.push(loadLive(box));
  if (kinds.some(k => k !== 'signal')) jobs.push((async () => {
    S.loading = true;
    try { const { items, partial } = await tileSet(C.boxTiles(box).slice(0, 200)); if (run !== areaRun) return; swap(p => p.kind !== 'signal' && !p.src, items.filter(p => map.getZoom() >= KINDS[p.kind].zoom)); if (partial) notice('Çevredeki yerlerin bir kısmı yüklenemedi.'); }
    catch { if (run === areaRun) notice('Çevredeki yerler yüklenemedi.'); }
    finally { if (run === areaRun) S.loading = false; }
    refresh();
  })());
  if (kinds.includes('signal') && !(S.sigBox && box[0] >= S.sigBox[0] && box[1] >= S.sigBox[1] && box[2] <= S.sigBox[2] && box[3] <= S.sigBox[3])) jobs.push((async () => {
    const px = (box[2] - box[0]) / 3, py = (box[3] - box[1]) / 3, wide = [box[0] - px, box[1] - py, box[2] + px, box[3] + py];
    try { const items = await fetchSignals(`(${[wide[1], wide[0], wide[3], wide[2]].map(n => n.toFixed(5))})`); if (run !== areaRun) return; swap(p => p.kind === 'signal', items); S.sigBox = wide; refresh(); }
    catch { if (run === areaRun) notice('Trafik lambası sunucusu şu an yanıt vermiyor.'); }
  })());
  await Promise.all(jobs);
};

// ---------- Kazı, kapanma, gecikme ----------
const roadCache = new Map();
const autobahnRoad = async road => {
  const hit = roadCache.get(road);
  if (hit && Date.now() - hit.t < 300000) return hit.items;
  const res = await Promise.allSettled(['roadworks', 'warning', 'closure'].map(async k => C.autobahn(k, await getJson(`${API.autobahn}/${road}/services/${k}`), road)));
  if (res.every(r => r.status === 'rejected')) throw res[0].reason;
  const items = res.flatMap(r => r.value || []);
  roadCache.set(road, { t: Date.now(), items });
  return items;
};
let ttCache = null;
const tomtomArea = async box => {
  if (!S.key) return [];
  if (ttCache && Date.now() - ttCache.t < 180000 && box[0] >= ttCache.box[0] && box[1] >= ttCache.box[1] && box[2] <= ttCache.box[2] && box[3] <= ttCache.box[3]) return ttCache.items;
  const p = 0.03, wide = [box[0] - p, box[1] - p, box[2] + p, box[3] + p];
  const area = C.dist([wide[0], wide[1]], [wide[2], wide[1]]) * C.dist([wide[0], wide[1]], [wide[0], wide[3]]) / 1e6;
  if (area > 9500) return null;
  const items = C.tomtomIncidents(await getJson(`${API.tomtom}/maps/orbis/traffic/incidents/details?apiVersion=2&bbox=${wide.map(n => n.toFixed(5))}&timeValidity=present`, { headers: { 'TomTom-Api-Key': S.key, Attributes: 'incidents(type,geometry(type,coordinates),properties(id,iconCategory,endTime,from,to,delayInSeconds))' } }));
  ttCache = { t: Date.now(), box: wide, items };
  return items;
};
const roadsInView = () => {
  const out = new Set();
  for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation_name', filter: ['==', ['get', 'class'], 'motorway'] }))
    for (const m of String(f.properties.ref || '').matchAll(/\bA\s?(\d{1,3})\b/g)) out.add('A' + m[1]);
  return [...out].slice(0, 6);
};
const loadLive = async box => {
  const res = await Promise.allSettled([...roadsInView().map(autobahnRoad), tomtomArea(box)]);
  swap(p => p.src, res.flatMap(r => r.value || [])); refresh();
};

// ---------- Panel ----------
const sheet = (name, ...kids) => { S.sheet = name; $('body').replaceChildren(...kids.filter(Boolean)); $('sheet').hidden = false; $('sheet').scrollTop = 0; };
const closeSheet = () => { $('sheet').hidden = true; S.sheet = null; };
const label = p => p.name || KINDS[p.kind]?.one || 'Seçilen nokta';
const here = () => S.me?.at || map.getCenter().toArray();
const item = (p, right) => {
  const b = el('button', { type: 'button', className: 'item', onclick: () => showPlace(p) });
  const small = p.kind in KINDS ? [p.what && p.what !== p.name ? p.what : KINDS[p.kind].one, address(p.tags || {}) || p.info, p.delay ? C.dur(p.delay) + ' gecikme' : ''].filter(Boolean).join(' · ') : p.info;
  b.append(p.kind in KINDS ? el('img', { src: iconUrl(p.kind), alt: '' }) : el('span'), el('span', {}, el('b', { textContent: label(p) }), el('small', { textContent: small || '' })), el('span', { textContent: right }));
  return el('li', {}, b);
};
const address = t => [[t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ');
const showList = kind => {
  S.listKind = kind;
  const o = here(), all = [...S.places.values()].filter(p => p.kind === kind).map(p => ({ p, d: C.dist(o, p.at) })).sort((a, b) => a.d - b.d);
  sheet('list', el('h2', { textContent: KINDS[kind].label }),
    el('p', { className: 'mute', textContent: all.length ? `Bu bölgede ${all.length} kayıt, ${S.me ? 'konumuna' : 'harita merkezine'} yakınlık sırasıyla` : S.loading ? 'Yükleniyor…' : 'Bu bölgede kayıt bulunamadı. Haritayı yakınlaştır veya kaydır.' }),
    el('ul', {}, ...all.slice(0, 60).map(x => item(x.p, C.km(x.d)))));
};
const FUEL = { diesel: 'Dizel', octane_95: 'Süper 95', octane_98: 'Süper 98', octane_100: 'Süper 100', e5: 'E5', e10: 'E10', lpg: 'LPG', cng: 'CNG', lng: 'LNG', h2: 'Hidrojen', adblue: 'AdBlue', HGV_diesel: 'Kamyon dizeli', HVO100: 'HVO100' };
const SOCK = { type2: 'Tip 2', type2_combo: 'CCS', chademo: 'CHAdeMO', schuko: 'Schuko', tesla_supercharger: 'Tesla Supercharger', type2_cable: 'Tip 2 (kablolu)' };
const facts = p => {
  const t = p.tags || {}, yes = v => v && v !== 'no';
  const rows = [
    ['Adres', address(t) || p.address], ['Açılış saatleri', t.opening_hours === '24/7' ? 'Her zaman açık' : t.opening_hours],
    ['Yakıt', Object.keys(FUEL).filter(f => yes(t['fuel:' + f])).map(f => FUEL[f]).join(', ')],
    ['Soket', Object.keys(SOCK).filter(s => yes(t['socket:' + s])).map(s => SOCK[s] + (/^\d+$/.test(t['socket:' + s]) ? ' × ' + t['socket:' + s] : '') + (t[`socket:${s}:output`] ? ' (' + t[`socket:${s}:output`] + ')' : '')).join(', ')],
    ['İşletme', t.operator || t.brand], ['Kapasite', t.capacity], ['Ücret', { yes: 'Ücretli', no: 'Ücretsiz' }[t.fee]], ['Telefon', t.phone || t['contact:phone']],
    ['Yön', p.kind === 'works' && p.info], ['Gecikme', p.delay ? C.dur(p.delay) : ''], ['Durum', p.closed ? 'Yol kapalı' : ''], ['Bitiş', p.until ? new Date(p.until).toLocaleString('tr', { dateStyle: 'medium', timeStyle: 'short' }) : ''], ['Kaynak', p.src]
  ].filter(r => r[1]);
  return el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })]));
};
let pin;
// Karolarda yalnızca ad vardır; saat, telefon, yakıt türü gibi ayrıntılar yere dokununca alınır.
const enrich = async p => {
  if (!p.osm || p.full) return;
  p.full = true;
  try {
    const [r] = await getJson(`${API.search}/lookup?` + new URLSearchParams({ osm_ids: p.osm, format: 'jsonv2', extratags: 1, addressdetails: 1, 'accept-language': 'tr,de,en' }));
    if (!r) return;
    p.tags = r.extratags || {}; p.address = short(r); p.name ||= r.name || p.tags.brand || p.tags.operator || '';
    if (S.shown === p && S.sheet === 'place') showPlace(p, false);
  } catch { p.full = false; }
};
const short = r => { const a = r.address || {}, town = a.city || a.town || a.village || a.municipality || ''; return [[a.road, a.house_number].filter(Boolean).join(' '), [a.postcode, town].filter(Boolean).join(' ')].filter(Boolean).join(', ') || r.display_name; };
const showPlace = (p, move = true) => {
  S.shown = p; if (move) enrich(p);
  pin?.remove(); if (!(p.kind in KINDS)) pin = new maplibregl.Marker({ color: '#c1121f' }).setLngLat(p.at).addTo(map);
  if (move && !S.nav) goTo(p.at, 15);
  const site = p.tags?.website || p.tags?.['contact:website'];
  sheet('place', el('h2', { textContent: label(p) }), p.kind in KINDS && el('p', { className: 'mute', textContent: KINDS[p.kind].one }),
    p.kind === 'signal' && el('p', { className: 'mute', textContent: 'Yalnızca lambanın yeri biliniyor; o anki rengi açık veride yok.' }), facts(p),
    p.text && el('p', { textContent: p.text, style: 'white-space:pre-line' }),
    site && /^https?:\/\//.test(site) && el('p', {}, el('a', { href: site, target: '_blank', rel: 'noopener', textContent: 'Web sitesi' })),
    p.kind !== 'works' && el('div', { className: 'row' }, btn('Buraya git', () => { S.to = p; S.vias = []; plan(); }, true),
      S.routes.length ? btn('Durak ekle', () => { S.vias.push(p); plan(); }) : btn('Buradan başla', () => { S.from = p; closeSheet(); if (S.to) plan(); else notice('Başlangıç seçildi. Şimdi gideceğin yeri ara.'); })));
};
const goTo = (center, zoom) => { const q = pad(); map.easeTo({ center, zoom: Math.max(map.getZoom(), zoom), offset: [(q.left - q.right) / 2, (q.top - q.bottom) / 2] }); };
const pad = () => innerWidth >= 760 ? { left: 440, top: 40, right: 40, bottom: 40 } : { left: 30, right: 30, top: 130, bottom: Math.round(innerHeight * 0.5) };
const recents = () => store.get('recent', []);
const remember = p => store.set('recent', [{ name: p.name, info: p.info, at: p.at }, ...recents().filter(r => C.dist(r.at, p.at) > 20)].slice(0, 8));

// ---------- Arama ----------
let lastSearch = 0;
$('searchForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('q').value.trim(); if (!q) return;
  $('q').blur();
  sheet('search', el('h2', { textContent: 'Aranıyor…' }));
  await new Promise(r => setTimeout(r, Math.max(0, lastSearch + 1100 - Date.now()))); lastSearch = Date.now();
  const b = map.getBounds();
  try {
    const url = `${API.search}/search?` + new URLSearchParams({ q, format: 'jsonv2', limit: 12, addressdetails: 1, extratags: 1, 'accept-language': 'tr,de,en', viewbox: [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map(n => n.toFixed(4)).join() });
    const o = here(), list = (await getJson(url).catch(() => new Promise(r => setTimeout(r, 1500)).then(() => getJson(url)))).map(r => ({ id: 's' + r.place_id, at: [+r.lon, +r.lat], name: r.name && !/^\d+\s?\w?$/.test(r.name) ? r.name : [r.address?.road, r.address?.house_number].filter(Boolean).join(' ') || r.display_name.split(',')[0], info: short(r), address: short(r), tags: r.extratags || {} }));
    sheet('search', el('h2', { textContent: list.length ? 'Sonuçlar' : 'Sonuç bulunamadı' }), !list.length && el('p', { textContent: 'Sokak adını ve şehri birlikte yazmayı dene.' }),
      el('ul', {}, ...list.map(p => item({ ...p, address: p.info }, C.km(C.dist(o, p.at))))));
  } catch { sheet('search', el('h2', { textContent: 'Arama yapılamadı' }), el('p', { textContent: 'İnternet bağlantını kontrol edip yeniden dene.' })); }
};
$('q').onfocus = () => { const r = recents(); if (!$('q').value && r.length && !S.routes.length) sheet('recent', el('h2', { textContent: 'Son gidilenler' }), el('ul', {}, ...r.map(p => item({ ...p, id: 'r', tags: {} }, C.km(C.dist(here(), p.at)))))); };
const dropPin = async at => {
  const p = { id: 'pin', at, name: 'Seçilen nokta', info: '', tags: {} };
  showPlace(p);
  try {
    const r = await getJson(`${API.search}/reverse?` + new URLSearchParams({ lat: at[1], lon: at[0], format: 'jsonv2', 'accept-language': 'tr,de,en' }));
    if (r.display_name && S.sheet === 'place' && $('body').querySelector('h2')?.textContent === 'Seçilen nokta') showPlace({ ...p, name: r.name || [r.address?.road, r.address?.house_number].filter(Boolean).join(' ') || p.name, address: short(r) });
  } catch {}
};

// ---------- Rota ----------
let planRun = 0;
const planPoints = () => [S.from || (S.me && { at: S.me.at, name: 'Konumum' }), ...S.vias, S.to];
const fetchRoutes = async pts => {
  const at = pts.map(p => p.at);
  if (S.key && S.mode === 'car') {
    try {
      const j = await getJson(`${API.tomtom}/routing/1/calculateRoute/${at.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(':')}/json?` + new URLSearchParams({ key: S.key, traffic: true, travelMode: 'car', computeTravelTimeFor: 'all', instructionsType: 'coded', language: 'de-DE', maxAlternatives: at.length === 2 ? 2 : 0 }));
      return { live: true, routes: j.routes.map(C.tomtomRoute) };
    } catch (e) { console.warn('tomtom', e.message); notice('TomTom rotası alınamadı, trafiksiz rota gösteriliyor.'); }
  }
  const j = await getJson(API.route[S.mode] + at.map(p => p.map(n => n.toFixed(6)).join()).join(';') + `?overview=full&geometries=geojson&steps=true&alternatives=${at.length === 2 ? 2 : false}`);
  if (j.code !== 'Ok') throw new Error(j.code);
  return { live: false, routes: j.routes.map(C.osrmRoute) };
};
const plan = async () => {
  const run = ++planRun;
  if (!S.from && !S.me) { sheet('wait', el('h2', { textContent: 'Konumun bekleniyor…' }), el('p', { textContent: 'Konum izni ver veya başlangıç için haritada bir noktaya uzun basıp “Buradan başla”yı seç.' })); if (!await locate(false) || run !== planRun) return; }
  sheet('route', el('h2', { textContent: 'Rota hesaplanıyor…' }));
  try {
    const { routes, live } = await fetchRoutes(planPoints());
    if (run !== planRun) return;
    S.routes = routes; S.live = live; S.pick = 0; if (S.to.name !== 'Seçilen nokta') remember(S.to);
    fit(); drawRoutes(); showRoute(); loadAlong();
  } catch (e) {
    if (run !== planRun) return;
    S.routes = []; drawRoutes();
    sheet('route', el('h2', { textContent: 'Rota bulunamadı' }), el('p', { textContent: 'Başlangıç ve hedef arasında bu ulaşım türüyle yol bulunamadı ya da rota sunucusuna ulaşılamadı.' }), el('div', { className: 'row' }, btn('Yeniden dene', plan, true)));
  }
};
const drawRoutes = () => { if (ready) map.getSource('routes').setData(fc(S.routes.map((r, i) => ({ type: 'Feature', properties: { on: i === S.pick, i }, geometry: { type: 'LineString', coordinates: r.line } })))); };
const fit = () => { map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); const b = new maplibregl.LngLatBounds(); S.routes[S.pick].line.forEach(p => b.extend(p)); map.fitBounds(b, { padding: pad(), maxZoom: 16 }); };
const clearRoute = () => { planRun++; S.routes = []; S.vias = []; S.to = S.from = null; S.along = { fuel: [], ev: [], signal: [], works: [] }; S.alongNote = ''; pin?.remove(); drawRoutes(); drawPlaces(); closeSheet(); loadArea(); };
const showRoute = () => {
  const r = S.routes[S.pick]; if (!r || S.nav) return;
  const seg = el('div', { className: 'seg' }, ...Object.entries(MODES).map(([k, v]) => { const b = btn(v, () => { S.mode = k; store.set('mode', k); plan(); }); b.setAttribute('aria-pressed', k === S.mode); return b; }));
  const a = S.along, stop = (title, list) => list.length ? [el('h3', { textContent: title }), el('ul', {}, ...list.slice(0, 25).map(p => item(p, C.km(p.along))))] : [];
  const sig = a.signal.length ? C.junctions(a.signal.map(p => p.along)) : 0;
  sheet('route', el('div', { className: 'big', textContent: `${C.dur(r.seconds)} · ${C.km(r.meters)}` }),
    el('p', { className: 'mute', textContent: `${label(planPoints()[0] || { name: 'Konumum' })} → ${[...S.vias, S.to].map(label).join(' → ')}` }),
    el('p', { textContent: S.live ? (r.delay >= 60 ? `Trafik nedeniyle ${C.dur(r.delay)} gecikme var.` : 'Şu an trafik gecikmesi yok.') : S.mode === 'car' ? 'Süre canlı trafik içermiyor.' : '' }), seg,
    S.routes.length > 1 && el('div', { className: 'seg' }, ...S.routes.map((x, i) => { const b = btn(`${i + 1}. ${C.dur(x.seconds)}`, () => { S.pick = i; drawRoutes(); showRoute(); loadAlong(); }); b.setAttribute('aria-pressed', i === S.pick); return b; })),
    el('div', { className: 'row' }, btn('Başlat', () => startNav(false), true), btn('Önizle', () => startNav(true)), btn('Rotayı sil', clearRoute)),
    a.works.length ? el('p', { className: 'warn', textContent: `Rotada ${a.works.length} yol çalışması veya trafik uyarısı var.` }) : null,
    sig ? el('p', { textContent: `Yolda yaklaşık ${sig} trafik lambalı kavşak veya geçit var.` }) : null,
    S.alongNote ? el('p', { className: 'mute', textContent: S.alongNote }) : null,
    ...stop('Yol çalışmaları ve uyarılar', a.works), ...(S.mode === 'car' ? [...stop('Yol üstündeki benzinlikler', a.fuel), ...stop('Yol üstündeki şarj istasyonları', a.ev)] : []),
    el('h3', { textContent: 'Yol tarifi' }), el('ul', {}, ...r.steps.filter(s => !s.quiet).map(s => { const b = el('button', { type: 'button', className: 'item', onclick: () => goTo(C.at(r.line, r.cum, s.along).point, 17) }, el('span'), el('b', { textContent: C.sentence(s) }), el('span', { textContent: C.km(s.along) })); b.firstChild.innerHTML = `<svg viewBox="0 0 48 48" class="mini"><path d="${PATHS[s.icon] || PATHS.up}"/></svg>`; return el('li', {}, b); })));
};
const onRoute = (r, list, max) => list.map(p => { const q = C.project(r.line, r.cum, p.at); return { ...p, off: q.off, along: q.along }; }).filter(p => p.off <= max).sort((x, y) => x.along - y.along);
const loadAlong = async () => {
  const r = S.routes[S.pick]; if (!r) return;
  S.along = { fuel: [], ev: [], signal: [], works: [] }; S.alongNote = 'Yol üstündeki uyarılar ve istasyonlar yükleniyor…'; showRoute();
  const long = r.meters > 80000, line = C.thin(r.line, 180), keys = C.lineTiles(r.line, 300), MAX = 160;
  const lngs = r.line.map(p => p[0]), lats = r.line.map(p => p[1]);
  const box = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
  // İnceltilmiş çizgi virajları keser; arama çemberi buna göre geniş tutulur, süzme asıl çizgiye göre yapılır.
  const radius = 25 + Math.min(300, Math.round(r.meters / 180 / 2));
  const sig = long ? Promise.resolve([]) : fetchSignals(`(around:${radius},${line.map(p => p[1].toFixed(5) + ',' + p[0].toFixed(5)).join()})`, 25000);
  const note = new Set();
  const step = () => { if (S.routes[S.pick] !== r) return false; S.along.works.sort((x, y) => x.along - y.along); drawPlaces(); if (S.sheet === 'route') showRoute(); return true; };
  await Promise.all([
    tileSet(keys.slice(0, MAX)).then(({ items, partial }) => {
      if (S.routes[S.pick] !== r) return;
      const of = k => items.filter(p => p.kind === k);
      S.along.fuel = onRoute(r, of('fuel'), 300); S.along.ev = onRoute(r, of('ev'), 300); S.along.works.push(...onRoute(r, of('works'), 20));
      if (partial) note.add('İstasyonların bir kısmı yüklenemedi.');
      if (keys.length > MAX) note.add('Rota çok uzun; istasyonlar yalnızca ilk bölüm için gösteriliyor.');
      step();
    }).catch(() => note.add('İstasyon bilgisi alınamadı.')),
    sig.then(items => { if (S.routes[S.pick] !== r) return; S.along.signal = onRoute(r, items, 25); step(); }).catch(() => note.add('Trafik lambası sunucusu yanıt vermiyor, lambalar sayılamadı.')),
    ...r.refs.map(road => autobahnRoad(road).then(items => { if (S.routes[S.pick] !== r) return; S.along.works.push(...onRoute(r, items, 80).filter(w => C.sameWay(r.line, r.cum, w))); step(); }).catch(() => note.add('Otoyol çalışmaları alınamadı.'))),
    tomtomArea(box).then(items => { if (!items) note.add('Rota çok uzun olduğu için şehir içi canlı olaylar gösterilemiyor.'); else if (S.routes[S.pick] === r) { S.along.works.push(...onRoute(r, items, 40).filter(w => C.sameWay(r.line, r.cum, w))); step(); } }).catch(() => note.add('TomTom trafik olayları alınamadı.'))
  ]);
  if (long) note.add('80 km üzerindeki rotalarda trafik lambaları sayılmaz.');
  if (S.routes[S.pick] !== r) return;
  const notes = [...note];
  S.alongNote = notes.join(' ');
  drawPlaces(); if (S.sheet === 'route') showRoute();
};

// ---------- Konum ----------
let puck, watch = null;
const drawPuck = (at, head) => {
  if (!puck) { const d = el('div'); d.append(el('div', { className: 'puck' })); puck = new maplibregl.Marker({ element: d, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat(at).addTo(map); }
  puck.setLngLat(at); puck.getElement().firstChild.className = 'puck' + (S.nav && head != null ? ' go' : ''); puck.setRotation(head || 0);
};
const onPos = pos => {
  const at = [pos.coords.longitude, pos.coords.latitude];
  S.me = { at, acc: pos.coords.accuracy, speed: pos.coords.speed, head: pos.coords.heading };
  if (S.nav && !S.nav.sim) tick(at, pos.coords.accuracy, pos.coords.heading); else if (!S.nav) drawPuck(at);
};
const locate = (fly = true) => new Promise(done => {
  if (!navigator.geolocation) { notice('Bu tarayıcı konum paylaşmıyor.'); return done(false); }
  navigator.geolocation.getCurrentPosition(pos => {
    onPos(pos); if (fly) map.easeTo({ center: S.me.at, zoom: Math.max(map.getZoom(), 15) });
    if (watch == null) watch = navigator.geolocation.watchPosition(onPos, () => {}, { enableHighAccuracy: true, maximumAge: 1000 });
    done(true);
  }, e => { notice(e.code === 1 ? 'Konum izni kapalı. Tarayıcı ayarlarından bu siteye konum izni ver.' : 'Konum bulunamadı.'); done(false); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
});
$('locate').onclick = () => { if (S.nav) { S.nav.free = false; follow(S.nav.last); } else locate(); };

// ---------- Sürüş ----------
const say = text => {
  if (S.muted || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text); u.lang = 'tr-TR'; const v = speechSynthesis.getVoices().find(v => v.lang.replace('_', '-').startsWith('tr')); if (v) u.voice = v;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
};
const PATHS = { left: 'M34 42V22a6 6 0 0 0-6-6H12M20 7l-9 9 9 9', right: 'M14 42V22a6 6 0 0 1 6-6h16M28 7l9 9-9 9', sleft: 'M30 42V28L15 12M15 25V12h13', sright: 'M18 42V28l15-16M33 25V12H20', up: 'M24 42V8M13 19L24 8l11 11', uturn: 'M34 42V18a10 10 0 0 0-20 0v16M6 27l8 8 8-8', round: 'M24 44V34M24 34a10 10 0 1 1 9-6M41 24l-8 5-4-9', flag: 'M14 44V6h22l-6 8 6 8H14' };
const wake = async () => { try { S.lock = await navigator.wakeLock?.request('screen'); } catch {} };
document.addEventListener('visibilitychange', () => { if (S.nav && document.visibilityState === 'visible') wake(); });
const NEAR = { car: [500, 200, 50], bike: [200, 60, 25], foot: [100, 30, 15] };
const startNav = sim => {
  const r = S.routes[S.pick];
  if (!sim && !S.me) { locate(false).then(ok => ok && startNav(false)); return; }
  if (!sim && C.project(r.line, r.cum, S.me.at).off > 1000) { notice('Rotanın başlangıcından uzaktasın. Önizleyebilir veya kendi konumundan rota çizebilirsin.'); return; }
  S.nav = { r, along: 0, said: {}, warned: new Set(), miss: 0, sim, free: false, last: null, rerouteAt: 0 };
  document.body.classList.add('driving'); closeSheet(); $('turn').hidden = $('nav').hidden = false;
  if (sim) {
    say('Önizleme başladı.');
    const v = Math.max(12, r.meters / 90); let t0 = performance.now(), d = 0;
    const run = now => { if (!S.nav?.sim || S.nav.r !== r) return; d += v * Math.min(0.2, (now - t0) / 1000); t0 = now; const p = C.at(r.line, r.cum, d); tick(p.point, 5, p.bearing); if (S.nav) requestAnimationFrame(run); };
    requestAnimationFrame(run);
  } else { wake(); say(C.sentence(r.steps[0])); tick(S.me.at, S.me.acc, S.me.head); }
};
const stopNav = () => {
  S.nav = null; S.lock?.release?.(); S.lock = null; document.body.classList.remove('driving'); $('turn').hidden = $('nav').hidden = $('alert').hidden = true;
  map.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } }); if (S.me) drawPuck(S.me.at); if (S.routes.length) { showRoute(); fit(); }
};
const follow = p => { if (p && !S.nav.free) map.jumpTo({ center: p.point, bearing: p.bearing, pitch: 50, zoom: S.mode === 'car' ? 16.500 : 17.500, padding: { top: Math.round(innerHeight * 0.35), bottom: 0, left: 0, right: 0 } }); };
const tick = (at, acc, head) => {
  const n = S.nav, r = n.r, total = r.cum[r.cum.length - 1], q = C.project(r.line, r.cum, at, n.along);
  const lost = q.off > Math.max(45, Math.min(acc || 0, 100) * 1.500);
  n.miss = lost ? n.miss + 1 : 0;
  if (!lost) n.along = q.along;
  const pose = { point: lost ? at : q.point, bearing: lost && head != null ? head : C.at(r.line, r.cum, n.along).bearing };
  n.last = pose; drawPuck(pose.point, pose.bearing); follow(pose);
  if (n.miss >= 3 && !n.sim) return reroute(at);
  let i = r.steps.findIndex(s => s.along > n.along + 5 && !s.quiet); if (i < 0) i = r.steps.length - 1;
  const s = r.steps[i], d = Math.max(0, s.along - n.along);
  $('turnDist').textContent = C.km(d); $('turnText').textContent = C.sentence(s); $('turnIcon').firstChild.setAttribute('d', PATHS[s.icon] || PATHS.up);
  const left = total - n.along, sec = r.seconds * left / total;
  $('eta').textContent = new Date(Date.now() + sec * 1000).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' }); $('left').textContent = `${C.dur(sec)} · ${C.km(left)}`;
  const lv = NEAR[S.mode].findLastIndex(x => d <= x), key = i;
  if (lv >= 0 && (n.said[key] ?? -1) < lv && left > 30) { n.said[key] = lv; say(lv === 2 ? C.sentence(s) : `${C.kmSay(d)} sonra ${s.act}${s.road ? ', ' + s.road : ''}`); }
  const next = S.along.works.find(w => w.along > n.along && w.along - n.along < 700);
  $('alert').hidden = !next;
  if (next) { const what = next.what || 'Yol çalışması'; $('alert').textContent = `${C.km(next.along - n.along)} sonra: ${what}${next.delay ? ', gecikme ' + C.dur(next.delay) : ''}`; if (!n.warned.has(next.id)) { n.warned.add(next.id); if (lv < 1) say(`Dikkat, ileride ${what.toLocaleLowerCase('tr')}.`); } }
  if (left < (n.sim ? 3 : 25)) { say('Hedefinize vardınız.'); stopNav(); }
};
const reroute = async at => {
  const n = S.nav; if (n.busy || Date.now() - n.rerouteAt < 12000) return;
  n.busy = true; n.rerouteAt = Date.now(); say('Rota yeniden hesaplanıyor.');
  // Geçilmiş duraklar yeniden eklenmez.
  const vias = S.vias.filter(v => C.project(n.r.line, n.r.cum, v.at).along > n.along);
  try {
    const { routes, live } = await fetchRoutes([{ at }, ...vias, S.to]);
    if (S.nav !== n) return;
    S.vias = vias; S.from = null; S.routes = routes; S.live = live; S.pick = 0; Object.assign(n, { r: routes[0], along: 0, said: {}, miss: 0 }); drawRoutes(); loadAlong(); say(C.sentence(routes[0].steps.find(s => !s.quiet) || routes[0].steps[0]));
  } catch { $('turnText').textContent = 'Rota yenilenemedi, bağlantı bekleniyor.'; }
  finally { n.busy = false; }
};
$('stop').onclick = stopNav;
$('mute').onclick = () => { S.muted = !S.muted; $('mute').textContent = S.muted ? 'Sesi aç' : 'Sesi kapat'; $('mute').setAttribute('aria-pressed', S.muted); if (S.muted) window.speechSynthesis?.cancel(); };

// ---------- Olaylar ----------
$('chips').append(...Object.entries(KINDS).map(([k, v]) => {
  const b = el('button', { type: 'button' }, el('img', { src: iconUrl(k), alt: '' }), v.label); b.setAttribute('aria-pressed', S.on.has(k));
  b.onclick = () => {
    const on = !S.on.has(k); on ? S.on.add(k) : S.on.delete(k); b.setAttribute('aria-pressed', on); store.set('layers', [...S.on]); drawPlaces();
    if (on) { loadArea(); if (!S.routes.length) showList(k); } else if (S.sheet === 'list') closeSheet();
  };
  return b;
}));
$('close').onclick = () => S.sheet === 'route' || S.sheet === 'wait' ? clearRoute() : S.routes.length ? showRoute() : (pin?.remove(), closeSheet());
$('settings').onclick = () => {
  const input = el('input', { id: 'ttkey', type: 'password', autocomplete: 'off', value: S.key });
  sheet('settings', el('h2', { textContent: 'Canlı trafik' }), el('p', { textContent: 'Trafik yoğunluğu, gecikme süreleri ve şehir içi canlı olaylar için ücretsiz bir TomTom anahtarı gerekir. Anahtar yalnızca bu cihazda saklanır.' }),
    el('p', {}, el('a', { href: 'https://developer.tomtom.com/', target: '_blank', rel: 'noopener', textContent: 'TomTom hesabı aç' })), el('label', {}, 'TomTom anahtarı', input),
    el('div', { className: 'row' }, btn('Kaydet', () => { S.key = input.value.trim(); store.set('tomtom', S.key); ttCache = null; setTraffic(); loadArea(); closeSheet(); notice(S.key ? 'Canlı trafik açıldı.' : 'Canlı trafik kapatıldı.'); }, true)),
    el('h3', { textContent: 'Veri' }), el('p', { className: 'mute', textContent: 'Harita, sokaklar, mağazalar, istasyonlar ve lambalar OpenStreetMap verisidir ve gönüllülerin girdiği kadar eksiksizdir. Otoyol çalışmaları Autobahn GmbH kaynaklıdır. Yoldaki levhalar her zaman önceliklidir.' }));
};
map.on('moveend', () => { if (S.nav) return; const c = map.getCenter(); store.set('center', [c.lng, c.lat]); store.set('zoom', map.getZoom()); loadArea(); });
map.on('dragstart', () => { if (S.nav) S.nav.free = true; });
let pressed = 0;
map.on('click', e => {
  if (S.nav || !ready || Date.now() - pressed < 800) return;
  const m = 8, box = [[e.point.x - m, e.point.y - m], [e.point.x + m, e.point.y + m]];
  const hit = map.queryRenderedFeatures(box, { layers: ['places', 'signals'] })[0];
  if (hit) { const p = S.places.get(hit.properties.id) || Object.values(S.along).flat().find(x => x.id === hit.properties.id); if (p) showPlace(p); return; }
  const alt = map.queryRenderedFeatures(box, { layers: ['route-alt'] })[0];
  if (alt) { S.pick = alt.properties.i; drawRoutes(); showRoute(); loadAlong(); }
});
map.on('contextmenu', e => { if (!S.nav && Date.now() - pressed > 800) { pressed = Date.now(); dropPin(e.lngLat.toArray()); } });
let hold;
map.on('touchstart', e => { clearTimeout(hold); if (e.points.length === 1 && !S.nav) hold = setTimeout(() => { pressed = Date.now(); dropPin(e.lngLat.toArray()); }, 600); });
for (const ev of ['touchend', 'touchmove', 'touchcancel', 'movestart']) map.on(ev, () => clearTimeout(hold));

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.permissions?.query({ name: 'geolocation' }).then(p => { if (p.state === 'granted') locate(); }).catch(() => {});
if (new URLSearchParams(location.search).has('debug')) window.app = { S, map, Core: C };
}
