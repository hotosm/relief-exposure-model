const O = require('../src/osm.js'), R = require('../src/engine.js');
const sample = { osm3s: { timestamp_osm_base: '2026-11-19T04:00:00Z' }, elements: [
  { type: 'way', id: 1, tags: { building: 'house' }, geometry: [{ lat: 20.0, lon: 100.0 }, { lat: 20.0, lon: 100.0001 }, { lat: 20.0001, lon: 100.0001 }, { lat: 20.0001, lon: 100.0 }, { lat: 20.0, lon: 100.0 }] },
  { type: 'way', id: 2, tags: { building: 'yes' }, geometry: [{ lat: 20.0, lon: 100.0 }, { lat: 20.0, lon: 100.0001 }] }, // open way, skipped
  { type: 'relation', id: 9, tags: { building: 'school', type: 'multipolygon', name: 'School' }, members: [
    { type: 'way', ref: 11, role: 'outer', geometry: [{ lat: 20.001, lon: 100.001 }, { lat: 20.001, lon: 100.002 }, { lat: 20.002, lon: 100.002 }] },
    { type: 'way', ref: 12, role: 'outer', geometry: [{ lat: 20.001, lon: 100.001 }, { lat: 20.002, lon: 100.001 }, { lat: 20.002, lon: 100.002 }] },
    { type: 'way', ref: 13, role: 'inner', geometry: [{ lat: 20.0013, lon: 100.0013 }, { lat: 20.0013, lon: 100.0017 }, { lat: 20.0017, lon: 100.0017 }, { lat: 20.0017, lon: 100.0013 }, { lat: 20.0013, lon: 100.0013 }] }
  ] }
] };
const seen = new Set();
const f = O.toFeatures(sample, seen);
console.log(f.length, f.map(x => x.properties.osm_id + ' ' + x.geometry.type + ' rings=' + x.geometry.coordinates.length));
console.log('dedupe second pass', O.toFeatures(sample, seen).length);
const school = f[1].geometry.coordinates;
console.log('outer closed', JSON.stringify(school[0][0]) === JSON.stringify(school[0][school[0].length - 1]), 'len', school[0].length);
console.log('in hole?', R.inPolys(100.0015, 20.0015, [school]), 'in school?', R.inPolys(100.0019, 20.0019, [school]));
const pts = [{ lat: 20.4255, lon: 99.8838 }, { lat: 20.4260, lon: 99.8840 }, { lat: 13.75, lon: 100.5 }, { lat: 47.92, lon: 106.92 }];
const tiles = O.tilesForPoints(pts, 75);
console.log(tiles.length, tiles.map(t => [t.s, t.w, t.n, t.e].map(v => v.toFixed(4)).join(',')));
console.log(O.query(tiles[0]));
