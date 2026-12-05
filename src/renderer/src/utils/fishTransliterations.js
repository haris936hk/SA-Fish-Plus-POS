import romanToUrdu from '../../../shared/fish-transliterations.json';

/**
 * Static fish name transliteration map for cross-script search.
 *
 * Maps Roman/English fish names to Urdu script equivalents.
 * At module load a reverse map is also built so lookups work both ways.
 *
 * Usage:
 *   import { getTransliterations } from '../utils/fishTransliterations';
 *   const mapped = getTransliterations('rohu'); // ['روہو']
 */

// Build reverse map: Urdu → list of Roman keys
const urduToRoman = {};

for (const [roman, urduList] of Object.entries(romanToUrdu)) {
  for (const urdu of urduList) {
    if (!urduToRoman[urdu]) {
      urduToRoman[urdu] = [];
    }
    if (!urduToRoman[urdu].includes(roman)) {
      urduToRoman[urdu].push(roman);
    }
  }
}

/**
 * Given a search query, return alternative names to also search for.
 * Works bidirectionally: Roman → Urdu AND Urdu → Roman.
 *
 * @param {string} query - The user's search query (lowercased)
 * @returns {string[]} Array of alternative search strings (may be empty)
 */
export function getTransliterations(query) {
  if (!query) return [];

  const results = new Set();
  const lowerQuery = query.toLowerCase().trim();

  // 1. Exact Roman key match → add Urdu alternatives
  if (romanToUrdu[lowerQuery]) {
    romanToUrdu[lowerQuery].forEach((u) => results.add(u));
  }

  // 2. Partial Roman key match (query is a prefix of a key)
  for (const key of Object.keys(romanToUrdu)) {
    if (key.startsWith(lowerQuery) && key !== lowerQuery) {
      romanToUrdu[key].forEach((u) => results.add(u));
    }
  }

  // 3. Exact Urdu match → add Roman alternatives
  if (urduToRoman[lowerQuery]) {
    urduToRoman[lowerQuery].forEach((r) => results.add(r));
  }

  // 4. Partial Urdu match (query is a prefix of a key)
  for (const key of Object.keys(urduToRoman)) {
    if (key.startsWith(lowerQuery) && key !== lowerQuery) {
      urduToRoman[key].forEach((r) => results.add(r));
    }
  }

  return Array.from(results);
}
