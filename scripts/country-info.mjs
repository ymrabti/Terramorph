// Builds src/country-info.json: ISO alpha-2 code, region and latest population per country,
// keyed by the ISO 3166-1 numeric id that world-atlas uses.
//
//   curl -LO https://raw.githubusercontent.com/datasets/country-codes/main/data/country-codes.csv
//   curl -LO https://raw.githubusercontent.com/datasets/population/main/data/population.csv
//   node scripts/country-info.mjs country-codes.csv population.csv
//
// Population: World Bank, World Development Indicators, SP.POP.TOTL (CC BY 4.0).
import { readFileSync, writeFileSync } from 'node:fs';

const [codesCsv, popCsv] = process.argv.slice(2);
if (!popCsv) throw new Error('usage: node scripts/country-info.mjs country-codes.csv population.csv');

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') field += text[i++];
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push(field), (field = '');
    else if (ch === '\n') row.push(field), rows.push(row), (row = []), (field = '');
    else if (ch !== '\r') field += ch;
  }
  if (field || row.length) row.push(field), rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

// Latest year with a value, per ISO alpha-3.
const pop = {};
for (const r of parseCsv(readFileSync(popCsv, 'utf8'))) {
  const year = +r.Year;
  if (r.Value && (!pop[r['Country Code']] || year > pop[r['Country Code']].year)) {
    pop[r['Country Code']] = { year, value: Math.round(+r.Value) };
  }
}

const codes = parseCsv(readFileSync(codesCsv, 'utf8'));
const nameOf = Object.fromEntries(codes.map((r) => [r['ISO3166-1-Alpha-2'], r['CLDR display name']]));

// `status` is set for dependencies only, e.g. "Territory of United Kingdom".
const out = {};
const add = (key, a2, a3, region, independent = 'Yes') => {
  const p = pop[a3];
  const dep = /^(.+ of) ([A-Z]{2})$/.exec(independent);
  out[key] = {
    a2: a2.toLowerCase(),
    region,
    ...(p && { pop: p.value, year: p.year }),
    ...(dep && { status: `${dep[1]} ${nameOf[dep[2]]}` }),
  };
};
for (const r of codes) {
  const num = r['ISO3166-1-numeric'];
  if (num && r['ISO3166-1-Alpha-2']) {
    add(num.padStart(3, '0'), r['ISO3166-1-Alpha-2'], r['ISO3166-1-Alpha-3'], r['Region Name'], r.is_independent);
  }
}
// world-atlas features without an ISO numeric id, keyed by name instead.
add('Kosovo', 'XK', 'XKX', 'Europe');

writeFileSync(new URL('../src/country-info.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(`${Object.keys(out).length} countries`);
