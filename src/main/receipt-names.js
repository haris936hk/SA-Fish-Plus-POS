const romanToUrdu = require('../shared/fish-transliterations.json');

const urduToRoman = new Map();
const stripMarks = (text) => text.normalize('NFKC').replace(/\p{Mark}/gu, '');
for (const [roman, spellings] of Object.entries(romanToUrdu)) {
  for (const spelling of spellings) {
    const key = stripMarks(spelling);
    if (!urduToRoman.has(key)) {
      urduToRoman.set(
        key,
        roman.replace(/\b\w/g, (letter) => letter.toUpperCase())
      );
    }
  }
}

const letterSounds = {
  ا: 'a',
  آ: 'aa',
  ب: 'b',
  پ: 'p',
  ت: 't',
  ٹ: 't',
  ث: 's',
  ج: 'j',
  چ: 'ch',
  ح: 'h',
  خ: 'kh',
  د: 'd',
  ڈ: 'd',
  ذ: 'z',
  ر: 'r',
  ڑ: 'r',
  ز: 'z',
  ژ: 'zh',
  س: 's',
  ش: 'sh',
  ص: 's',
  ض: 'z',
  ط: 't',
  ظ: 'z',
  ع: 'a',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ک: 'k',
  گ: 'g',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ں: 'n',
  و: 'o',
  ؤ: 'o',
  ہ: 'h',
  ھ: 'h',
  ه: 'h',
  ة: 'h',
  ی: 'y',
  ي: 'y',
  ئ: 'y',
  ے: 'e',
  ء: ''
};

function romanizeReceiptText(value) {
  return stripMarks(String(value ?? ''))
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.codePointAt(0) & 15))
    .replace(/[،؛؟۔]/g, (punctuation) => ({ '،': ',', '؛': ';', '؟': '?', '۔': '.' })[punctuation])
    .replace(/\p{Script=Arabic}+/gu, (word) => {
      if (urduToRoman.has(word)) return urduToRoman.get(word);
      const roman = Array.from(word, (letter) => letterSounds[letter] ?? '').join('');
      return roman ? roman[0].toUpperCase() + roman.slice(1) : '';
    })
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getReceiptItemName(item) {
  const original = String(item.fish_name ?? '').trim();
  const withoutUrduAlias = original.replace(/\((?=[^()]*\p{Script=Arabic})[^()]*\)/gu, '').trim();
  const name = romanizeReceiptText(withoutUrduAlias || original);
  return name || `Fish #${item.fish_id}`;
}

module.exports = { getReceiptItemName, romanizeReceiptText };
