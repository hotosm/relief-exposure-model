/* OSM buildings via Overpass: tiling around survey points + Overpass JSON -> GeoJSON. */
var RELIF_OSM = (function () {
  var TILE = 0.02; // degrees (~2.2 km)

  /* Tiles that contain at least one survey point, each padded by padM metres. */
  function tilesForPoints(pts, padM) {
    var seen = new Map();
    pts.forEach(function (p) {
      var i = Math.floor(p.lon / TILE), j = Math.floor(p.lat / TILE), k = i + ',' + j;
      if (!seen.has(k)) seen.set(k, [i, j, p.lat]);
    });
    return Array.from(seen.values()).map(function (t) {
      var dLat = padM / 110574, dLon = padM / (111320 * Math.cos(t[2] * Math.PI / 180));
      return { key: t[0] + ',' + t[1], s: t[1] * TILE - dLat, w: t[0] * TILE - dLon, n: (t[1] + 1) * TILE + dLat, e: (t[0] + 1) * TILE + dLon };
    });
  }
  function query(t) {
    var bb = [t.s, t.w, t.n, t.e].map(function (v) { return v.toFixed(6); }).join(',');
    return '[out:json][timeout:120];(way["building"](' + bb + ');relation["building"]["type"="multipolygon"](' + bb + '););out geom;';
  }

  function ll(g) { return g.map(function (c) { return [c.lon, c.lat]; }); }
  function closed(r) { return r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]; }
  /* Join open way segments into closed rings. */
  function stitch(lines) {
    var rings = [], open = [];
    lines.forEach(function (l) { if (l.length < 2) return; if (closed(l)) rings.push(l); else open.push(l.slice()); });
    var eq = function (a, b) { return a[0] === b[0] && a[1] === b[1]; };
    while (open.length) {
      var cur = open.shift(), grew = true;
      while (!eq(cur[0], cur[cur.length - 1]) && grew) {
        grew = false;
        for (var i = 0; i < open.length; i++) {
          var s = open[i], end = cur[cur.length - 1];
          if (eq(end, s[0])) cur = cur.concat(s.slice(1));
          else if (eq(end, s[s.length - 1])) cur = cur.concat(s.slice(0, -1).reverse());
          else if (eq(cur[0], s[s.length - 1])) cur = s.slice(0, -1).concat(cur);
          else if (eq(cur[0], s[0])) cur = s.slice(1).reverse().concat(cur);
          else continue;
          open.splice(i, 1); grew = true; break;
        }
      }
      if (closed(cur)) rings.push(cur);
    }
    return rings;
  }
  function inRing(x, y, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function props(el) {
    var p = { osm_id: el.type + '/' + el.id };
    var t = el.tags || {};
    ['building', 'name', 'building:levels', 'building:material', 'roof:material', 'amenity', 'addr:housenumber', 'addr:street'].forEach(function (k) { if (t[k] !== undefined) p[k] = t[k]; });
    return p;
  }
  /* Overpass JSON (out geom) -> features, deduped through `seen` */
  function toFeatures(json, seen) {
    var out = [];
    (json.elements || []).forEach(function (el) {
      var id = el.type + '/' + el.id;
      if (seen && seen.has(id)) return;
      var geom = null;
      if (el.type === 'way' && el.geometry) {
        var r = ll(el.geometry);
        if (!closed(r)) return;
        geom = { type: 'Polygon', coordinates: [r] };
      } else if (el.type === 'relation' && el.members) {
        var outer = stitch(el.members.filter(function (m) { return m.type === 'way' && m.geometry && m.role !== 'inner'; }).map(function (m) { return ll(m.geometry); }));
        var inner = stitch(el.members.filter(function (m) { return m.type === 'way' && m.geometry && m.role === 'inner'; }).map(function (m) { return ll(m.geometry); }));
        if (!outer.length) return;
        var polys = outer.map(function (o) { return [o]; });
        inner.forEach(function (h) {
          for (var i = 0; i < polys.length; i++) if (inRing(h[0][0], h[0][1], polys[i][0])) { polys[i].push(h); break; }
        });
        geom = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
      }
      if (!geom) return;
      if (seen) seen.add(id);
      out.push({ type: 'Feature', properties: props(el), geometry: geom });
    });
    return out;
  }

  var ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function fetchTile(t, endpoints, signal) {
    var body = 'data=' + encodeURIComponent(query(t));
    var attempt = function (k) {
      var url = endpoints[k % endpoints.length];
      return fetch(url, { method: 'POST', body: body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: signal })
        .then(function (res) {
          if (res.ok) return res.json();
          var e = new Error('OSM server answered ' + res.status + (res.status === 429 ? ' (too many requests)' : res.status === 504 ? ' (busy)' : ''));
          e.retry = res.status === 429 || res.status >= 500; throw e;
        })
        .catch(function (e) {
          if (e.name === 'AbortError') throw e;
          if (k >= 3) throw e;
          return sleep(k === 0 ? 2000 : 6000).then(function () { return attempt(k + 1); });
        });
    };
    return attempt(0);
  }
  /* Fetch buildings for all tiles, sequentially, reporting progress. */
  function fetchBuildings(pts, padM, opts) {
    opts = opts || {};
    var tiles = tilesForPoints(pts, padM), seen = new Set(), feats = [], stamp = null, i = 0;
    var endpoints = opts.endpoint ? [opts.endpoint].concat(ENDPOINTS.filter(function (e) { return e !== opts.endpoint; })) : ENDPOINTS;
    function next() {
      if (i >= tiles.length) return Promise.resolve({ type: 'FeatureCollection', features: feats, osm_base: stamp, tiles: tiles.length });
      var t = tiles[i];
      if (opts.onProgress) opts.onProgress(i, tiles.length, feats.length);
      return fetchTile(t, endpoints, opts.signal).then(function (json) {
        if (json.osm3s && json.osm3s.timestamp_osm_base) stamp = json.osm3s.timestamp_osm_base;
        if (json.remark && /runtime error|timed out/i.test(json.remark)) throw new Error('OSM server stopped the query: ' + json.remark);
        feats = feats.concat(toFeatures(json, seen));
        i++;
        return (i < tiles.length ? sleep(400) : Promise.resolve()).then(next);
      });
    }
    return next();
  }
  return { tilesForPoints: tilesForPoints, query: query, toFeatures: toFeatures, stitch: stitch, fetchBuildings: fetchBuildings, ENDPOINTS: ENDPOINTS };
})();
if (typeof module !== 'undefined') module.exports = RELIF_OSM;
