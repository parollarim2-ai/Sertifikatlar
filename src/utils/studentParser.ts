export interface ParsedStudentPreview {
  fullName: string;
  birthDate: string;
  passportOrId: string;
  sourceSnippet?: string;
}

// Complete Cyrillic to Latin character map for passport and document series
const CYRILLIC_TO_LATIN_SERIES: Record<string, string> = {
  // Uppercase visually / intended
  'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'К': 'K', 'М': 'M', 'Н': 'N',
  'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X', 'Ф': 'F', 'У': 'U', 'Д': 'D',
  'И': 'I', 'З': 'Z', 'Б': 'B', 'Г': 'G', 'Ж': 'J', 'Л': 'L', 'П': 'P',
  'Ш': 'SH', 'Щ': 'SH', 'Ч': 'CH', 'Ц': 'TS', 'Э': 'E', 'Ю': 'YU', 'Я': 'YA',
  'Ў': 'O', 'Қ': 'Q', 'Ғ': 'G', 'Ҳ': 'H',
  // Lowercase
  'а': 'A', 'в': 'B', 'с': 'C', 'е': 'E', 'к': 'K', 'м': 'M', 'н': 'N',
  'о': 'O', 'р': 'P', 'т': 'T', 'х': 'X', 'ф': 'F', 'у': 'U', 'д': 'D',
  'и': 'I', 'з': 'Z', 'б': 'B', 'г': 'G', 'ж': 'J', 'л': 'L', 'п': 'P',
  'ш': 'SH', 'щ': 'SH', 'ч': 'CH', 'ц': 'TS', 'э': 'E', 'ю': 'YU', 'я': 'YA',
  'ў': 'O', 'қ': 'Q', 'ғ': 'G', 'ҳ': 'H',
};

/**
 * Normalizes all Uzbek apostrophe variations (U+02BB, U+02BC, U+2019, U+2018, U+00B4, `, ') into standard ASCII '
 */
export function normalizeUzbekApostrophes(str: string): string {
  if (!str) return '';
  return str.replace(/[\u02BB\u02BC\u2019\u2018\u00B4\`]/g, "'");
}

export function normalizePassportLetters(str: string): string {
  return str.replace(/[А-Яа-яЁёЎўҚқҒғҲҳ]/g, c => CYRILLIC_TO_LATIN_SERIES[c] || c);
}

/**
 * Context-aware Uzbek Cyrillic-to-Latin transliteration.
 * Preserves already-Latin characters while cleanly converting all Cyrillic letters
 * (including Ў->O', Ғ->G', Қ->Q, Ҳ->H, Х->X, Ш->Sh, Ч->Ch, Ё->Yo, Ю->Yu, Я->Ya,
 * context-sensitive Е->Ye/E, Ц->S/Ts, Ъ->', Ь->'').
 */
const CYRILLIC_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'э', 'ю', 'я', 'ў', 'ы']);
const ALL_VOWELS_FOR_CONTEXT = new Set([
  'а', 'е', 'ё', 'и', 'о', 'у', 'э', 'ю', 'я', 'ў', 'ы',
  'a', 'e', 'i', 'o', 'u', 'y',
]);

function isWordBoundaryBefore(prevChar: string | undefined): boolean {
  if (!prevChar) return true;
  return /[\s\-.,;:!?()[\]{}"'ʻ’‘`/\\]/.test(prevChar);
}

function isUpperCyrOrLat(ch: string | undefined): boolean {
  if (!ch) return false;
  return ch !== ch.toLowerCase() && ch === ch.toUpperCase();
}

export function transliterateCyrillicToLatin(text: string): string {
  if (!text) return '';
  const norm = normalizeUzbekApostrophes(text);
  // Fast exit if no Cyrillic chars exist
  if (!/[\u0400-\u04FF]/.test(norm)) return norm;

  const chars = Array.from(norm);
  let out = '';

  const singleMap: Record<string, string> = {
    'А': 'A', 'а': 'a',
    'Б': 'B', 'б': 'b',
    'В': 'V', 'в': 'v',
    'Г': 'G', 'г': 'g',
    'Д': 'D', 'д': 'd',
    'Ж': 'J', 'ж': 'j',
    'З': 'Z', 'з': 'z',
    'И': 'I', 'и': 'i',
    'Й': 'Y', 'й': 'y',
    'К': 'K', 'к': 'k',
    'Л': 'L', 'л': 'l',
    'М': 'M', 'м': 'm',
    'Н': 'N', 'н': 'n',
    'О': 'O', 'о': 'o',
    'П': 'P', 'п': 'p',
    'Р': 'R', 'р': 'r',
    'С': 'S', 'с': 's',
    'Т': 'T', 'т': 't',
    'У': 'U', 'у': 'u',
    'Ф': 'F', 'ф': 'f',
    'Х': 'X', 'х': 'x',
    'Э': 'E', 'э': 'e',
    'Қ': 'Q', 'қ': 'q',
    'Ҳ': 'H', 'ҳ': 'h',
    'Ы': 'I', 'ы': 'i',
  };

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const prev = i > 0 ? chars[i - 1] : undefined;
    const next = i + 1 < chars.length ? chars[i + 1] : undefined;
    const prevLower = prev ? prev.toLowerCase() : '';
    const allCapsNext = isUpperCyrOrLat(ch) && isUpperCyrOrLat(next);

    if (ch === 'Ў') { out += "O'"; continue; }
    if (ch === 'ў') { out += "o'"; continue; }
    if (ch === 'Ғ') { out += "G'"; continue; }
    if (ch === 'ғ') { out += "g'"; continue; }
    if (ch === 'Ъ' || ch === 'ъ') { out += "'"; continue; }
    if (ch === 'Ь' || ch === 'ь') { continue; }

    if (ch === 'Ш') { out += allCapsNext ? 'SH' : 'Sh'; continue; }
    if (ch === 'ш') { out += 'sh'; continue; }
    if (ch === 'Ч') { out += allCapsNext ? 'CH' : 'Ch'; continue; }
    if (ch === 'ч') { out += 'ch'; continue; }
    if (ch === 'Щ') { out += allCapsNext ? 'SH' : 'Sh'; continue; }
    if (ch === 'щ') { out += 'sh'; continue; }
    if (ch === 'Ё') { out += allCapsNext ? 'YO' : 'Yo'; continue; }
    if (ch === 'ё') { out += 'yo'; continue; }
    if (ch === 'Ю') { out += allCapsNext ? 'YU' : 'Yu'; continue; }
    if (ch === 'ю') { out += 'yu'; continue; }
    if (ch === 'Я') { out += allCapsNext ? 'YA' : 'Ya'; continue; }
    if (ch === 'я') { out += 'ya'; continue; }

    if (ch === 'Е' || ch === 'е') {
      const useYe =
        isWordBoundaryBefore(prev) ||
        ALL_VOWELS_FOR_CONTEXT.has(prevLower) ||
        prevLower === 'ъ' ||
        prevLower === 'ь' ||
        prev === "'";
      if (ch === 'Е') {
        out += useYe ? (allCapsNext ? 'YE' : 'Ye') : 'E';
      } else {
        out += useYe ? 'ye' : 'e';
      }
      continue;
    }

    if (ch === 'Ц' || ch === 'ц') {
      const afterVowel = ALL_VOWELS_FOR_CONTEXT.has(prevLower) && !CYRILLIC_VOWELS.has('ц');
      if (ch === 'Ц') {
        out += afterVowel ? (allCapsNext ? 'TS' : 'Ts') : 'S';
      } else {
        out += afterVowel ? 'ts' : 's';
      }
      continue;
    }

    out += singleMap[ch] ?? ch;
  }

  return out;
}

/**
 * Detects Excel/Word summary/footer rows such as "Jami o'quvchilar", "Jami", "Itogo", "Vsego"
 */
export const SUMMARY_ROW_REGEX = /^(?:jami(?:\s+o['`’ʻ]?quvchilar)?|o['`’ʻ]?quvchilar\s+soni|hammasi|barchasi|itogo|vsego|sinf\s+bo['`’ʻ]?yicha|жами(?:\s+ўқувчилар)?|итого|всего)$/i;

/**
 * Normalizes Uzbek and Cyrillic names into clean Latin Title Case
 * e.g. "ABDURASULOV FAYZULLOH ABDURAHIM O'G'LI" -> "Abdurasulov Fayzulloh Abdurahim o'g'li"
 * e.g. "ЎКТАМОВА БАХТИЁРХОН ХАТАМОВНА" -> "O'ktamova Baxtiyorxon Xatamovna"
 */
export function formatUzbekName(name: string): string {
  if (!name) return '';
  const clean = transliterateCyrillicToLatin(normalizeUzbekApostrophes(name));
  if (SUMMARY_ROW_REGEX.test(clean.trim())) return '';
  const words = clean.trim().split(/\s+/);
  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      // Handle Uzbek patronymics: o'g'li, qizi, ogli, ugli
      if ((lower === "o'g'li" || lower === "ogli" || lower === "ugli") && idx > 1) {
        return "o'g'li";
      }
      if ((lower === "qizi" || lower === "kizi") && idx > 1) {
        return "qizi";
      }
      // Preserve apostrophes inside names e.g. G'ayrat, O'rmonjon, Ra'no
      if (/^[go]'/i.test(word)) {
        return word.charAt(0).toUpperCase() + "'" + word.slice(2).toLowerCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

/**
 * Converts an Excel serial date number (e.g. 40250 or "39553") into DD.MM.YYYY string
 */
export function parseExcelSerialDate(val: any): string {
  let num: number | null = null;
  if (typeof val === 'number') {
    num = val;
  } else if (typeof val === 'string' && /^\s*\d{5}\s*$/.test(val)) {
    num = parseInt(val.trim(), 10);
  }

  if (num && num > 20000 && num < 60000) {
    try {
      const utcDays = Math.floor(num - 25569);
      const utcValue = utcDays * 86400;
      const dateInfo = new Date(utcValue * 1000);
      const day = String(dateInfo.getUTCDate()).padStart(2, '0');
      const month = String(dateInfo.getUTCMonth() + 1).padStart(2, '0');
      const year = dateInfo.getUTCFullYear();
      return `${day}.${month}.${year}`;
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Extracts and standardizes birth dates (DD.MM.YYYY)
 */
export function extractBirthDate(text: string): { birthDate: string; remainder: string } {
  if (!text) return { birthDate: '', remainder: '' };

  let remainder = text;
  let birthDate = '';

  // 1. Spaced or standard numeric formats: DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY (e.g. "15 . 04 . 2008", "15.04.2008.", "15.04.2008 y.")
  const dmyMatch = text.match(/\b([0-3]?\d)\s*[\.\/\-]\s*([0-1]?\d)\s*[\.\/\-]\s*(\d{2,4})\b/);
  if (dmyMatch) {
    const dVal = parseInt(dmyMatch[1], 10);
    const mVal = parseInt(dmyMatch[2], 10);
    let year = dmyMatch[3];
    if (year.length === 2) {
      year = parseInt(year, 10) > 30 ? `19${year}` : `20${year}`;
    }
    const yVal = parseInt(year, 10);

    if (mVal >= 1 && mVal <= 12 && dVal >= 1 && dVal <= 31 && yVal >= 1960 && yVal <= 2026) {
      const day = String(dVal).padStart(2, '0');
      const month = String(mVal).padStart(2, '0');
      birthDate = `${day}.${month}.${year}`;
      remainder = remainder.replace(dmyMatch[0], ' ');
      return { birthDate, remainder: cleanWhitespace(remainder) };
    }
  }

  // 2. ISO format: YYYY-MM-DD or YYYY.MM.DD
  const ymdMatch = text.match(/\b(\d{4})\s*[\.\/\-]\s*([0-1]?\d)\s*[\.\/\-]\s*([0-3]?\d)\b/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const mVal = parseInt(ymdMatch[2], 10);
    const dVal = parseInt(ymdMatch[3], 10);
    const yVal = parseInt(year, 10);

    if (mVal >= 1 && mVal <= 12 && dVal >= 1 && dVal <= 31 && yVal >= 1960 && yVal <= 2026) {
      const day = String(dVal).padStart(2, '0');
      const month = String(mVal).padStart(2, '0');
      birthDate = `${day}.${month}.${year}`;
      remainder = remainder.replace(ymdMatch[0], ' ');
      return { birthDate, remainder: cleanWhitespace(remainder) };
    }
  }

  // 3. Uzbek text month format: "15-may 2009", "15 may 2009-yil", "15-май 2008"
  const textMonthRegex = /\b([0-3]?\d)\s*[-_ ]?\s*(yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|oktabr|noyabr|dekabr|январ|феврал|март|апрел|май|июн|июл|август|сентабр|октябр|ноябр|декабр)\s*[-_ ,]?\s*(\d{4})(?:\s*[-_]?\s*yil|\s*[-_]?\s*й\.?)?\b/i;
  const tmMatch = text.match(textMonthRegex);
  if (tmMatch) {
    const dVal = parseInt(tmMatch[1], 10);
    const monthMap: Record<string, string> = {
      yanvar: '01', fevral: '02', mart: '03', aprel: '04', may: '05', iyun: '06',
      iyul: '07', avgust: '08', sentabr: '09', oktabr: '10', noyabr: '11', dekabr: '12',
      январ: '01', феврал: '02', март: '03', апрел: '04', май: '05', июн: '06',
      июл: '07', август: '08', сентабр: '09', октябр: '10', ноябр: '11', декабр: '12',
    };
    const month = monthMap[tmMatch[2].toLowerCase()] || '01';
    const year = tmMatch[3];
    if (dVal >= 1 && dVal <= 31) {
      const day = String(dVal).padStart(2, '0');
      birthDate = `${day}.${month}.${year}`;
      remainder = remainder.replace(tmMatch[0], ' ');
      return { birthDate, remainder: cleanWhitespace(remainder) };
    }
  }

  // 4. Excel serial date if standalone
  const serialDate = parseExcelSerialDate(text);
  if (serialDate) {
    return { birthDate: serialDate, remainder: '' };
  }

  return { birthDate: '', remainder: cleanWhitespace(remainder) };
}

/**
 * Extracts and standardizes Passport, ID card, PINFL, or Birth Certificate (Metrika)
 * Supports both Latin and Cyrillic series letters, Roman and Arabic numbers (1-TN, I-TN, 1-ТН, 1-ТШ, 1-БХ, etc.).
 * Examples:
 * - Metrika: "I-TN 1234567", "1-TN 1234567", "II-FR 765432", "1-ФР 0585496", "TN 1234567", "1-ТШ 1234567"
 * - Passport: "AA 1234567", "АА 1234567", "AB 7654321", "ФА 1234567", "AA1234567"
 * - PINFL: "52301055550012" (14 digits)
 */
export function extractPassportOrId(text: string): { passportOrId: string; remainder: string } {
  if (!text) return { passportOrId: '', remainder: '' };

  let remainder = text;
  const normalized = normalizePassportLetters(text);

  // 1. Birth certificate with Roman or Arabic prefix (1-TN, I-TN, 1-FR, 1-ТН, 1-ТШ, II-TO)
  const metrikaPrefixRegex = /\b((?:I{1,3}|IV|V|VI|[1-3])\s*[-_/\s]?\s*[A-Z]{2,4}\s*(?:№|no\.?|#)?\s*\d{5,8})\b/i;
  const mMatch = normalized.match(metrikaPrefixRegex);
  if (mMatch) {
    const rawMatch = mMatch[1];
    const parts = rawMatch.match(/^([IVX1-3]+)[-_/\s]*([A-Z]{2,4})[-_/\s]*(?:№|no\.?|#)?[-_/\s]*(\d{5,8})$/i);
    let cleanId = rawMatch.toUpperCase().replace(/\s+/g, ' ');
    if (parts) {
      let rom = parts[1].toUpperCase()
        .replace(/^1$/, 'I')
        .replace(/^2$/, 'II')
        .replace(/^3$/, 'III');
      cleanId = `${rom}-${parts[2].toUpperCase()} ${parts[3]}`;
    }
    const origSlice = text.slice(mMatch.index || 0, (mMatch.index || 0) + mMatch[0].length);
    remainder = remainder.replace(origSlice, ' ');
    return { passportOrId: cleanId, remainder: cleanWhitespace(remainder) };
  }

  // 2. Metrika series without prefix: TN, TSH, FR, AN, NM, SM, BX, BH, QSH, KSH, SR, JZ, NV, XR, QR, DZ, BG, TO, QD, TM, SV
  const metrikaRegionalRegex = /\b(TN|TSH|FR|AN|NM|SM|BX|BH|QSH|KSH|SR|JZ|NV|XR|QR|DZ|BG|TO|QD|TM|SV)\s*(?:№|no\.?|#)?\s*(\d{6,8})\b/i;
  const regMatch = normalized.match(metrikaRegionalRegex);
  if (regMatch) {
    const cleanId = `I-${regMatch[1].toUpperCase()} ${regMatch[2]}`;
    const origSlice = text.slice(regMatch.index || 0, (regMatch.index || 0) + regMatch[0].length);
    remainder = remainder.replace(origSlice, ' ');
    return { passportOrId: cleanId, remainder: cleanWhitespace(remainder) };
  }

  // 3. Biometric Passport / ID card: 2 letters + 7 digits (AA 1234567 or AA1234567)
  const passRegex = /\b([A-Z]{2})\s*[-_/\s]?\s*(\d{7})\b/i;
  const pMatch = normalized.match(passRegex);
  if (pMatch) {
    const cleanId = `${pMatch[1].toUpperCase()} ${pMatch[2]}`;
    const origSlice = text.slice(pMatch.index || 0, (pMatch.index || 0) + pMatch[0].length);
    remainder = remainder.replace(origSlice, ' ');
    return { passportOrId: cleanId, remainder: cleanWhitespace(remainder) };
  }

  // 4. JSHSHIR / PINFL: exactly 14 digits (with optional spaces between groups)
  const pinflRegex = /\b([1-6]\s*\d{3}\s*\d{4}\s*\d{4}\s*\d{2}|\b[1-6]\d{13})\b/;
  const pinflMatch = text.match(pinflRegex);
  if (pinflMatch) {
    const cleanId = pinflMatch[1].replace(/\s+/g, '');
    remainder = remainder.replace(pinflMatch[0], ' ');
    return { passportOrId: cleanId, remainder: cleanWhitespace(remainder) };
  }

  // 5. Standalone document number after "№" or "No"
  const docNumMatch = text.match(/\b(?:№|no\.?|#)\s*(\d{6,8})\b/i);
  if (docNumMatch) {
    remainder = remainder.replace(docNumMatch[0], ' ');
    return { passportOrId: docNumMatch[1], remainder: cleanWhitespace(remainder) };
  }

  return { passportOrId: '', remainder: cleanWhitespace(remainder) };
}

/**
 * Cleans name string by safely removing:
 * - Leading table row numbers ("1.", "2)", "03 - ")
 * - Phone numbers (+998...)
 * - Explicit address clauses
 * - Document/school indicator keywords
 * Preserves authentic Uzbek names (including Qo'chqor, Shamsiyev, To'xtasinov, etc.)
 * Trims cleanly at patronymic ("o'g'li", "qizi", "-ovich", "-ovna")
 */
export function cleanFullName(rawName: string): string {
  if (!rawName) return '';

  let str = transliterateCyrillicToLatin(normalizeUzbekApostrophes(rawName.trim()));

  // 1. Remove leading row indices: "1.", "2)", "3 - ", "1:"
  str = str.replace(/^\s*\d+[\.\)\-\:\s]+/, '');

  // Reject summary/total rows immediately (e.g. "Jami o'quvchilar", "Jami", "Itogo")
  if (SUMMARY_ROW_REGEX.test(str.trim())) return '';

  // 2. Remove phone numbers (+998 or 9 digits)
  str = str.replace(/(?:\+?998[\s\-]?)?(?:\(?\d{2}\)?[\s\-]?)?\d{3}[\s\-]?\d{2}[\s\-]?\d{2}/g, ' ');
  str = str.replace(/\+?998\d{9}/g, ' ');
  str = str.replace(/\b\d{9}\b/g, ' ');

  // 3. Remove passports or IDs if leaked in name string
  str = str.replace(/\b(?:I{1,3}|IV|V|[1-3])\s*[-_/\s]?\s*[A-Za-z\u0400-\u04FF]{2,4}\s*(?:№|no\.?|#)?\s*\d{5,8}\b/gi, ' ');
  str = str.replace(/\b[A-Za-z\u0400-\u04FF]{2}\s*[-_/\s]?\s*\d{7}\b/g, ' ');
  str = str.replace(/\b\d{14}\b/g, ' ');

  // 4. Remove dates if leaked
  str = str.replace(/\b\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{2,4}\b/g, ' ');

  // 5. Remove known address clauses safely (do NOT use broad .*$ that deletes names!)
  str = str.replace(/\b(?:toshkent|samarqand|farg['`’]ona|andijon|namangan|buxoro|xorazm|qashqadaryo|surxondaryo|jizzax|sirdaryo|navoiy|qoraqalpog['`’]iston)\s+(?:viloyat[ia]?|shahar|shahri)?\b/gi, ' ');
  str = str.replace(/\b(?:viloyat[ia]|tuman[ia]|shahri|qishlog['`’]i|mahallas[ia]|mfy|qfy|ko['`’]chasi|xonadon|kvartira)\b/gi, ' ');

  // 6. Remove gender tokens
  str = str.replace(/\b(erkak|ayol|o'g'il bola|qiz bola|o'g'il|qiz|jinsi|yerkak)\b/gi, ' ');

  // 7. Remove school / class indicators
  str = str.replace(/\b\d{1,2}\s*[-_]?\s*[A-Za-z\u0400-\u04FF]\s*(?:sinf|sinfi)?\b/gi, ' ');
  str = str.replace(/\b(?:maktab|maktabi|umumta'lim|litsey|kollej)\b/gi, ' ');

  // 8. Remove document labels
  str = str.replace(/\b(?:pasport|metrika|guvohnoma|hujjat|seriya|raqami|jshshir|pinfl)\b/gi, ' ');

  // 9. Remove noise symbols
  str = str.replace(/[\|\;\,]/g, ' ');

  // Split into words and only keep valid name words
  const rawWords = str
    .split(/\s+/)
    .map(w => w.replace(/^[^a-zA-Z'-]+|[^a-zA-Z'-]+$/g, ''))
    .filter(w => w.length > 0 && /^[a-zA-Z'-]+$/.test(w));

  if (rawWords.length < 2) return '';

  // In Uzbek names, stop at the patronymic ("o'g'li", "qizi", "-ovich", "-ovna")
  let nameWords = rawWords.slice(0, 5);
  let hasPatronymic = false;
  for (let i = 1; i < nameWords.length; i++) {
    const w = nameWords[i].toLowerCase();
    if (w === "o'g'li" || w === "qizi" || w === "ogli" || w === "ugli" || w === "kizi" || w === "ўғли" || w === "қизи" || w === "угли" || w === "кизи") {
      nameWords = nameWords.slice(0, i + 1);
      hasPatronymic = true;
      break;
    }
    if (/(?:ovich|ovna|yevich|yevna|ович|овна|евич|евна)$/i.test(w)) {
      nameWords = nameWords.slice(0, i + 1);
      hasPatronymic = true;
      break;
    }
  }

  // If no patronymic marker was detected, a standard Uzbek full name is at most 3 words (Familiya, Ism, Sharif)
  if (!hasPatronymic && nameWords.length > 3) {
    nameWords = nameWords.slice(0, 3);
  }

  if (nameWords.length < 2) return '';

  return formatUzbekName(nameWords.join(' '));
}

function cleanWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Parses a single text line into student info
 */
export function parseSingleStudentLine(line: string): ParsedStudentPreview | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length < 3) return null;

  // Skip table header and summary lines (Latin or Cyrillic)
  const trimmedLatin = transliterateCyrillicToLatin(trimmed);
  if (/^(№|t\/r|tartib|f\.i\.sh|fio|familiya|ism|sharif|o'quvchi|sinf|pasport|metrika|hujjat|tug'ilgan|sana|jinsi|manzil|telefon)/i.test(trimmedLatin)) {
    return null;
  }
  if (SUMMARY_ROW_REGEX.test(trimmedLatin)) {
    return null;
  }

  // If line contains multiple cells separated by tab, semicolon, comma, or pipe
  let parts: string[] = [];
  if (trimmed.includes('\t')) {
    parts = trimmed.split('\t').map(p => p.trim());
  } else if (trimmed.includes('|') && trimmed.split('|').length >= 3) {
    parts = trimmed.split('|').map(p => p.trim()).filter(Boolean);
  } else if (trimmed.includes(';') && trimmed.split(';').length >= 3) {
    parts = trimmed.split(';').map(p => p.trim());
  } else if (trimmed.includes(',') && trimmed.split(',').length >= 3) {
    parts = trimmed.split(',').map(p => p.trim());
  }

  if (parts.length >= 2) {
    let birthCandidate = '';
    let passCandidate = '';
    const consumedIndices = new Set<number>();

    // 1. Check adjacent cells for series + document number (e.g. "I-FR" in one cell, "0682635" in next)
    for (let i = 0; i < parts.length - 1; i++) {
      if (!passCandidate && !consumedIndices.has(i) && !consumedIndices.has(i + 1)) {
        const combined = `${parts[i]} ${parts[i + 1]}`.trim();
        const { passportOrId } = extractPassportOrId(combined);
        if (passportOrId) {
          passCandidate = passportOrId;
          consumedIndices.add(i);
          consumedIndices.add(i + 1);
          break;
        }
      }
    }

    // 2. Scan cells for date and standalone passport
    parts.forEach((part, idx) => {
      if (!part || consumedIndices.has(idx)) return;

      // Check date
      if (!birthCandidate) {
        const { birthDate } = extractBirthDate(part);
        if (birthDate) {
          birthCandidate = birthDate;
          consumedIndices.add(idx);
          return;
        }
      }

      // Check passport / metrika
      if (!passCandidate) {
        const { passportOrId } = extractPassportOrId(part);
        if (passportOrId) {
          passCandidate = passportOrId;
          consumedIndices.add(idx);
          return;
        }
      }
    });

    // 3. Collect remaining candidate name parts
    const eligibleCells: string[] = [];
    parts.forEach((part, idx) => {
      if (!part || consumedIndices.has(idx)) return;

      // Skip row numbers ("1", "24", "10.")
      if (/^\s*\d{1,3}[\.\)\-]?\s*$/.test(part)) return;

      // Skip gender words
      if (/^(erkak|ayol|o'g'il\s*bola|qiz\s*bola|o'g'il|qiz|jinsi|еркак|аёл|ўғил|қиз|жинси|[emжм])$/i.test(part)) return;

      // Skip parent indicators
      if (/\b(?:ota-onasi|otasi|onasi|vasiy|родител)\b/i.test(part)) return;

      // Skip phones or addresses
      if (/\b(?:viloyat|tuman|shahar|qishloq|mahalla|ko'cha|uy|xonadon|\+?998|вилоят|туман|шаҳар|маҳалла|кўча)\b/i.test(part)) return;

      // Skip document labels
      if (/^(pasport|metrika|guvohnoma|hujjat|seriya|raqam|паспорт|метрика|гувоҳнома|ҳужжат)$/i.test(part)) return;

      eligibleCells.push(part);
    });

    // If the first eligible cell already has a full name (>= 2 words), use it directly!
    // Do NOT concatenate parent or address cells that might follow.
    if (eligibleCells.length > 0) {
      const firstCellCleaned = cleanFullName(eligibleCells[0]);
      if (firstCellCleaned && firstCellCleaned.split(/\s+/).length >= 2) {
        return {
          fullName: firstCellCleaned,
          birthDate: birthCandidate,
          passportOrId: passCandidate,
        };
      }

      // Otherwise combine up to 3 separate cells (Familiya, Ism, Sharif)
      const combinedCandidate = cleanFullName(eligibleCells.slice(0, 3).join(' '));
      if (combinedCandidate && combinedCandidate.split(/\s+/).length >= 2) {
        return {
          fullName: combinedCandidate,
          birthDate: birthCandidate,
          passportOrId: passCandidate,
        };
      }
    }
  }

  // Fallback: Line-wide extraction
  // Only strip leading row index if followed by a letter (start of name)
  let workingText = trimmed.replace(/^\s*\d{1,3}[\.\)\-\:\s]+\s*(?=[A-Za-z\u0400-\u04FF])/, '');

  // 1. Extract birth date
  const dateRes = extractBirthDate(workingText);
  const birthDate = dateRes.birthDate;
  workingText = dateRes.remainder;

  // 2. Extract passport / metrika
  const passRes = extractPassportOrId(workingText);
  const passportOrId = passRes.passportOrId;
  workingText = passRes.remainder;

  // 3. Extract and clean full name
  const fullName = cleanFullName(workingText);

  if (fullName && fullName.split(/\s+/).length >= 2) {
    return {
      fullName,
      birthDate,
      passportOrId,
    };
  }

  return null;
}

/**
 * Main parser for multi-line text (from Word, text files, clipboard, CSV)
 */
export function parseStudentsFromText(rawText: string): ParsedStudentPreview[] {
  if (!rawText) return [];
  const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const results: ParsedStudentPreview[] = [];

  for (const line of lines) {
    const student = parseSingleStudentLine(line);
    if (student) {
      results.push(student);
    }
  }

  return results;
}
