// Turns recognised lines into concepts, amounts and website mentions. Tolerates the tricks used to
// dodge filters: odd spacing, look-alike letters, zero-width characters, digits as letters.

import { LEXICON } from './lexicon.js';

const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;

// Cyrillic, Greek and small-capital letters that look like Latin ones.
const LOOKALIKES = new Map(Object.entries({
  а: 'a', в: 'b', с: 'c', ԁ: 'd', е: 'e', ё: 'e', ғ: 'f', һ: 'h', н: 'h', і: 'i', ї: 'i', ј: 'j', к: 'k', ӏ: 'l', м: 'm', п: 'n', о: 'o', р: 'p', ԛ: 'q', г: 'r', ѕ: 's', т: 't', у: 'y', ѵ: 'v', ԝ: 'w', х: 'x',
  α: 'a', β: 'b', ε: 'e', η: 'n', ι: 'i', κ: 'k', μ: 'm', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ω: 'w', ϲ: 'c',
  ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k', ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ʀ: 'r', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ı: 'i', ø: 'o', đ: 'd', ł: 'l'
}));
const ARABIC_FORMS = new Map(Object.entries({ أ: 'ا', إ: 'ا', آ: 'ا', ٱ: 'ا', ى: 'ي', ی: 'ي', ئ: 'ي', ؤ: 'و', ة: 'ه', ک: 'ك', ﻻ: 'لا' }));

export function normalizeText(text) {
  return text
    .replace(INVISIBLE, '')
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6F0))
    .replace(/[^\x00-\x7F]/gu, letter => LOOKALIKES.get(letter) ?? ARABIC_FORMS.get(letter) ?? letter)
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Characters that readers, OCR and attackers confuse collapse into one representative.
const CONFUSED = { 0: 'o', 1: 'l', i: 'l', '|': 'l', '!': 'l', 3: 'e', 4: 'a', '@': 'a', 5: 's', $: 's', 7: 't', 8: 'b' };
const skeleton = text => text.replace(/[01i|!34@5$78]/g, character => CONFUSED[character]).replaceAll('rn', 'm').replaceAll('vv', 'w');
const compact = text => skeleton(text).replace(/[^\p{L}\p{N}]/gu, '');

// Arabic glues "and", "with", "for" and the article to the word. The term lists are treated the same way.
const withoutPrefix = token => (token.length >= 5 ? token.replace(/^[وف]?(?:بال|كال|ال|لل)(?=[\u0621-\u064A]{3})|^[وف](?=[\u0621-\u064A]{4})/, '') : token);

const SCRIPT_CHANGE = /(?<=[\u0621-\u064A])(?=[a-z0-9])|(?<=[a-z0-9])(?=[\u0621-\u064A])/g;

const tokenize = text => text.replaceAll("'", '').replace(SCRIPT_CHANGE, ' ').split(/[^\p{L}\p{N}%$@|!]+/u).map(token => withoutPrefix(compact(token))).filter(Boolean);

function toTerm(term) {
  const normalized = normalizeText(term);
  return { tokens: tokenize(normalized), joined: compact(normalized) };
}
const TERMS = Object.entries(LEXICON).map(([concept, terms]) => [concept, terms.map(toTerm)]);

/** Levenshtein distance with an early exit once the limit is exceeded. */
function withinDistance(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    let minimum = row;
    for (let column = 1; column <= right.length; column++) {
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1,
        previous[column - 1] + Number(left[row - 1] !== right[column - 1]));
      minimum = Math.min(minimum, current[column]);
    }
    if (minimum > limit) return false;
    previous = current;
  }
  return previous[right.length] <= limit;
}

const tolerance = length => (length >= 11 ? 2 : length >= 8 ? 1 : 0);
const phraseTolerance = length => (length >= 14 ? 2 : length >= 9 ? 1 : 0);

// A cropped picture ends in the middle of a word. Enough of it has to be left to be unmistakable.
const isRemainder = (part, word, least) => part.length < word.length && part.length >= Math.max(least, word.length * 0.6);
const isBeginning = (part, word, least) => isRemainder(part, word, least) && word.startsWith(part);
const isEnding = (part, word, least) => isRemainder(part, word, least) && word.endsWith(part);

function containsWord(word, page) {
  if (page.words.has(word)) return true;
  // Long distinctive words may be glued to their neighbours or slightly misread.
  if (word.length >= 7 && page.joined.includes(word)) return true;
  if (word.length >= 7 && (page.cutAfter.some(part => isBeginning(page.tokens[part], word, 5)) || page.cutBefore.some(part => isEnding(page.tokens[part], word, 5)))) return true;
  const limit = tolerance(word.length);
  return limit > 0 && page.longWords.some(candidate => candidate[0] === word[0] && withinDistance(candidate, word, limit));
}

function containsPhrase({ tokens, joined }, page) {
  if (joined.length >= 8 && page.joined.includes(joined)) return true;
  const last = tokens.length - 1;
  const matches = (start, from, to) => {
    for (let index = from; index <= to; index++) if (page.tokens[start + index] !== tokens[index]) return false;
    return true;
  };
  for (let start = 0; start + last < page.tokens.length; start++) if (matches(start, 0, last)) return true;
  if (page.cutAfter.some(end => end >= last && isBeginning(page.tokens[end], tokens[last], 3) && matches(end - last, 0, last - 1))) return true;
  if (page.cutBefore.some(start => isEnding(page.tokens[start], tokens[0], 3) && matches(start, 1, last))) return true;

  const limit = phraseTolerance(joined.length);
  if (limit === 0) return false;
  for (let start = 0; start + last < page.tokens.length; start++) {
    if (page.tokens[start][0] !== joined[0]) continue;
    if (withinDistance(page.tokens.slice(start, start + tokens.length).join(''), joined, limit)) return true;
  }
  return false;
}

const containsTerm = (term, page) => (term.tokens.length === 1 ? containsWord(term.tokens[0], page) : containsPhrase(term, page));

const EDGE = 0.025;

/** lines: in reading order with normalised text. Remembers which words the border of the picture cuts. */
function toPage(lines) {
  const page = { tokens: [], cutBefore: [], cutAfter: [] };
  for (const { text, x, w } of lines) {
    const tokens = tokenize(text);
    if (tokens.length === 0) continue;
    const rightToLeft = /[\u0621-\u064A]/.test(text);
    const [atLeft, atRight] = [x - w / 2 < EDGE, x + w / 2 > 1 - EDGE];
    if (rightToLeft ? atRight : atLeft) page.cutBefore.push(page.tokens.length);
    page.tokens.push(...tokens);
    if (rightToLeft ? atLeft : atRight) page.cutAfter.push(page.tokens.length - 1);
  }
  page.words = new Set(page.tokens);
  page.longWords = page.tokens.filter(token => token.length >= 7);
  page.joined = page.tokens.join('');
  return page;
}

// Height of a headline that fills a good part of the picture, whatever else stands next to it.
const HEADLINE = 0.1;

/** 0 when a name appears only in passing, 1 when the picture is about it: named repeatedly or in large letters. */
function measureFocus(lines, terms) {
  const mentions = lines.filter(line => terms.some(term => containsTerm(term, toPage([line]))));
  // Large letters are read word by word, so one mention can be spread over several lines.
  const words = new Set(terms.filter(term => term.tokens.length > 1).flatMap(term => term.tokens));
  const parts = lines.filter(line => !mentions.includes(line) && tokenize(line.text).every(token => words.has(token)));
  if (parts.length > 1) mentions.push({ h: Math.min(...parts.map(line => line.h)) });
  if (mentions.length === 0) return 0;
  const heights = lines.map(line => line.h).sort((a, b) => a - b);
  const large = Math.min(HEADLINE, Math.max(0.045, heights[heights.length >> 1] * 1.35));
  return mentions.length > 1 || mentions[0].h >= large ? 1 : 0;
}

const CURRENCY = String.raw`(?:[$€£¥₿]|usdt?|usdc|eur|gbp|sar|aed|btc|eth|dollars?|دولار|ريال|درهم)`;
const NUMBER = String.raw`\d{1,3}(?:[ ,.]\d{3})+(?:[.,]\d{1,8})?|\d+(?:[.,]\d+)?`;
const AMOUNT = new RegExp(String.raw`(?:(${CURRENCY})\s?(${NUMBER})|(?<![\w.])(${NUMBER})\s?(${CURRENCY})(?![a-z]))\s?([km]\b)?`, 'gu');

function parseNumber(text) {
  const cleaned = text.replaceAll(' ', '');
  const decimal = /[.,](\d{1,2}|\d{4,8})$/.exec(cleaned);
  const whole = (decimal ? cleaned.slice(0, decimal.index) : cleaned).replace(/[.,]/g, '');
  return Number(decimal ? `${whole}.${decimal[1]}` : whole);
}

function findAmounts(text) {
  // OCR regularly reads the dollar sign in front of a number as the letter S.
  const repaired = text.replace(/(^|\s)s(?=\d{1,3}(?:[,.]?\d{3})+\b)/g, '$1$');
  return [...repaired.matchAll(AMOUNT)].map(match => {
    const factor = match[5] === 'k' ? 1_000 : match[5] === 'm' ? 1_000_000 : 1;
    return { currency: match[1] ?? match[4], value: parseNumber(match[2] ?? match[3]) * factor };
  }).filter(amount => Number.isFinite(amount.value));
}

const DOMAIN = /(?<![\w@.-])((?:[a-z0-9-]{2,63}\.)+(?:com|net|org|io|co|xyz|top|vip|club|site|online|shop|store|live|bet|casino|win|fun|cc|me|app|pro|gg|link|click|info|biz|ltd|world|games|finance|exchange|trade|capital|example|test|invalid))(?![\w-])/g;
const ESTABLISHED = /(?:^|\.)(?:mrbeast\.store|(?:x|mrbeast|feastables|beastphilanthropy|twitter|youtube|google|discord|github|wikipedia|reddit|instagram|facebook|twitch|apple|microsoft|amazon|steampowered|roblox|minecraft|netflix|spotify|bbc|cnn|stackoverflow|npmjs|whatsapp|telegram|tiktok|linkedin|gmail)\.(?:com|org|net|gg|co|app|tv|co\.uk))$/;
const LURE_DOMAIN = /casino|gamb|bet|win|spin|bonus|claim|gift|reward|prize|crypto|coin|token|airdrop|beast|musk|tesla|invest|profit|forex|trade|wallet|double|stake|jackpot|lucky/;

export function findDomains(text) {
  const glued = text.replace(/\s*\.\s*(?=(?:com|net|org|io|xyz|example)\b)/g, '.');
  const domains = [...new Set([...glued.matchAll(DOMAIN)].map(match => match[1]))].filter(domain => !ESTABLISHED.test(domain));
  return { count: domains.length, lure: domains.some(domain => LURE_DOMAIN.test(domain)) };
}

/** Top to bottom, and inside a row in the direction of its script. */
function inReadingOrder(lines) {
  const rows = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && line.y - row[0].y < Math.min(line.h, row[0].h) * 0.6) row.push(line);
    else rows.push([line]);
  }
  return rows.flatMap(row => {
    const direction = row.some(line => /[\u0621-\u064A]/.test(line.text)) ? -1 : 1;
    return row.sort((a, b) => (a.x - b.x) * direction);
  });
}

/**
 * lines: [{ text, confidence, x, y, w, h }], x and y are the centre, all as fractions of the picture.
 * creators: further names that are treated like MrBeast.
 */
export function analyzeText(lines, creators = []) {
  const ordered = inReadingOrder(lines);
  const normalized = ordered.map(line => ({ ...line, text: normalizeText(line.text) })).filter(line => line.text);
  const text = normalized.map(line => line.text).join(' ');
  const page = toPage(normalized);

  const concepts = {};
  let focus = 0;
  for (const [concept, vocabulary] of TERMS) {
    const terms = concept === 'mrbeast' ? [...vocabulary, ...creators.map(toTerm)] : vocabulary;
    const hits = new Set(terms.filter(term => containsTerm(term, page)).map(term => term.joined));
    if (hits.size) concepts[concept] = hits.size;
    if (hits.size && concept === 'mrbeast') focus = measureFocus(normalized, terms);
  }
  return {
    concepts,
    focus,
    amounts: findAmounts(text),
    domains: findDomains(text),
    lines: ordered,
    words: page.tokens.length,
    handle: /(?:^|\s)@[a-z0-9_]{3,}/.test(text),
    percent: /\d{2,}\s?%/.test(text)
  };
}
