import INFO from './country-info.json';

// Flag SVGs (flag-icons, 4:3), as URLs: only the hovered country's flag is fetched.
const FLAGS = import.meta.glob('../node_modules/flag-icons/flags/4x3/*.svg', { query: '?url&no-inline', import: 'default', eager: true });

const REGION = { Americas: 'the Americas' };
// "" for 1 (so "largest", not "1st largest"), else "2nd ", "11th ", "23rd "…
function ordinal(n) {
  if (n === 1) return '';
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && ['th', 'st', 'nd', 'rd'][n % 10]) || 'th'} `;
}

export const infoOf = (f) => INFO[f.properties.iso ?? f.properties.name];
export const flagUrl = (info) => info && FLAGS[`../node_modules/flag-icons/flags/4x3/${info.a2}.svg`];

// 41.7M, 1.41B, 687K
export const fmtPop = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 }).format;

// One-line fact from area and population rankings among sovereign countries
// (dependencies say whose they are instead).
export function factFor(country, countries, areaOf) {
  const me = infoOf(country);
  if (!me) return '';
  if (me.status) return `${me.status}.`;
  const peers = countries.filter((c) => {
    const i = infoOf(c);
    return i && !i.status;
  });
  const rank = (list, key) => list.slice().sort((a, b) => key(b) - key(a)).indexOf(country) + 1;
  const inRegion = peers.filter((c) => infoOf(c).region === me.region);
  const region = REGION[me.region] ?? me.region;
  const pop = (c) => infoOf(c).pop ?? 0;
  const worldArea = rank(peers, areaOf);
  const regionArea = rank(inRegion, areaOf);
  const worldPop = me.pop ? rank(peers, pop) : 0;
  const regionPop = me.pop ? rank(inRegion, pop) : 0;

  // [rank, superlative, where]; the first one shown says "country".
  const parts = [];
  if (me.region && regionArea <= 3) parts.push([regionArea, 'largest', `in ${region}`]);
  if (worldArea <= 10) parts.push([worldArea, 'largest', 'in the world']);
  if (worldPop && worldPop <= 10) parts.push([worldPop, 'most populous', 'in the world']);
  else if (me.region && regionPop && regionPop <= 3) parts.push([regionPop, 'most populous', `in ${region}`]);
  const fromEnd = peers.length - worldArea + 1;
  if (fromEnd <= 10) parts.push([fromEnd, 'smallest', 'in the world']);
  if (!parts.length) return `${ordinal(worldArea)}largest of ${peers.length} countries by area.`.replace(/^./, (c) => c.toUpperCase());
  const s = parts
    .slice(0, 2)
    .map(([n, sup, where], i) => `${ordinal(n)}${sup}${i ? '' : ' country'} ${where}`)
    .join(', and ');
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}
