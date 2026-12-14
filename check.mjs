// Self-check: rotation preserves area and unwrapping never leaves a >180° jump.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { feature } from 'topojson-client';
import { geoArea, geoCentroid } from 'd3-geo';
import { moveGeometry, maxAbsLat } from './src/geo.js';

const world = JSON.parse(readFileSync(new URL('./node_modules/world-atlas/countries-50m.json', import.meta.url)));
const countries = feature(world, world.objects.countries).features;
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
console.log(`ok: ${runs} rotations checked`);
