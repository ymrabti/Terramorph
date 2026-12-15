import { geoRotation, geoArea } from 'd3-geo';

const R = 6371.0088; // mean Earth radius, km

// Sphere rotation taking `from` to `to` ([lon, lat]) and keeping local north pointing north.
export function rotator(from, to) {
  const toOrigin = geoRotation([-from[0], -from[1]]);
  const toTarget = geoRotation([-to[0], -to[1]]);
  return (p) => toTarget.invert(toOrigin(p));
}

const polygons = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

// Keep each vertex within 180° of the previous one (first vertex: of refLon),
// so shapes crossing the antimeridian don't draw a stripe across the world.
export function unwrap(ring, refLon) {
  let prev = refLon;
  return ring.map(([lon, lat]) => {
    lon += 360 * Math.round((prev - lon) / 360);
    prev = lon;
    return [lon, lat];
  });
}

export function moveGeometry(geom, from, to) {
  const rot = rotator(from, to);
  return {
    type: 'MultiPolygon',
    coordinates: polygons(geom).map((poly) => poly.map((ring) => unwrap(ring.map(rot), to[0]))),
  };
}

export const maxAbsLat = (geom) =>
  Math.max(...polygons(geom).flat(2).map(([, lat]) => Math.abs(lat)));

export const areaKm2 = (geom) => geoArea(geom) * R * R;
