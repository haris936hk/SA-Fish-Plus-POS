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

// Roman → Urdu (one Roman key can map to multiple Urdu spellings)
const romanToUrdu = {
  // ── Freshwater / farmed ──────────────────────────────────
  rohu: ['روہو', 'رہو'],
  rahu: ['راہو', 'رہو', 'روہو'],
  thaila: ['تھیلا'],
  thela: ['تھیلا'],
  katla: ['کٹلا', 'تھیلا'],
  gulfam: ['گلفام'],
  'common carp': ['گلفام'],
  mori: ['موری', 'مُری'],
  mrigal: ['موری'],
  singhara: ['سنگھاڑا', 'سنگھارا'],
  singhari: ['سنگھاڑی', 'سنگھاڑا'],
  sole: ['سول'],
  sol: ['سول'],
  tilapia: ['چڑا', 'دہیا'],
  dahia: ['دہیا'],
  chira: ['چڑا'],
  mahseer: ['مہاشیر', 'ماہی شیر'],
  mahasher: ['مہاشیر'],
  'grass carp': ['گراس کارپ'],
  'silver carp': ['سلور کارپ'],
  silver: ['سلور'],
  bighead: ['بگ ہیڈ'],

  // ── Marine / sea fish ────────────────────────────────────
  mushka: ['مشکا', 'مسکا'],
  muska: ['مسکا', 'مشکا'],
  pomfret: ['پاپلیٹ'],
  paplet: ['پاپلیٹ'],
  surmai: ['سرمئی', 'سُرمئی'],
  'king fish': ['سُرمئی'],
  palla: ['پلا'],
  sardine: ['پلا', 'تارلی'],
  tarli: ['تارلی'],
  tuna: ['ٹیونا'],
  heera: ['ہیرا'],
  'red snapper': ['ہیرا'],
  dangri: ['ڈنگری'],
  barramundi: ['ڈنگری'],
  khagga: ['کھگا'],
  catfish: ['کھگا', 'سنگھاڑا'],
  bhangra: ['بھانگڑا'],
  mackerel: ['بھانگڑا'],
  salmon: ['سامن'],
  rawas: ['راواس'],
  prawn: ['جھینگا'],
  jhinga: ['جھینگا'],
  shrimp: ['جھینگا'],
  crab: ['کیکڑا'],
  lobster: ['لابسٹر'],

  // ── Generic / category terms ─────────────────────────────
  machli: ['مچھلی'],
  machhli: ['مچھلی'],
  fish: ['مچھلی'],
  desi: ['دیسی']
};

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
