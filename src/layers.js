/* Reference layers per country: styles, legends, popups and Leaflet drawing.
   They show on the map on their own, without running the model. */
var RELIF_LAYERS = (function () {
  /* Colours stay fixed across light/dark themes so a class always looks the same. */
  var C = { over: '#b02a22', high: '#e07438', normal: '#3a9d5d', low: '#c9a96e', vlow: '#8a5a2b', none: '#9aa3ab',
            r1: '#9ecae1', r2: '#4292c6', r3: '#2156a5', r4: '#6a1b9a',
            vh: '#b02a22', h: '#e07438', m: '#e8b84a', l: '#c9d36a',
            extreme: '#6a1b9a', severe: '#b02a22', moderate: '#e07438', minor: '#e8b84a' };

  /* Water level as % of bank-full (ThaiWater storage_percent). These bands are RELIF's
     display choice; agree trigger thresholds with HII and World Vision HEA before using them. */
  function wlClass(p) {
    var v = p.pct_bank_full;
    if (typeof v !== 'number') return { k: 'none', label: 'No reading', c: C.none };
    if (v > 100) return { k: 'over', label: 'Over bank (>100%)', c: C.over };
    if (v > 70) return { k: 'high', label: 'High (70–100%)', c: C.high };
    if (v > 30) return { k: 'normal', label: 'Normal (30–70%)', c: C.normal };
    if (v > 10) return { k: 'low', label: 'Low (10–30%)', c: C.low };
    return { k: 'vlow', label: 'Very low (≤10%)', c: C.vlow };
  }
  /* TMD rainfall intensity over 24 h. */
  function rainClass(p) {
    var v = p.rain_24h_mm;
    if (!(v > 0)) return { k: 'none', label: 'No rain', c: C.none };
    if (v <= 10) return { k: 'light', label: 'Light (0.1–10 mm)', c: C.r1 };
    if (v <= 35) return { k: 'moderate', label: 'Moderate (10.1–35 mm)', c: C.r2 };
    if (v <= 90) return { k: 'heavy', label: 'Heavy (35.1–90 mm)', c: C.r3 };
    return { k: 'vheavy', label: 'Very heavy (>90 mm)', c: C.r4 };
  }
  function villageClass(p) {
    switch (p.risk_class) {
      case 'very_high': return { k: 'very_high', label: 'Very high', c: C.vh };
      case 'high': return { k: 'high', label: 'High', c: C.h };
      case 'medium': return { k: 'medium', label: 'Medium', c: C.m };
      case 'low': return { k: 'low', label: 'Low', c: C.l };
      default: return { k: 'none', label: 'Not classified', c: C.none };
    }
  }
  function warnClass(p) {
    var s = String(p.severity || '').toLowerCase();
    if (C[s]) return { k: s, label: s.charAt(0).toUpperCase() + s.slice(1), c: C[s] };
    return { k: 'unknown', label: 'Severity not given', c: C.none };
  }

  var KINDS = {
    waterlevel: { cls: wlClass, radius: function (k) { return k === 'over' ? 6 : k === 'high' ? 5 : 4; },
      order: ['over', 'high', 'normal', 'low', 'vlow'], legendTitle: 'Water level, % of bank-full',
      popup: function (p) { return [['Station', p.station_name || p.station_code], ['River', p.river], ['Province', p.province], ['Agency', p.agency],
        ['Level', p.pct_bank_full != null ? p.pct_bank_full.toFixed(0) + '% of bank-full' : null],
        ['Water level', p.waterlevel_msl != null ? p.waterlevel_msl + ' m MSL' : null],
        ['To bank', p.m_to_bank != null ? p.m_to_bank + ' m' : null], ['Observed', p.observed_at && p.observed_at + ' (Thai time)']]; } },
    rain: { cls: rainClass, radius: function (k) { return k === 'vheavy' ? 6 : k === 'heavy' ? 5 : 4; },
      order: ['vheavy', 'heavy', 'moderate', 'light'], legendTitle: 'Rain, last 24 h',
      popup: function (p) { return [['Gauge', p.station_name || p.station_code], ['Province', p.province], ['Agency', p.agency],
        ['Rain, 24 h', p.rain_24h_mm + ' mm'], ['Rain, last hour', p.rain_1h_mm != null ? p.rain_1h_mm + ' mm' : null], ['Observed', p.observed_at && p.observed_at + ' (Thai time)']]; } },
    villages: { cls: villageClass, radius: function (k) { return k === 'very_high' ? 3.5 : 2.5; },
      order: ['very_high', 'high', 'medium', 'low'], legendTitle: 'Village risk class (DDPM)',
      popup: function (p) { return [['Village', p.village_code + (p.village_no ? ' (หมู่ ' + p.village_no + ')' : '')], ['Tambon', p.tambon], ['Amphoe', p.amphoe], ['Province', p.province],
        ['Events 2017–2024', p.event_count_2017_2024], ['Risk class', villageClass(p).label]]; } },
    warnings: { cls: warnClass, polygon: true,
      order: ['extreme', 'severe', 'moderate', 'minor', 'unknown'], legendTitle: 'TMD warning severity',
      popup: function (p) { return [['Warning', p.headline || p.event], ['Area', p.area_desc], ['Severity', p.severity], ['Urgency', p.urgency], ['Expires', p.expires]]; } }
  };

  /* Legend rows for the classes present in a layer, in a fixed order. */
  function legend(kind, fc) {
    var K = KINDS[kind], seen = {};
    (fc.features || []).forEach(function (f) { var c = K.cls(f.properties || {}); seen[c.k] = c; });
    return { title: K.legendTitle, items: K.order.filter(function (k) { return seen[k]; }).map(function (k) { return seen[k]; }) };
  }
  function popupRows(kind, props) {
    return KINDS[kind].popup(props || {}).filter(function (r) { return r[1] != null && r[1] !== ''; });
  }
  /* Draw order: least important first so the worst classes end up on top. */
  function sorted(kind, fc) {
    var K = KINDS[kind], rank = {};
    K.order.forEach(function (k, i) { rank[k] = K.order.length - i; });
    return (fc.features || []).filter(function (f) { return f.geometry; }).slice().sort(function (a, b) {
      return (rank[K.cls(a.properties || {}).k] || 0) - (rank[K.cls(b.properties || {}).k] || 0);
    });
  }
  /* "as of" text from file metadata. */
  function asOf(meta) {
    if (!meta) return '';
    var t = meta.source_time ? meta.source_time + ' Thai time' : meta.fetched_at ? new Date(meta.fetched_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    return t;
  }

  /* Leaflet layer. opts: { pane, renderer, onClick(rows, event) } */
  function toLeaflet(L, kind, fc, opts) {
    var K = KINDS[kind];
    var lyr = L.geoJSON({ type: 'FeatureCollection', features: sorted(kind, fc) }, {
      pane: opts.pane, renderer: opts.renderer,
      /* GeoJSON applies `style` to every feature, points included, so both cases live here. */
      style: function (f) {
        var c = K.cls(f.properties || {});
        if (f.geometry && f.geometry.type === 'Point') return { radius: K.radius ? K.radius(c.k) : 4, color: '#ffffff', weight: 0.8, fillColor: c.c, fillOpacity: 0.95 };
        return { color: c.c, weight: 1.5, fillColor: c.c, fillOpacity: 0.25 };
      },
      pointToLayer: function (f, ll) { return L.circleMarker(ll, { pane: opts.pane, renderer: opts.renderer }); },
      onEachFeature: function (f, l) { l.on('click', function (e) { if (opts.onClick) opts.onClick(popupRows(kind, f.properties), e); }); }
    });
    return lyr;
  }

  return { KINDS: KINDS, wlClass: wlClass, rainClass: rainClass, villageClass: villageClass, warnClass: warnClass,
           legend: legend, popupRows: popupRows, sorted: sorted, asOf: asOf, toLeaflet: toLeaflet };
})();
if (typeof module !== 'undefined') module.exports = RELIF_LAYERS;
