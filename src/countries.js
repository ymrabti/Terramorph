import { feature, merge } from 'topojson-client';

// Country features from the world-atlas topology, with stable numeric ids
// (the ISO 3166-1 numeric code, where there is one, is kept in properties.iso).
// Morocco is shown with Western Sahara included (shared border dissolved); Antarctica is dropped.
export function loadCountries(world) {
  const geoms = world.objects.countries.geometries;
  const named = (n) => geoms.find((g) => g.properties.name === n);
  const morocco = merge(world, [named('Morocco'), named('W. Sahara')]);
  return feature(world, world.objects.countries)
    .features.filter((f) => !['Antarctica', 'W. Sahara'].includes(f.properties.name))
    .map((f) => (f.properties.name === 'Morocco' ? { ...f, geometry: morocco } : f))
    .map((f, i) => ({ ...f, id: i, properties: { ...f.properties, iso: f.id } }));
}
