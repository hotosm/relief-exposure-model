/* Synthetic example: a riverside village. Not real survey data. */
var RELIF_EXAMPLE = (function () {
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function make() {
    var R = rng(20261119), lat0 = 20.4255, lon0 = 99.8838;
    var ky = 110574, kx = 111320 * Math.cos(lat0 * Math.PI / 180);
    function ll(x, y) { return [+(lon0 + x / kx).toFixed(7), +(lat0 + y / ky).toFixed(7)]; }
    function river(y) { return -150 + 55 * Math.sin(y / 170); }
    function gauss() { return Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(2 * Math.PI * R()); }

    var buildings = [], centers = [];
    for (var r = 0; r < 15; r++) for (var c = 0; c < 12; c++) {
      var y = -280 + r * 40 + (R() - 0.5) * 8;
      var x = river(y) + 45 + c * 30 + (R() - 0.5) * 6;
      if (R() < 0.18) continue;
      var w = 8 + R() * 7, h = 7 + R() * 6, a = (R() - 0.5) * 0.35;
      var pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(function (p) {
        return ll(x + p[0] * Math.cos(a) - p[1] * Math.sin(a), y + p[0] * Math.sin(a) + p[1] * Math.cos(a));
      });
      pts.push(pts[0]);
      buildings.push({ type: 'Feature', properties: { osm_id: 'example-' + (1001 + buildings.length), building: R() < 0.85 ? 'house' : 'yes' }, geometry: { type: 'Polygon', coordinates: [pts] } });
      centers.push([x, y, w, h]);
    }

    var left = [], right = [];
    for (var yy = -340; yy <= 340; yy += 20) {
      var rx = river(yy);
      left.push(ll(rx - 35 - R() * 10, yy));
      right.push(ll(rx + 175 + 70 * Math.sin(yy / 115) + (R() - 0.5) * 18, yy));
    }
    var ring = left.concat(right.reverse()); ring.push(ring[0]);
    var hazard = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { event: 'Example flood extent', source: 'synthetic' }, geometry: { type: 'Polygon', coordinates: [ring] } }] };

    var idx = centers.map(function (_, i) { return i; });
    for (var i = idx.length - 1; i > 0; i--) { var j = Math.floor(R() * (i + 1)); var t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    var rows = [], raws = [];
    idx.slice(0, 78).forEach(function (bi, n) {
      var cc = centers[bi];
      var gx = cc[0] + gauss() * 5.5, gy = cc[1] + gauss() * 5.5;
      var dist = cc[0] - river(cc[1]);
      var exposure = Math.max(0, Math.min(1, 1 - (dist - 40) / 360));
      var vuln = 0.2 + R() * 0.7, coping = 0.2 + R() * 0.7;
      var raw = exposure * 0.5 + vuln * 0.3 + (1 - coping) * 0.2;
      raws.push(raw);
      var p = ll(gx, gy);
      rows.push({ _id: 4100 + n, household_code: 'HH-' + String(n + 1).padStart(3, '0'), _location_latitude: p[1], _location_longitude: p[0], hh_size: 1 + Math.floor(R() * 7), exposure_score: +exposure.toFixed(3), vulnerability_score: +vuln.toFixed(3), coping_capacity_score: +coping.toFixed(3), raw: raw });
    });
    var mn = Math.min.apply(null, raws), mx = Math.max.apply(null, raws);
    rows.forEach(function (r) { r.risk_normalized = +((r.raw - mn) / (mx - mn)).toFixed(3); delete r.raw; });
    // a second household sharing a building, and two rows with no GPS fix
    var dup = Object.assign({}, rows[3]); dup._id = 4190; dup.household_code = 'HH-079'; dup.risk_normalized = 0.412; rows.push(dup);
    rows.push({ _id: 4191, household_code: 'HH-080', _location_latitude: '', _location_longitude: '', hh_size: 3, exposure_score: '', vulnerability_score: 0.5, coping_capacity_score: 0.4, risk_normalized: 0.38 });
    rows.push({ _id: 4192, household_code: 'HH-081', _location_latitude: '', _location_longitude: '', hh_size: 5, exposure_score: '', vulnerability_score: 0.7, coping_capacity_score: 0.3, risk_normalized: 0.61 });

    var fields = Object.keys(rows[0]);
    var csv = fields.join(',') + '\n' + rows.map(function (r) { return fields.map(function (f) { return r[f]; }).join(','); }).join('\n');
    return { csv: csv, buildings: { type: 'FeatureCollection', features: buildings }, hazard: hazard };
  }
  return { make: make };
})();
if (typeof module !== 'undefined') module.exports = RELIF_EXAMPLE;
