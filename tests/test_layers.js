const Y = require('../src/layers.js');
const assert = require('assert');

// Water level bands (% of bank-full)
assert.strictEqual(Y.wlClass({ pct_bank_full: 113.5 }).k, 'over');
assert.strictEqual(Y.wlClass({ pct_bank_full: 100 }).k, 'high');
assert.strictEqual(Y.wlClass({ pct_bank_full: 50 }).k, 'normal');
assert.strictEqual(Y.wlClass({ pct_bank_full: 10 }).k, 'vlow');
assert.strictEqual(Y.wlClass({}).k, 'none');

// TMD rain intensity
assert.strictEqual(Y.rainClass({ rain_24h_mm: 75.2 }).k, 'heavy');
assert.strictEqual(Y.rainClass({ rain_24h_mm: 90.1 }).k, 'vheavy');
assert.strictEqual(Y.rainClass({ rain_24h_mm: 10 }).k, 'light');
assert.strictEqual(Y.rainClass({ rain_24h_mm: 0 }).k, 'none');

// Villages and warnings
assert.strictEqual(Y.villageClass({ risk_class: 'very_high' }).label, 'Very high');
assert.strictEqual(Y.warnClass({ severity: 'Severe' }).k, 'severe');
assert.strictEqual(Y.warnClass({}).k, 'unknown');

// Legend lists only classes present, worst first
const fc = { type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'Point', coordinates: [100, 14] }, properties: { pct_bank_full: 50 } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: [100, 14] }, properties: { pct_bank_full: 120 } },
  { type: 'Feature', geometry: null, properties: { pct_bank_full: 80 } },
] };
assert.deepStrictEqual(Y.legend('waterlevel', fc).items.map(i => i.k), ['over', 'high', 'normal']);

// Draw order puts the worst class last (on top) and skips features without geometry
assert.deepStrictEqual(Y.sorted('waterlevel', fc).map(f => f.properties.pct_bank_full), [50, 120]);

// Popups drop empty rows
const rows = Y.popupRows('rain', { station_code: 'STH025', rain_24h_mm: 75.2, province: 'Narathiwat' });
assert.deepStrictEqual(rows.map(r => r[0]), ['Gauge', 'Province', 'Rain, 24 h']);

assert.strictEqual(Y.asOf({ source_time: '2026-12-17 10:20' }), '2026-12-17 10:20 Thai time');

// Catalogue sanity: every layer has a kind the page knows, and a file under data/
const cat = require('../data/layers.json');
cat.countries.forEach(c => c.layers.forEach(l => {
  assert.ok(Y.KINDS[l.kind], 'unknown kind ' + l.kind);
  assert.ok(l.file.startsWith('data/'), l.id);
}));
assert.deepStrictEqual(cat.countries.map(c => c.id), ['th', 'mn']);

console.log('layers: all tests passed');
