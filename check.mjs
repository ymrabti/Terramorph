// Self-check: rotation preserves area and unwrapping never leaves a >180° jump.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { loadCountries } from './src/countries.js';
import { geoArea, geoCentroid } from 'd3-geo';
import { moveGeometry, maxAbsLat } from './src/geo.js';
import { morphGeometry, countryAt, morphWeight } from './src/morph.js';

const world = JSON.parse(readFileSync(new URL('./node_modules/world-atlas/countries-50m.json', import.meta.url)));
const countries = loadCountries(world);
const targets = [[0, 0], [170, 30], [-179, -40], [-60, 10], [100, 55]];

let runs = 0;
for (const name of ['Greenland', 'Brazil', 'Russia', 'United States of America', 'Fiji']) {
  const f = countries.find((c) => c.properties.name === name);
  assert.ok(f, `missing ${name}`);
  const c0 = geoCentroid(f);
  for (const t of targets) {
    const g = moveGeometry(f.geometry, c0, t);
    if (maxAbsLat(g) > 84) continue; // app rejects these frames too
    assert.ok(Math.abs(geoArea(g) - geoArea(f.geometry)) < 1e-9, `${name} area changed at ${t}`);
    for (const ring of g.coordinates.flat()) {
      for (let i = 1; i < ring.length; i++) {
        assert.ok(Math.abs(ring[i][0] - ring[i - 1][0]) <= 180, `${name} lon jump at ${t}`);
      }
    }
    runs++;
  }
}

// Morph keeps A's true area (within 0.1%: flat edges vs great-circle edges) for any blend.
const byName = (n) => countries.find((c) => c.properties.name === n);
for (const [a, b] of [['Greenland', 'Brazil'], ['Chile', 'Australia'], ['Russia', 'Norway'], ['Indonesia', 'Canada']]) {
  const A = byName(a);
  const B = byName(b);
  const cB = geoCentroid(B);
  for (const t of [0.25, 0.5, 1]) {
    const g = morphGeometry(A, B, t, cB);
    const err = Math.abs(geoArea(g) / geoArea(A) - 1);
    assert.ok(err < 1e-3, `${a}→${b} t=${t} area off by ${(err * 100).toFixed(3)}%`);
    runs++;
  }
}

// Weight is 1 at B's centroid, 0 far away; countryAt finds the country under a point.
const brazil = byName('Brazil');
assert.ok(Math.abs(morphWeight(brazil, geoCentroid(brazil)) - 1) < 1e-9);
assert.equal(morphWeight(brazil, [10, 50]), 0);
assert.equal(countryAt(countries, [-50, -10])?.properties.name, 'Brazil');
assert.equal(countryAt(countries, [-50, -10], brazil.id), undefined);

// Morocco includes Western Sahara as one shape.
const morocco = byName('Morocco');
assert.equal(byName('W. Sahara'), undefined);
assert.equal(countryAt(countries, [-13, 24])?.properties.name, 'Morocco'); // inland, south of 27.7°N
const moroccoKm2 = geoArea(morocco) * 6371.0088 ** 2;
assert.ok(moroccoKm2 > 650000 && moroccoKm2 < 730000, `Morocco area ${Math.round(moroccoKm2)} km²`);
console.log(`Morocco: ${Math.round(moroccoKm2).toLocaleString()} km²`);

console.log(`ok: ${runs} checks`);
