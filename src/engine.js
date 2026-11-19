/* RELIF engine: pure geometry + the four model steps. No DOM. */
var RELIF = (function () {
  var M_LAT = 110574, M_LON = 111320;

  function polygonsOf(g) {
    if (!g) return [];
    if (g.type === 'Polygon') return [g.coordinates];
    if (g.type === 'MultiPolygon') return g.coordinates;
    if (g.type === 'GeometryCollection') return g.geometries.reduce(function (a, x) { return a.concat(polygonsOf(x)); }, []);
    return [];
  }
  function bboxOf(polys) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    for (var p = 0; p < polys.length; p++) {
      var r = polys[p][0] || [];
      for (var i = 0; i < r.length; i++) {
        var x = r[i][0], y = r[i][1];
        if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y;
        if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
      }
    }
    return b;
  }
  function bboxOverlap(a, b) { return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]; }

  function inRing(x, y, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function inPolys(x, y, polys) {
    for (var p = 0; p < polys.length; p++) {
      var poly = polys[p];
      if (!poly.length || !inRing(x, y, poly[0])) continue;
      var hole = false;
      for (var h = 1; h < poly.length; h++) if (inRing(x, y, poly[h])) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }
  /* distance in metres from lon/lat point to polygon boundary (0 if inside) */
  function distToPolys(lon, lat, polys) {
    if (inPolys(lon, lat, polys)) return 0;
    var kx = Math.cos(lat * Math.PI / 180) * M_LON, ky = M_LAT, best = Infinity;
    for (var p = 0; p < polys.length; p++) for (var r = 0; r < polys[p].length; r++) {
      var ring = polys[p][r];
      for (var i = 0; i < ring.length - 1; i++) {
        var ax = (ring[i][0] - lon) * kx, ay = (ring[i][1] - lat) * ky;
        var bx = (ring[i + 1][0] - lon) * kx, by = (ring[i + 1][1] - lat) * ky;
        var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        var t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
        var cx = ax + t * dx, cy = ay + t * dy, d = cx * cx + cy * cy;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  }

  function Grid(cell) { this.cell = cell; this.cells = new Map(); this.stamp = null; this.tick = 0; }
  Grid.prototype.insert = function (b, id) {
    var c = this.cell;
    for (var i = Math.floor(b[0] / c); i <= Math.floor(b[2] / c); i++)
      for (var j = Math.floor(b[1] / c); j <= Math.floor(b[3] / c); j++) {
        var k = i + ',' + j, a = this.cells.get(k);
        if (!a) this.cells.set(k, a = []);
        a.push(id);
      }
  };
  Grid.prototype.query = function (b, n) {
    if (!this.stamp || this.stamp.length < n) this.stamp = new Int32Array(n);
    this.tick++;
    var out = [], c = this.cell;
    for (var i = Math.floor(b[0] / c); i <= Math.floor(b[2] / c); i++)
      for (var j = Math.floor(b[1] / c); j <= Math.floor(b[3] / c); j++) {
        var a = this.cells.get(i + ',' + j);
        if (!a) continue;
        for (var k = 0; k < a.length; k++) if (this.stamp[a[k]] !== this.tick) { this.stamp[a[k]] = this.tick; out.push(a[k]); }
      }
    return out;
  };

  function orient(ax, ay, bx, by, cx, cy) { var v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); return v > 0 ? 1 : v < 0 ? -1 : 0; }
  function onSeg(ax, ay, bx, by, cx, cy) { return Math.min(ax, bx) <= cx && cx <= Math.max(ax, bx) && Math.min(ay, by) <= cy && cy <= Math.max(ay, by); }
  function segsTouch(a, b, c, d) {
    var o1 = orient(a[0], a[1], b[0], b[1], c[0], c[1]), o2 = orient(a[0], a[1], b[0], b[1], d[0], d[1]);
    var o3 = orient(c[0], c[1], d[0], d[1], a[0], a[1]), o4 = orient(c[0], c[1], d[0], d[1], b[0], b[1]);
    if (o1 !== o2 && o3 !== o4) return true;
    if (!o1 && onSeg(a[0], a[1], b[0], b[1], c[0], c[1])) return true;
    if (!o2 && onSeg(a[0], a[1], b[0], b[1], d[0], d[1])) return true;
    if (!o3 && onSeg(c[0], c[1], d[0], d[1], a[0], a[1])) return true;
    if (!o4 && onSeg(c[0], c[1], d[0], d[1], b[0], b[1])) return true;
    return false;
  }

  /* Hazard index: polygons (each part separately) + segment grid */
  function buildHazard(features) {
    var parts = [];
    features.forEach(function (f) {
      polygonsOf(f.geometry).forEach(function (poly) { if (poly.length && poly[0].length > 2) parts.push({ poly: poly, bbox: bboxOf([poly]) }); });
    });
    var all = [Infinity, Infinity, -Infinity, -Infinity], segs = [];
    parts.forEach(function (p) {
      all = [Math.min(all[0], p.bbox[0]), Math.min(all[1], p.bbox[1]), Math.max(all[2], p.bbox[2]), Math.max(all[3], p.bbox[3])];
      p.poly.forEach(function (ring) { for (var i = 0; i < ring.length - 1; i++) segs.push([ring[i], ring[i + 1]]); });
    });
    var cell = Math.max(0.0005, Math.min(0.05, Math.sqrt(((all[2] - all[0]) * (all[3] - all[1]) || 1e-6) / Math.max(1, segs.length / 4))));
    var g = new Grid(cell);
    segs.forEach(function (s, i) { g.insert([Math.min(s[0][0], s[1][0]), Math.min(s[0][1], s[1][1]), Math.max(s[0][0], s[1][0]), Math.max(s[0][1], s[1][1])], i); });
    var gp = new Grid(cell * 4);
    parts.forEach(function (p, i) { gp.insert(p.bbox, i); });
    return { parts: parts, segs: segs, grid: g, partGrid: gp, bbox: all };
  }
  /* QGIS "intersects": shares any point (touching counts) */
  function intersectsHazard(polys, bbox, H) {
    if (!H.parts.length || !bboxOverlap(bbox, H.bbox)) return false;
    var cand = H.partGrid.query(bbox, H.parts.length).filter(function (i) { return bboxOverlap(bbox, H.parts[i].bbox); });
    if (!cand.length) return false;
    // 1. any edge touches a hazard edge
    for (var p = 0; p < polys.length; p++) for (var r = 0; r < polys[p].length; r++) {
      var ring = polys[p][r];
      for (var i = 0; i < ring.length - 1; i++) {
        var a = ring[i], b = ring[i + 1];
        var sb = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
        var ss = H.grid.query(sb, H.segs.length);
        for (var k = 0; k < ss.length; k++) if (segsTouch(a, b, H.segs[ss[k]][0], H.segs[ss[k]][1])) return true;
      }
    }
    // 2. no crossings: building fully inside a hazard part, or a part fully inside the building
    for (var c = 0; c < cand.length; c++) {
      var part = H.parts[cand[c]];
      for (var q = 0; q < polys.length; q++) {
        var v = polys[q][0][0];
        if (inPolys(v[0], v[1], [part.poly])) return true;
      }
      var hv = part.poly[0][0];
      if (part.bbox[0] >= bbox[0] && part.bbox[2] <= bbox[2] && part.bbox[1] >= bbox[1] && part.bbox[3] <= bbox[3] && inPolys(hv[0], hv[1], polys)) return true;
    }
    return false;
  }

  function parseNum(v) {
    if (v === null || v === undefined) return NaN;
    if (typeof v === 'number') return v;
    var s = String(v).trim();
    if (!s) return NaN;
    if (s.indexOf(',') >= 0 && s.indexOf('.') < 0) s = s.replace(',', '.');
    return Number(s);
  }
  function riskValue(v) { var n = parseNum(v); return isFinite(n) ? n : (v === undefined || v === '' ? null : v); }

  function centroid(polys) {
    var b = bboxOf(polys); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  }

  /*
   opts: rows, latField, lonField, riskField, buildings (features), hazard (features),
         joinMode 'inside'|'nearest', maxDist (m), multiMode 'each'|'max'|'mean'
  */
  function run(o) {
    // Step 1: create points layer from table
    var points = [], invalid = 0;
    o.rows.forEach(function (row, i) {
      var lat = parseNum(row[o.latField]), lon = parseNum(row[o.lonField]);
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) { invalid++; return; }
      points.push({ i: i, lon: lon, lat: lat, risk: riskValue(row[o.riskField]), b: -1, dist: null });
    });

    // Step 2: join attributes by location
    var B = o.buildings.map(function (f) { var polys = polygonsOf(f.geometry); return { f: f, polys: polys, bbox: polys.length ? bboxOf(polys) : null }; });
    var nonPoly = B.filter(function (b) { return !b.polys.length; }).length;
    var cell = 0.001, grid = new Grid(cell);
    B.forEach(function (b, i) { if (b.bbox) grid.insert(b.bbox, i); });
    var near = o.joinMode === 'nearest', maxD = Math.max(0, +o.maxDist || 0);
    points.forEach(function (pt) {
      var dLat = near ? maxD / M_LAT : 0, dLon = near ? maxD / (M_LON * Math.cos(pt.lat * Math.PI / 180)) : 0;
      var cand = grid.query([pt.lon - dLon, pt.lat - dLat, pt.lon + dLon, pt.lat + dLat], B.length);
      if (!near) {
        for (var k = 0; k < cand.length; k++) {
          var b = B[cand[k]];
          if (pt.lon >= b.bbox[0] && pt.lon <= b.bbox[2] && pt.lat >= b.bbox[1] && pt.lat <= b.bbox[3] && inPolys(pt.lon, pt.lat, b.polys)) { pt.b = cand[k]; pt.dist = 0; break; }
        }
      } else {
        var best = Infinity, bi = -1;
        for (var m = 0; m < cand.length; m++) {
          var d = distToPolys(pt.lon, pt.lat, B[cand[m]].polys);
          if (d < best) { best = d; bi = cand[m]; }
        }
        if (bi >= 0 && best <= maxD) { pt.b = bi; pt.dist = best; }
      }
    });
    var groups = new Map();
    points.forEach(function (pt, k) { if (pt.b >= 0) { if (!groups.has(pt.b)) groups.set(pt.b, []); groups.get(pt.b).push(k); } });

    var rf = o.riskField || 'risk';
    var withRisk = [], recs = [];
    Array.from(groups.keys()).sort(function (a, b) { return a - b; }).forEach(function (bi) {
      var pts = groups.get(bi).map(function (k) { return points[k]; });
      var nums = pts.map(function (p) { return p.risk; }).filter(function (v) { return typeof v === 'number'; });
      var agg = null;
      if (o.multiMode === 'max') agg = nums.length ? Math.max.apply(null, nums) : pts[0].risk;
      if (o.multiMode === 'mean') agg = nums.length ? Math.round(nums.reduce(function (a, b) { return a + b; }, 0) / nums.length * 1e6) / 1e6 : pts[0].risk;
      var rec = { b: bi, hh: pts.length, risk: o.multiMode === 'each' ? (nums.length ? Math.max.apply(null, nums) : pts[0].risk) : agg, featIdx: [] };
      if (o.multiMode === 'each') {
        pts.forEach(function (p) {
          var props = Object.assign({}, B[bi].f.properties || {}); props[rf] = p.risk;
          rec.featIdx.push(withRisk.length);
          withRisk.push({ type: 'Feature', properties: props, geometry: B[bi].f.geometry });
        });
      } else {
        var props = Object.assign({}, B[bi].f.properties || {}); props[rf] = agg; props.hh_count = pts.length;
        rec.featIdx.push(withRisk.length);
        withRisk.push({ type: 'Feature', properties: props, geometry: B[bi].f.geometry });
      }
      recs.push(rec);
    });

    // Steps 3+4: select by location (intersects / within) and extract
    var H = buildHazard(o.hazard);
    var affected = [], affRecs = [];
    recs.forEach(function (rec) {
      var b = B[rec.b];
      rec.hit = intersectsHazard(b.polys, b.bbox, H);
      if (rec.hit) { affRecs.push(rec); rec.featIdx.forEach(function (fi) { affected.push(withRisk[fi]); }); }
    });

    var matched = points.filter(function (p) { return p.b >= 0; }).length;
    var affHH = affRecs.reduce(function (a, r) { return a + r.hh; }, 0);
    // risk bands over affected households
    var hhRisks = [];
    affRecs.forEach(function (r) { groups.get(r.b).forEach(function (k) { if (typeof points[k].risk === 'number') hhRisks.push(points[k].risk); }); });
    var allRisks = points.map(function (p) { return p.risk; }).filter(function (v) { return typeof v === 'number'; });
    var lo = allRisks.length ? Math.min.apply(null, allRisks) : 0, hi = allRisks.length ? Math.max.apply(null, allRisks) : 1;
    var unit = lo >= 0 && hi <= 1;
    if (unit) { lo = 0; hi = 1; }
    var t1 = lo + (hi - lo) / 3, t2 = lo + 2 * (hi - lo) / 3;
    var bands = [0, 0, 0];
    hhRisks.forEach(function (v) { bands[v < t1 ? 0 : v < t2 ? 1 : 2]++; });

    return {
      points: points, invalid: invalid, matched: matched, nonPoly: nonPoly,
      B: B, recs: recs, affRecs: affRecs, groups: groups,
      withRisk: { type: 'FeatureCollection', features: withRisk },
      affected: { type: 'FeatureCollection', features: affected },
      affHH: affHH, bands: bands, thresholds: [t1, t2], range: [lo, hi], unitRange: unit,
      hazardParts: H.parts.length, centroid: centroid
    };
  }

  function band(v, th) { return typeof v !== 'number' ? -1 : v < th[0] ? 0 : v < th[1] ? 1 : 2; }

  return { run: run, polygonsOf: polygonsOf, bboxOf: bboxOf, inPolys: inPolys, distToPolys: distToPolys, intersectsHazard: intersectsHazard, buildHazard: buildHazard, parseNum: parseNum, band: band, centroid: centroid };
})();
if (typeof module !== 'undefined') module.exports = RELIF;
