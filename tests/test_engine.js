const R = require('../src/engine.js'), E = require('../src/example.js');
const ex = E.make();
const lines = ex.csv.split('\n'), head = lines[0].split(',');
const rows = lines.slice(1).map(l => { const v = l.split(','); const o = {}; head.forEach((h, i) => o[h] = v[i]); return o; });
console.log('buildings', ex.buildings.features.length, 'rows', rows.length);
for (const [jm, mm] of [['inside', 'each'], ['nearest', 'each'], ['nearest', 'max'], ['nearest', 'mean']]) {
  const t = Date.now();
  const r = R.run({ rows, latField: '_location_latitude', lonField: '_location_longitude', riskField: 'risk_normalized', buildings: ex.buildings.features, hazard: ex.hazard.features, joinMode: jm, maxDist: 25, multiMode: mm });
  console.log(jm, mm, { invalid: r.invalid, points: r.points.length, matched: r.matched, bldgs: r.recs.length, withRisk: r.withRisk.features.length, affB: r.affRecs.length, affF: r.affected.features.length, affHH: r.affHH, bands: r.bands, ms: Date.now() - t });
}
// geometry unit checks
const sq = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];
const H = R.buildHazard([{ geometry: { type: 'Polygon', coordinates: [[[0.5, 0.5], [3, 0.5], [3, 3], [0.5, 3], [0.5, 0.5]]] } }]);
const t = (p) => R.intersectsHazard(p, R.bboxOf(p), H);
console.log('overlap', t([sq]), 'outside', t([[[[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]]]), 'inside', t([[[[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]]]]), 'touch', t([[[[3, 1], [4, 1], [4, 2], [3, 2], [3, 1]]]]));
const Hsmall = R.buildHazard([{ geometry: { type: 'Polygon', coordinates: [[[0.4, 0.4], [0.6, 0.4], [0.6, 0.6], [0.4, 0.4]]] } }]);
console.log('hazard inside building', R.intersectsHazard([sq], R.bboxOf([sq]), Hsmall));
// stress: 30k buildings, 3k points, complex hazard
const B = []; for (let i = 0; i < 30000; i++) { const x = 100 + (i % 200) * 0.0003, y = 13 + Math.floor(i / 200) * 0.0003; B.push({ properties: {}, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + 0.0001, y], [x + 0.0001, y + 0.0001], [x, y + 0.0001], [x, y]]] } }); }
const ring = []; for (let k = 0; k < 20000; k++) { const a = k / 20000 * 2 * Math.PI, rr = 0.02 + 0.003 * Math.sin(a * 40); ring.push([100.03 + rr * Math.cos(a), 13.022 + rr * Math.sin(a)]); } ring.push(ring[0]);
const P = []; for (let i = 0; i < 3000; i++) P.push({ lat: 13 + Math.random() * 0.045, lon: 100 + Math.random() * 0.06, r: Math.random() });
let t0 = Date.now();
const s = R.run({ rows: P, latField: 'lat', lonField: 'lon', riskField: 'r', buildings: B, hazard: [{ geometry: { type: 'Polygon', coordinates: [ring] } }], joinMode: 'nearest', maxDist: 25, multiMode: 'max' });
console.log('stress', s.matched, s.recs.length, s.affRecs.length, Date.now() - t0, 'ms');
