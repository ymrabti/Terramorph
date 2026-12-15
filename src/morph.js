// Area-locked morphing of country A toward country B.
// Works in a Lambert azimuthal equal-area plane (unit sphere) centred on each shape:
// planar area == true spherical area (steradians), so area-locking is one exact scale.
import { geoAzimuthalEqualArea, geoArea, geoBounds, geoCentroid, geoCircle, geoContains, geoDistance } from 'd3-geo';
import { unwrap } from './geo.js';

const N = 256; // samples per morph ring

const laea = (c) => geoAzimuthalEqualArea().rotate([-c[0], -c[1]]).scale(1).translate([0, 0]);

function signedArea(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

// Resample a closed ring to N points evenly spaced along its outline.
function resample(pts) {
  const n = pts.length;
  const seg = pts.map((p, i) => Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1]));
  const total = seg.reduce((a, b) => a + b, 0);
  const out = [];
  let i = 0;
  let acc = 0;
  for (let k = 0; k < N; k++) {
    const target = (k * total) / N;
    while (i < n - 1 && acc + seg[i] < target) acc += seg[i++];
    const f = seg[i] ? (target - acc) / seg[i] : 0;
    const [a, b] = [pts[i], pts[(i + 1) % n]];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

const preps = new Map();
// Main outline of a country, flat in its own centred equal-area frame. This shape is
// invariant under our drag rotation, so it is computed once per country.
function prepare(f) {
  if (preps.has(f.id)) return preps.get(f.id);
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const main = polys.reduce((a, b) =>
    geoArea({ type: 'Polygon', coordinates: b }) > geoArea({ type: 'Polygon', coordinates: a }) ? b : a,
  );
  const proj = laea(geoCentroid(f));
  let ring = resample(main[0].slice(0, -1).map((p) => proj(p)));
  if (signedArea(ring) < 0) ring = ring.reverse(); // same winding for every country
  const p = { ring, area: geoArea(f) };
  preps.set(f.id, p);
  return p;
}

const aligned = new Map();
// B's ring rotated to the start index that best matches A's (min sum of squared distances).
function align(a, b, key) {
  if (aligned.has(key)) return aligned.get(key);
  let best = 0;
  let bestCost = Infinity;
  for (let k = 0; k < N; k++) {
    let cost = 0;
    for (let i = 0; i < N && cost < bestCost; i++) {
      const q = b.ring[(i + k) % N];
      cost += (a.ring[i][0] - q[0]) ** 2 + (a.ring[i][1] - q[1]) ** 2;
    }
    if (cost < bestCost) [best, bestCost] = [k, cost];
  }
  const ring = b.ring.map((_, i) => b.ring[(i + best) % N]);
  aligned.set(key, ring);
  return ring;
}

// A's outline blended toward B's by t ∈ [0,1], centred at c, with exactly A's true area.
export function morphGeometry(A, B, t, c) {
  const a = prepare(A);
  const b = align(a, prepare(B), `${A.id}:${B.id}`);
  const P = a.ring.map(([x, y], i) => [x + (b[i][0] - x) * t, y + (b[i][1] - y) * t]);
  const s = Math.sqrt(a.area / Math.abs(signedArea(P)));
  const proj = laea(c);
  const ring = P.map(([x, y]) => proj.invert([x * s, y * s])); // positive flat winding = d3 exterior (checked)
  ring.push(ring[0]);
  return { type: 'Polygon', coordinates: [unwrap(ring, c[0])] };
}

const bounds = new Map();
const inBounds = (f, [lon, lat]) => {
  if (!bounds.has(f.id)) bounds.set(f.id, geoBounds(f));
  const [[w, s], [e, n]] = bounds.get(f.id);
  return lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
};

// Country whose polygon contains point c (skipping excludeId).
export const countryAt = (countries, c, excludeId) =>
  countries.find((f) => f.id !== excludeId && inBounds(f, c) && geoContains(f, c));

const radii = new Map();
// Morph zone radius (radians): B's equivalent-circle radius, sqrt(area / π).
function radius(B) {
  if (!radii.has(B.id)) radii.set(B.id, Math.sqrt(geoArea(B) / Math.PI));
  return radii.get(B.id);
}

// Morph weight: 0 at the zone edge, 1 when centroids coincide.
export function morphWeight(B, c) {
  const x = Math.min(Math.max(1 - geoDistance(c, geoCentroidCached(B)) / radius(B), 0), 1);
  return x * x * (3 - 2 * x);
}

// B's centroid and the geodesic circle where morphing starts (exactly what morphWeight uses).
export function morphZone(B) {
  const center = geoCentroidCached(B);
  const circle = geoCircle().center(center).radius((radius(B) * 180) / Math.PI).precision(2)();
  return { center, zone: { type: 'Polygon', coordinates: circle.coordinates.map((r) => unwrap(r, center[0])) } };
}

const centroids = new Map();
function geoCentroidCached(f) {
  if (!centroids.has(f.id)) centroids.set(f.id, geoCentroid(f));
  return centroids.get(f.id);
}
