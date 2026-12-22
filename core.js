// Haritadan bağımsız hesaplar: mesafe, rota üzerindeki konum, Türkçe tarif, veri dönüştürme.
const Core = (() => {
  const R = 6371008.8, rad = Math.PI / 180;
  const dist = (a, b) => {
    const s = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(s));
  };
  const bearing = (a, b) => {
    const y = Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad);
    const x = Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  };
  const cumulate = line => {
    const c = [0];
    for (let i = 1; i < line.length; i++) c.push(c[i - 1] + dist(line[i - 1], line[i]));
    return c;
  };
  // Noktanın rotaya izdüşümü. near verilirse yakın çevre önce denenir (kendini kesen rotalar için).
  const project = (line, cum, p, near) => {
    const scan = (lo, hi) => {
      let best = { off: Infinity, along: 0, point: line[0], seg: 0 };
      const kx = Math.cos(p[1] * rad);
      for (let i = 0; i < line.length - 1; i++) {
        if (cum[i + 1] < lo || cum[i] > hi) continue;
        const [ax, ay] = line[i], bx = line[i + 1][0] - ax, by = line[i + 1][1] - ay;
        const dx = bx * kx, len = dx * dx + by * by;
        const t = len ? Math.max(0, Math.min(1, ((p[0] - ax) * kx * dx + (p[1] - ay) * by) / len)) : 0;
        const q = [ax + bx * t, ay + by * t], off = dist(p, q);
        if (off < best.off) best = { off, along: cum[i] + (cum[i + 1] - cum[i]) * t, point: q, seg: i };
      }
      return best;
    };
    if (near != null) { const b = scan(near - 60, near + 1500); if (b.off < 50) return b; }
    return scan(-1, Infinity);
  };
  const at = (line, cum, d) => {
    let i = 0;
    while (i < line.length - 2 && cum[i + 1] < d) i++;
    const s = cum[i + 1] - cum[i], t = s ? Math.max(0, Math.min(1, (d - cum[i]) / s)) : 0;
    return { point: [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t], bearing: bearing(line[i], line[i + 1]) };
  };
  const thin = (line, max) => {
    if (line.length <= max) return line;
    const cum = cumulate(line), total = cum[cum.length - 1];
    return Array.from({ length: max }, (_, i) => at(line, cum, total * i / (max - 1)).point);
  };
  const km = m => m < 1000 ? Math.max(0, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(m < 1e4 ? 1 : 0).replace('.', ',') + ' km';
  const kmSay = m => m < 1000 ? Math.max(10, Math.round(m / 50) * 50 || Math.round(m / 10) * 10) + ' metre' : (m / 1000).toFixed(1).replace('.0', '').replace('.', ',') + ' kilometre';
  const dur = s => {
    const m = Math.max(1, Math.round(s / 60));
    return m < 60 ? m + ' dk' : Math.floor(m / 60) + ' sa' + (m % 60 ? ' ' + m % 60 + ' dk' : '');
  };

  const TURN = {
    left: ['sola dönün', 'left'], right: ['sağa dönün', 'right'],
    'slight left': ['hafif sola dönün', 'sleft'], 'slight right': ['hafif sağa dönün', 'sright'],
    'sharp left': ['keskin sola dönün', 'left'], 'sharp right': ['keskin sağa dönün', 'right'],
    straight: ['düz devam edin', 'up'], uturn: ['U dönüşü yapın', 'uturn']
  };
  const side = m => /left/.test(m) ? 'soldan' : /right/.test(m) ? 'sağdan' : 'düz';
  const sideIcon = m => /left/.test(m) ? 'sleft' : /right/.test(m) ? 'sright' : 'up';
  // "B 2, , B 5: Charlottenburg, Tegel" → "Charlottenburg, Tegel"
  const places = d => (d || '').replace(/^[^:]*:/, '').split(',').map(x => x.trim()).filter(x => x && !/^[ABEL]\s?\d+$/.test(x)).slice(0, 2).join(', ');
  const osrmStep = (s, last) => {
    const { type, modifier = 'straight', exit } = s.maneuver;
    const road = [s.name, s.ref && s.ref !== s.name ? s.ref.replace(/;\s*/g, ' / ') : ''].filter(Boolean).join(', ');
    let act, icon;
    if (type === 'depart') [act, icon] = ['yola çıkın', 'up'];
    else if (type === 'arrive') [act, icon] = [last ? 'hedefinize varacaksınız' : 'durağınıza varacaksınız', 'flag'];
    else if (type === 'roundabout' || type === 'rotary') [act, icon] = [exit ? `dönel kavşakta ${exit}. çıkıştan çıkın` : 'dönel kavşağa girin', 'round'];
    else if (type === 'exit roundabout' || type === 'exit rotary') [act, icon] = ['dönel kavşaktan çıkın', 'round'];
    else if (type === 'on ramp') [act, icon] = [`${side(modifier)} bağlantı yoluna girin`, sideIcon(modifier)];
    else if (type === 'off ramp') [act, icon] = [`${side(modifier)} çıkışa girin`, sideIcon(modifier)];
    else if (type === 'fork') [act, icon] = [`yol ayrımında ${side(modifier)} devam edin`, sideIcon(modifier)];
    else if (type === 'merge') [act, icon] = [`${side(modifier)} yola katılın`, sideIcon(modifier)];
    else if (type === 'new name' || (type === 'continue' && modifier === 'straight')) [act, icon] = ['düz devam edin', 'up'];
    else [act, icon] = TURN[modifier] || TURN.straight;
    const quiet = type === 'new name' || type === 'exit roundabout' || type === 'exit rotary';
    return { act, icon, road, toward: places(s.destinations), quiet };
  };
  const osrmRoute = r => {
    const steps = []; let along = 0; const refs = new Set();
    r.legs.forEach((leg, li) => leg.steps.forEach(s => {
      steps.push({ ...osrmStep(s, li === r.legs.length - 1), along });
      along += s.distance;
      for (const m of (s.ref || '').matchAll(/\bA\s?(\d{1,3})\b/g)) refs.add('A' + m[1]);
    }));
    return finish({ line: r.geometry.coordinates, meters: r.distance, seconds: r.duration, delay: null, steps, refs: [...refs] }, along);
  };
  // Servis mesafeleri ile çizgi üzerindeki ölçüm biraz farklıdır; adımları çizgiye oranla.
  const finish = (route, scale) => {
    route.cum = cumulate(route.line);
    const total = route.cum[route.cum.length - 1];
    if (scale > 0) route.steps.forEach(s => s.along *= total / scale);
    return route;
  };

  const TT = {
    TURN_LEFT: ['sola dönün', 'left'], TURN_RIGHT: ['sağa dönün', 'right'], SHARP_LEFT: ['keskin sola dönün', 'left'], SHARP_RIGHT: ['keskin sağa dönün', 'right'],
    BEAR_LEFT: ['hafif sola dönün', 'sleft'], BEAR_RIGHT: ['hafif sağa dönün', 'sright'], KEEP_LEFT: ['soldan devam edin', 'sleft'], KEEP_RIGHT: ['sağdan devam edin', 'sright'],
    MAKE_UTURN: ['U dönüşü yapın', 'uturn'], TRY_MAKE_UTURN: ['uygun yerde U dönüşü yapın', 'uturn'], DEPART: ['yola çıkın', 'up'], STRAIGHT: ['düz devam edin', 'up'], FOLLOW: ['düz devam edin', 'up'],
    ENTER_MOTORWAY: ['otoyola girin', 'up'], ENTER_FREEWAY: ['otoyola girin', 'up'], ENTER_HIGHWAY: ['ana yola girin', 'up'], TAKE_EXIT: ['çıkışa girin', 'sright'], MOTORWAY_EXIT_LEFT: ['soldan çıkışa girin', 'sleft'], MOTORWAY_EXIT_RIGHT: ['sağdan çıkışa girin', 'sright'], SWITCH_PARALLEL_ROAD: ['yan yola geçin', 'sright'], SWITCH_MAIN_ROAD: ['ana yola geçin', 'sleft'],
    ROUNDABOUT_CROSS: ['dönel kavşağı düz geçin', 'round'], ROUNDABOUT_LEFT: ['dönel kavşaktan sola çıkın', 'round'], ROUNDABOUT_RIGHT: ['dönel kavşaktan sağa çıkın', 'round'], ROUNDABOUT_BACK: ['dönel kavşaktan geri dönün', 'round'],
    WAYPOINT_LEFT: ['durağınız solda', 'flag'], WAYPOINT_RIGHT: ['durağınız sağda', 'flag'], WAYPOINT_REACHED: ['durağınıza varacaksınız', 'flag'],
    ARRIVE: ['hedefinize varacaksınız', 'flag'], ARRIVE_LEFT: ['hedefiniz solda', 'flag'], ARRIVE_RIGHT: ['hedefiniz sağda', 'flag']
  };
  const tomtomRoute = r => {
    const line = [];
    r.legs.forEach(l => l.points.forEach(p => { const q = [p.longitude, p.latitude], e = line[line.length - 1]; if (!e || e[0] !== q[0] || e[1] !== q[1]) line.push(q); }));
    const refs = new Set();
    const steps = (r.guidance?.instructions || []).map(i => {
      const [act, icon] = TT[i.maneuver] || TT.STRAIGHT;
      (i.roadNumbers || []).forEach(n => { const m = /^A\s?(\d{1,3})$/.exec(n); if (m) refs.add('A' + m[1]); });
      return { act: i.roundaboutExitNumber ? `dönel kavşakta ${i.roundaboutExitNumber}. çıkıştan çıkın` : act, icon, road: [i.street, ...(i.roadNumbers || [])].filter(Boolean).join(', '), toward: i.signpostText || '', along: i.routeOffsetInMeters || 0, quiet: ['FOLLOW', 'STRAIGHT'].includes(i.maneuver) };
    });
    return finish({ line, meters: r.summary.lengthInMeters, seconds: r.summary.travelTimeInSeconds, delay: r.summary.trafficDelayInSeconds || 0, steps, refs: [...refs] }, r.summary.lengthInMeters);
  };

  const sentence = s => {
    const text = s.act + (s.road ? ` (${s.road})` : '') + (s.toward ? `, ${s.toward} yönü` : '');
    return text.charAt(0).toLocaleUpperCase('tr') + text.slice(1);
  };

  const signals = json => (json.elements || []).filter(e => e.lon != null).map(e => ({ id: 's' + e.id, kind: 'signal', at: [e.lon, e.lat], name: '', tags: {} }));
  // Bir kavşakta her yön için ayrı lamba noktası olur; yakın olanları tek kavşak say.
  const junctions = (alongs, gap = 45) => {
    let n = 0, prev = -Infinity;
    [...alongs].sort((a, b) => a - b).forEach(d => { if (d - prev > gap) n++; prev = d; });
    return n;
  };
  const autobahn = (kind, json, road) => (json[kind] || []).filter(x => x.coordinate && !x.future).map(x => {
    const delay = parseFloat(x.delayTimeValue), type = x.display_type || '';
    const what = type === 'CLOSURE_ENTRY_EXIT' ? 'Giriş veya çıkış kapalı' : /LOAD|WEIGHT/.test(type) ? 'Ağır araç kısıtlaması' : kind === 'closure' ? 'Yol kapanması' : kind === 'warning' ? 'Trafik uyarısı' : 'Yol çalışması';
    return { id: 'ab' + x.identifier, kind: 'works', what, at: [+x.coordinate.long, +x.coordinate.lat], line: x.geometry?.type === 'LineString' ? x.geometry.coordinates : null, name: x.title || road, info: (x.subtitle || '').trim(), text: (x.description || []).join('\n').replace(/\n{3,}/g, '\n\n').trim(), closed: x.isBlocked === 'true' || type === 'CLOSURE', delay: delay > 0 ? delay * 60 : 0, src: 'Autobahn GmbH', tags: {} };
  }).filter(x => isFinite(x.at[0]) && isFinite(x.at[1]));
  // Otoyolda karşı yönün çalışması da birkaç metre ötededir; çizgisi rotayla aynı yöne akmıyorsa bizi ilgilendirmez.
  const sameWay = (line, cum, w) => {
    if (!w.line || w.line.length < 2) return true;
    const a = project(line, cum, w.line[0]), b = project(line, cum, w.line[w.line.length - 1]);
    return a.off > 80 || b.off > 80 ? cosBetween(line, w, a.off <= b.off ? a : b) > 0 : b.along >= a.along;
  };
  const cosBetween = (line, w, q) => Math.cos((bearing(line[q.seg], line[q.seg + 1]) - bearing(w.line[0], w.line[w.line.length - 1])) * rad);

  // OpenMapTiles z14 karosundan yerler
  const Z = 14, tileX = lon => Math.floor((lon + 180) / 360 * 2 ** Z), tileY = lat => Math.floor((1 - Math.asinh(Math.tan(lat * rad)) / Math.PI) / 2 * 2 ** Z);
  const SHOP_CLASS = new Set(['shop', 'clothing_store', 'grocery', 'bakery', 'butcher', 'alcohol_shop', 'hairdresser', 'music', 'car', 'bicycle', 'laundry', 'pharmacy']);
  const tileKind = (c, sub) => sub === 'charging_station' ? 'ev' : c === 'fuel' ? 'fuel' : c === 'parking' ? 'parking'
    : ['car_repair', 'tyres', 'car_parts', 'motorcycle_repair', 'bicycle', 'car_wash', 'bicycle_repair_station', 'compressed_air'].includes(sub) ? 'service'
    : ['mall', 'department_store', 'supermarket', 'convenience', 'wholesale', 'marketplace'].includes(sub) ? 'market' : SHOP_CLASS.has(c) ? 'shop' : null;
  const tilePlaces = (vt, x, y) => {
    const out = [], poi = vt.layers.poi, road = vt.layers.transportation;
    for (let i = 0; poi && i < poi.length; i++) {
      const f = poi.feature(i), t = f.properties, kind = tileKind(t.class, t.subclass);
      if (!kind) continue;
      const g = f.toGeoJSON(x, y, Z).geometry; if (g.type !== 'Point') continue;
      out.push({ id: 'o' + f.id, osm: 'NWR'[f.id % 10 - 1] ? 'NWR'[f.id % 10 - 1] + Math.floor(f.id / 10) : null, kind, at: g.coordinates, name: t.name || '', sub: t.subclass, tags: {} });
    }
    const seen = [];
    for (let i = 0; road && i < road.length; i++) {
      const f = road.feature(i), c = f.properties.class || '';
      if (!c.endsWith('_construction') || /^(path|track|raceway)/.test(c)) continue;
      const g = f.toGeoJSON(x, y, Z).geometry;
      for (const l of g.type === 'MultiLineString' ? g.coordinates : g.type === 'LineString' ? [g.coordinates] : []) {
        const at = l[Math.floor(l.length / 2)];
        if (seen.some(o => dist(o, at) < 60)) continue;
        seen.push(at); out.push({ id: `c${x}_${y}_${seen.length}`, kind: 'works', what: 'Yapımdaki veya kapalı yol', at, name: 'Yapımdaki veya kapalı yol', tags: {} });
      }
    }
    return out;
  };
  // Karo kenarında ve hem nokta hem bina olarak çizilen yerler iki kez gelir.
  const unique = items => {
    const seen = new Map();
    return items.filter(p => {
      const key = p.kind + '|' + p.name, near = seen.get(key) || [], gap = p.name && p.kind !== 'parking' ? 60 : 3;
      if (near.some(o => dist(o, p.at) < gap)) return false;
      seen.set(key, [...near, p.at]); return true;
    });
  };
  const boxTiles = ([w, s, e, n]) => { const out = []; for (let x = tileX(w); x <= tileX(e); x++) for (let y = tileY(n); y <= tileY(s); y++) out.push(x + '/' + y); return out; };
  const lineTiles = (line, m) => {
    const cum = cumulate(line), total = cum[cum.length - 1], out = new Set();
    for (let d = 0, i = 0; d <= total; d += 250) {
      while (i < line.length - 2 && cum[i + 1] < d) i++;
      const s = cum[i + 1] - cum[i], t = s ? (d - cum[i]) / s : 0, lon = line[i][0] + (line[i + 1][0] - line[i][0]) * t, lat = line[i][1] + (line[i + 1][1] - line[i][1]) * t;
      const dy = m / 111320, dx = dy / Math.cos(lat * rad);
      for (const [a, b] of [[0, 0], [dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy]]) out.add(tileX(lon + a) + '/' + tileY(lat + b));
    }
    return [...out];
  };
  const ICON_TR = { accident: 'Kaza', fog: 'Sis', dangerousConditions: 'Tehlikeli yol', rain: 'Yağmur', ice: 'Buzlanma', jam: 'Trafik sıkışıklığı', laneClosed: 'Şerit kapalı', roadClosed: 'Yol kapalı', roadWorks: 'Yol çalışması', wind: 'Kuvvetli rüzgâr', flooding: 'Su baskını', brokenDownVehicle: 'Arızalı araç' };
  const tomtomIncidents = json => (json.incidents || []).flatMap(x => {
    const p = x.properties || {}, g = x.geometry; if (!g) return [];
    const c = g.type === 'Point' ? g.coordinates : g.coordinates[0];
    return [{ id: 'tt' + p.id, kind: 'works', what: ICON_TR[p.iconCategory] || 'Trafik olayı', at: c, line: g.type === 'LineString' ? g.coordinates : null, name: ICON_TR[p.iconCategory] || 'Trafik olayı', info: [p.from, p.to].filter(Boolean).join(' → '), text: '', closed: p.iconCategory === 'roadClosed', delay: p.delayInSeconds || 0, until: p.endTime, src: 'TomTom', tags: {} }];
  });
  return { dist, bearing, cumulate, project, at, thin, km, kmSay, dur, osrmRoute, tomtomRoute, sentence, signals, junctions, sameWay, tilePlaces, unique, boxTiles, lineTiles, autobahn, tomtomIncidents };
})();
if (typeof module !== 'undefined') module.exports = Core;
