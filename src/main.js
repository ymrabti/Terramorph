import { Map, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { geoCentroid } from 'd3-geo';
import world from 'world-atlas/countries-50m.json';
import { rotator, moveGeometry, maxAbsLat, areaKm2, unwrap } from './geo.js';
import { loadCountries } from './countries.js';
import { morphGeometry, countryAt, morphWeight, morphZone } from './morph.js';
import { infoOf, flagUrl, fmtPop, factFor } from './info.js';

// Bundling moves maplibre away from its worker file; point it at the real one.
setWorkerUrl(workerUrl);

const MAX_LAT = 84; // Web Mercator ends at ~85.05°
const SNAP_PX = 14; // centroids closer than this on screen snap together
const SIMILAR = 0.05; // while dragging, highlight countries within ±5% of the copy's area
const COLORS = ['#e4572e', '#2e86ab', '#7a9e2e', '#a23b72', '#f1a208', '#3b3b98'];

const countries = loadCountries(world);

const map = new Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: [0, 30],
  zoom: 1.4,
});

let copies = [];
let nextId = 0;
let selected = null; // copy compared against the hovered country
let hovered = null; // country under the pointer

const fmt = (km2) => `${Math.round(km2).toLocaleString()} km²`;
const areas = new globalThis.Map(); // `Map` is maplibre's here
const countryArea = (f) => areas.get(f.id) ?? areas.set(f.id, areaKm2(f.geometry)).get(f.id);

const $ = (id) => document.getElementById(id);
function renderCompare() {
  const panel = $('compare');
  panel.hidden = !(selected && hovered);
  if (panel.hidden) return;
  const a = selected.area;
  const b = countryArea(hovered);
  const max = Math.max(a, b);
  $('cmp-a-sw').style.background = $('cmp-a-bar').style.background = selected.color;
  $('cmp-a-name').textContent = selected.name;
  $('cmp-a-area').textContent = fmt(a);
  $('cmp-a-bar').style.width = `${(a / max) * 100}%`;
  $('cmp-b-name').textContent = hovered.properties.name;
  $('cmp-b-area').textContent = fmt(b);
  $('cmp-b-bar').style.width = `${(b / max) * 100}%`;
  const [big, small, r] = a >= b ? [selected.name, hovered.properties.name, a / b] : [hovered.properties.name, selected.name, b / a];
  $('cmp-ratio').textContent = hovered.id === selected.cid ? 'Same country'
    : r < 1.05 ? `${big} and ${small} are about the same size`
    : `${big} is ${r < 10 ? r.toFixed(1) : Math.round(r)}× the size of ${small}`;
}

// Hover card for the copy under the pointer: flag, name, true area, population, one fact.
const facts = new globalThis.Map();
let tipCopy = null;
function renderTip(copy, point) {
  const tip = $('tip');
  tip.hidden = !copy;
  if (!copy) return (tipCopy = null);
  if (copy !== tipCopy) {
    tipCopy = copy;
    const src = countries[copy.cid];
    const info = infoOf(src);
    const flag = flagUrl(info);
    $('tip-flag').hidden = !flag;
    if (flag) $('tip-flag').src = flag;
    $('tip-name').textContent = copy.name;
    $('tip-area').textContent = fmt(copy.area);
    $('tip-pop-row').hidden = !info?.pop;
    $('tip-pop').textContent = info?.pop ? fmtPop(info.pop) : '';
    if (!facts.has(copy.cid)) facts.set(copy.cid, factFor(src, countries, countryArea));
    $('tip-fact').textContent = facts.get(copy.cid);
    tip.style.borderColor = copy.color;
  }
  // Below-right of the pointer, flipped to stay inside the map.
  const GAP = 16;
  const { clientWidth: W, clientHeight: H } = map.getContainer();
  const { offsetWidth: w, offsetHeight: h } = tip;
  const x = point.x + GAP + w > W ? point.x - GAP - w : point.x + GAP;
  const y = point.y + GAP + h > H ? point.y - GAP - h : point.y + GAP;
  tip.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
}

function select(copy) {
  selected = copy;
  renderLegend();
  renderCompare();
}

function redraw() {
  map.getSource('copies').setData({
    type: 'FeatureCollection',
    features: copies.map((c) => ({ type: 'Feature', properties: { id: c.id, color: c.color }, geometry: c.geometry })),
  });
}

const legend = document.getElementById('legend');
function renderLegend() {
  legend.replaceChildren(
    ...copies.map((c) => {
      const li = document.createElement('li');
      const swatch = Object.assign(document.createElement('span'), { className: 'swatch' });
      swatch.style.background = c.color;
      li.classList.toggle('selected', c === selected);
      const name = Object.assign(document.createElement('button'), { className: 'name-btn', textContent: c.name });
      name.setAttribute('aria-pressed', c === selected);
      name.onclick = () => select(c);
      const area = Object.assign(document.createElement('span'), {
        className: 'area',
        textContent: `${Math.round(c.area).toLocaleString()} km²`,
      });
      const remove = Object.assign(document.createElement('button'), { textContent: '×', ariaLabel: `Remove ${c.name}` });
      remove.onclick = () => {
        copies = copies.filter((x) => x !== c);
        c.label.remove();
        if (tipCopy === c) renderTip(null);
        redraw();
        select(selected === c ? copies.at(-1) ?? null : selected);
      };
      li.append(swatch, name, area, remove);
      return li;
    }),
  );
}

// Basemap (OpenMapTiles/OSM) draws two disputed lines inside Morocco: the defence wall
// (berm) and the ~27.7°N line. Drop them by name, plus any unnamed disputed segment
// (low zooms) lying inside the southern provinces box.
const MOROCCO_DISPUTED_NAMES = ['Murdesécuritémarocainالجدارالأمنيالمغربي', 'الصحراءالغربية-المغرب'];
const MOROCCO_SOUTH_BOX = {
  type: 'Polygon',
  coordinates: [[[-17.8, 20.3], [-8.3, 20.3], [-8.3, 28.2], [-17.8, 28.2], [-17.8, 20.3]]],
};

// Reduced motion: freeze the logo morph (CSS can't stop SMIL).
if (matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelectorAll('animate').forEach((a) => a.remove());

// About / Developer dialogs: Esc and the close button are native; a click on the dialog box
// itself (not its .sheet) is a backdrop click.
document.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => $(b.dataset.open).showModal()));
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => e.target === d && d.close()));

// Live GitHub stats; on failure (offline, rate limit) the "—" placeholders stay.
// ponytail: unauthenticated API (60 req/h per IP), cache in sessionStorage if that bites.
const REPO = 'ymrabti/Terramorph';
const STAR_MIN = 1000; // star count stays hidden below this (removed, so .stats nth-child borders stay right)
const starGate = (show) => document.querySelectorAll('[data-gate="stars"]').forEach((el) => (show ? (el.hidden = false) : el.remove()));
const gh = (path) => fetch(`https://api.github.com/${path}`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
Promise.all([
  gh(`repos/${REPO}`),
  gh(`search/issues?q=repo:${REPO}+type:pr&per_page=1`),
  gh(`search/issues?q=repo:${REPO}+type:issue&per_page=1`),
])
  .then(([repo, prs, issues]) => {
    const stats = { stars: repo.stargazers_count, forks: repo.forks_count, prs: prs.total_count, issues: issues.total_count };
    for (const [k, v] of Object.entries(stats)) {
      document.querySelectorAll(`[data-stat="${k}"]`).forEach((el) => (el.textContent = v.toLocaleString()));
    }
    starGate(stats.stars >= STAR_MIN);
  })
  .catch(() => starGate(false));

map.on('load', () => {
  const splash = $('splash');
  splash.classList.add('done');
  splash.addEventListener('transitionend', () => splash.remove(), { once: true });
  if (map.getLayer('boundary_disputed')) {
    map.setFilter('boundary_disputed', [
      'all',
      map.getFilter('boundary_disputed'),
      ['!', ['in', ['coalesce', ['get', 'disputed_name'], ''], ['literal', MOROCCO_DISPUTED_NAMES]]],
      ['!', ['within', MOROCCO_SOUTH_BOX]],
    ]);
  }
  map.addSource('countries', { type: 'geojson', data: { type: 'FeatureCollection', features: countries } });
  map.addLayer({ id: 'countries-hit', type: 'fill', source: 'countries', paint: { 'fill-color': '#000', 'fill-opacity': 0 } });
  map.addLayer({
    id: 'similar', type: 'fill', source: 'countries', filter: ['==', ['id'], -1],
    paint: { 'fill-color': '#1d1d1f', 'fill-opacity': 0.3 },
  });
  map.addLayer({
    id: 'target-line', type: 'line', source: 'countries', filter: ['==', ['id'], -1],
    paint: { 'line-color': '#1d1d1f', 'line-width': 1.5, 'line-dasharray': [2, 2] },
  });
  map.addSource('copies', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: 'copies-fill', type: 'fill', source: 'copies', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.45 } });
  map.addLayer({ id: 'copies-line', type: 'line', source: 'copies', paint: { 'line-color': ['get', 'color'], 'line-width': 2 } });

  // Drag guides: morph zone on the target, both centroids, and the line between them.
  map.addSource('guides', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const kind = (k) => ['==', ['get', 'kind'], k];
  map.addLayer({ id: 'zone-fill', type: 'fill', source: 'guides', filter: kind('zone'), paint: { 'fill-color': '#1d1d1f', 'fill-opacity': 0.06 } });
  map.addLayer({ id: 'zone-line', type: 'line', source: 'guides', filter: kind('zone'), paint: { 'line-color': '#1d1d1f', 'line-width': 1, 'line-dasharray': [1, 2] } });
  map.addLayer({ id: 'link', type: 'line', source: 'guides', filter: kind('link'), paint: { 'line-color': '#1d1d1f', 'line-width': 1 } });
  map.addLayer({
    id: 'centroids', type: 'circle', source: 'guides', filter: ['==', ['geometry-type'], 'Point'],
    paint: { 'circle-radius': ['case', ['==', ['get', 'snapped'], true], 7, 4], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 },
  });

  function showGuides(copy, B, t) {
    const f = (kind, geometry, color = '#1d1d1f') => ({ type: 'Feature', properties: { kind, color }, geometry });
    const features = [f('copy', { type: 'Point', coordinates: copy.c }, copy.color)];
    if (B) {
      const { center, zone } = morphZone(B);
      features.unshift(f('zone', zone));
      features.push({ ...f('target', { type: 'Point', coordinates: center }), properties: { kind: 'target', color: '#1d1d1f', snapped: t > 0.999 } });
      if (t > 0) features.push(f('link', { type: 'LineString', coordinates: unwrap([copy.c, center], copy.c[0]) }));
    }
    map.getSource('guides').setData({ type: 'FeatureCollection', features });
    map.setFilter('target-line', ['==', ['id'], B ? B.id : -1]);
  }

  function clearGuides() {
    map.getSource('guides').setData({ type: 'FeatureCollection', features: [] });
    map.setFilter('target-line', ['==', ['id'], -1]);
  }

  map.on('click', 'countries-hit', (e) => {
    if (map.queryRenderedFeatures(e.point, { layers: ['copies-fill'] }).length) return;
    const src = countries[e.features[0].id];
    const c0 = geoCentroid(src);
    const label = new Marker({ element: Object.assign(document.createElement('div'), { className: 'copy-label', textContent: src.properties.name }), offset: [0, -14] })
      .setLngLat(c0)
      .addTo(map);
    const copy = {
      id: nextId,
      cid: src.id,
      name: src.properties.name,
      color: COLORS[nextId++ % COLORS.length],
      orig: src.geometry,
      c0,
      c: c0,
      geometry: moveGeometry(src.geometry, c0, c0),
      area: countryArea(src),
      label,
    };
    copies.push(copy);
    redraw();
    select(copy);
  });

  // Dragging: the copy is always re-derived from its original geometry (no drift),
  // rotated so its centroid follows the grab→cursor rotation.
  let drag = null;
  let pending = null;

  function frame() {
    if (drag && pending) {
      const { copy } = drag;
      let c = rotator(drag.grab, pending)(drag.c);
      const B = countryAt(countries, c, copy.cid);
      if (B) {
        // Snap onto B's centroid when within SNAP_PX on screen (zoom-independent feel).
        const { center } = morphZone(B);
        if (map.project(c).dist(map.project(center)) < SNAP_PX) c = center;
      }
      const t = B ? morphWeight(B, c) : 0;
      const geometry = t > 0
        ? morphGeometry(countries[copy.cid], B, t, c)
        : moveGeometry(copy.orig, copy.c0, c);
      if (maxAbsLat(geometry) <= MAX_LAT) {
        Object.assign(copy, { c, geometry });
        copy.label.setLngLat(c);
        showGuides(copy, B, t);
        redraw();
      }
    }
    pending = null;
  }

  function move(e) {
    if (!pending) requestAnimationFrame(frame);
    pending = e.lngLat.wrap().toArray();
  }

  function end() {
    drag = null;
    clearGuides();
    map.setFilter('similar', ['==', ['id'], -1]);
    map.off('mousemove', move);
    map.off('touchmove', move);
    map.getCanvas().style.cursor = '';
  }

  function start(e) {
    if (e.points && e.points.length !== 1) return;
    e.preventDefault(); // stops map panning for this gesture
    const copy = copies.find((c) => c.id === e.features[0].properties.id);
    drag = { copy, grab: e.lngLat.wrap().toArray(), c: copy.c };
    renderTip(null);
    if (copy !== selected) select(copy);
    const ids = countries
      .filter((f) => f.id !== copy.cid && Math.abs(countryArea(f) / copy.area - 1) <= SIMILAR)
      .map((f) => f.id);
    map.setPaintProperty('similar', 'fill-color', copy.color);
    map.setFilter('similar', ['in', ['id'], ['literal', ids]]);
    map.getCanvas().style.cursor = 'grabbing';
    map.on('mousemove', move);
    map.on('touchmove', move);
    map.once('mouseup', end);
    map.once('touchend', end);
  }

  // Hovered country (under the pointer, even beneath a copy) for the comparison panel.
  function hover(e) {
    const f = map.queryRenderedFeatures(e.point, { layers: ['countries-hit'] })[0];
    const next = f ? countries[f.id] : null;
    if (next !== hovered) {
      hovered = next;
      renderCompare();
    }
    // Tooltip only for a mouse resting on a copy, not while dragging or on touch.
    const over = !drag && !e.originalEvent.touches && map.queryRenderedFeatures(e.point, { layers: ['copies-fill'] })[0];
    renderTip(over ? copies.find((c) => c.id === over.properties.id) : null, e.point);
  }
  map.on('mousemove', hover);
  map.on('touchmove', hover);
  map.getCanvas().addEventListener('mouseleave', () => {
    hovered = null;
    renderCompare();
    renderTip(null);
  });

  map.on('mousedown', 'copies-fill', start);
  map.on('touchstart', 'copies-fill', start);
  map.on('mouseenter', 'copies-fill', () => !drag && (map.getCanvas().style.cursor = 'move'));
  map.on('mouseleave', 'copies-fill', () => !drag && (map.getCanvas().style.cursor = ''));
});
