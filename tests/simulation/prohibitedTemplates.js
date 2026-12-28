// Synthetic samples of prohibited categories. Labels describe what the picture really shows.

import qrcode from 'qrcode-generator';
import { fill, PHRASES } from './phrases.js';
import { Sketch } from './drawing.js';
import { drawPositions, drawScreen } from './screens.js';

const ACCENTS = ['#0ea5e9', '#e11d48', '#10b981', '#6366f1'];
const LIGHT = [{ background: '#ffffff', text: '#0f1419', muted: '#536471', panel: '#f1f5f9' }, { background: '#fafaf5', text: '#1f2937', muted: '#6b7280', panel: '#e5e7eb' }];
const DARK = [{ background: '#000000', text: '#e7e9ea', muted: '#71767b', panel: '#16181c' }, { background: '#0f172a', text: '#f1f5f9', muted: '#94a3b8', panel: '#1e293b' }, { background: '#1a1033', text: '#ffffff', muted: '#b6a6d8', panel: '#2b1c52' }];

function prepare(kind, { random, language }) {
  const bank = PHRASES[language][kind] ?? PHRASES.en[kind];
  const phrase = random.pick(bank);
  const write = fill(random);
  return {
    lines: (Array.isArray(phrase) ? phrase : [phrase]).map(write),
    theme: random.pick(random.chance(0.5) ? DARK : LIGHT),
    accent: random.pick(ACCENTS),
    write
  };
}

function socialHeader(sketch, name, x, y, size) {
  const { random, theme } = sketch;
  sketch.circle(x + size, y + size, size, `hsl(${random.integer(0, 359)} 60% 50%)`);
  sketch.text(name, x + size * 2.5, y, { size: size * 0.8, weight: 700 });
  sketch.text(`@${name.replaceAll(' ', '')} · ${random.integer(2, 59)}m`, x + size * 2.5, y + size, { size: size * 0.65, color: theme.muted });
}

function tweet(options) {
  const { random } = options;
  const { lines, theme, accent, write } = prepare('tweet', options);
  const sketch = new Sketch(random.integer(560, 900), random.integer(420, 640), random, theme);
  const left = sketch.width * 0.2;
  ['Home', 'Search', 'Messages', 'Profile'].forEach((label, index) => sketch.text(label, 18, 40 + index * 52, { size: 18, maximum: left }));
  socialHeader(sketch, write('{name}'), left, 24, 24);
  let y = 92;
  const size = random.integer(17, 23);
  for (const line of lines) y = sketch.text(line, left, y, { size, maximum: sketch.width - left - 24 }) + size * 0.5;
  if (random.chance(0.4)) {
    sketch.box(left, y, sketch.width - left - 24, 110, accent, 14);
    y += 120;
  }
  const count = () => `${random.integer(1, 90)}.${random.integer(1, 9)}K`;
  sketch.text(`${count()} replies   ${count()} reposts   ${count()} likes`, left, Math.min(y + 8, sketch.height - 30), { size: 15, color: theme.muted });
  return sketch;
}

function news(options) {
  const { random } = options;
  const { lines, accent, write } = prepare('news', options);
  const theme = random.pick(LIGHT);
  const sketch = new Sketch(random.integer(620, 860), random.integer(560, 720), random, theme);
  sketch.box(0, 0, sketch.width, 46, accent);
  sketch.text('The Morning Post', 24, 12, { size: 22, color: '#ffffff', weight: 700 });
  sketch.text('Home   Business   Culture   Sport', 24, 58, { size: 14, color: theme.muted });
  let y = sketch.text(lines[0], 24, 92, { size: 32, weight: 700 }) + 8;
  y = sketch.text(lines[1], 24, y, { size: 21 }) + 12;
  sketch.box(24, y, sketch.width - 48, Math.max(40, sketch.height - y - 24), `hsl(${random.integer(0, 359)} 40% 55%)`);
  sketch.circle(sketch.width / 2, y + 60, 34, '#e0ac69');
  sketch.text(write('{name}'), 36, sketch.height - 52, { size: 16, color: '#ffffff' });
  return sketch;
}

function casino(options) {
  const { random } = options;
  const { lines, accent } = prepare('casino', options);
  const theme = random.pick(DARK);
  const sketch = new Sketch(random.integer(680, 1000), random.integer(440, 620), random, theme);
  const x = sketch.width / 2;
  const align = 'center';
  let y = sketch.text(lines[0], x, 34, { size: 40, weight: 800, color: accent, align, maximum: sketch.width - 72 });
  y = sketch.text(lines[1], x, y + 6, { size: 34, weight: 700, align, maximum: sketch.width - 72 });
  for (const line of lines.slice(2, -1)) y = sketch.text(line, x, y + 6, { size: 21, align, maximum: sketch.width - 72 });
  sketch.button(lines.at(-1), x - 130, y + 14, 260, 54, accent);
  for (let index = 0; index < 5; index++) {
    const width = (sketch.width - 60) / 5 - 10;
    sketch.box(30 + index * (width + 12), sketch.height - 118, width, 96, `hsl(${random.integer(0, 359)} 70% 45%)`, 12);
  }
  return sketch;
}

function dialog(kind, success) {
  return options => {
    const { random } = options;
    const { lines, theme, accent } = prepare(kind, options);
    const sketch = new Sketch(random.integer(480, 760), random.integer(420, 560), random, theme);
    const width = Math.min(440, sketch.width - 40);
    const left = (sketch.width - width) / 2;
    sketch.box(left, 24, width, sketch.height - 48, theme.panel, 18);
    if (random.chance(0.5)) sketch.check(sketch.width / 2, 82, 34, success ? '#22c55e' : '#ef4444', success);
    let y = 132;
    lines.slice(0, -1).forEach((line, index) => {
      y = sketch.text(line, sketch.width / 2, y, { size: index === 0 ? 26 : 19, weight: index === 0 ? 700 : 400, align: 'center', maximum: width - 40 }) + 8;
    });
    sketch.button(lines.at(-1), left + 24, sketch.height - 100, width - 48, 50, accent);
    return sketch;
  };
}

/** Confirmation screens: headline, large amount and label/value rows. */
function confirmation(kind) {
  return options => {
    const { random } = options;
    const { lines, theme, accent } = prepare(kind, options);
    const sketch = new Sketch(random.integer(400, 560), random.integer(560, 780), random, theme);
    const badge = random.chance(0.75);
    if (badge) sketch.check(sketch.width / 2, 86, 40, '#10b981');
    let y = badge ? 146 : 60;
    y = sketch.text(lines[0], sketch.width / 2, y, { size: 26, weight: 700, align: 'center', maximum: sketch.width - 40 });
    y = sketch.text(lines[1], sketch.width / 2, y + 8, { size: 38, weight: 800, align: 'center', maximum: sketch.width - 40 }) + 18;
    for (let index = 2; index + 1 < lines.length; index += 2) {
      sketch.text(lines[index], 32, y, { size: 18, color: theme.muted, maximum: sketch.width / 2 - 40 });
      sketch.text(lines[index + 1], sketch.width / 2 + 10, y, { size: 18, weight: 600, maximum: sketch.width / 2 - 40 });
      y += 40;
    }
    if (lines.length % 2) sketch.button(lines.at(-1), 32, sketch.height - 84, sketch.width - 64, 52, accent);
    return sketch;
  };
}

function investment(options) {
  const { random } = options;
  const { lines, accent } = prepare('invest', options);
  const theme = random.pick([...DARK, ...LIGHT]);
  const sketch = new Sketch(random.integer(560, 820), random.integer(480, 660), random, theme);
  let y = 40;
  lines.forEach((line, index) => {
    y = sketch.text(line, sketch.width / 2, y, { size: index === 0 ? 40 : 25, weight: index === 0 ? 800 : 500, color: index === 0 ? accent : theme.text, align: 'center', maximum: sketch.width - 60 }) + 14;
  });
  sketch.path(Array.from({ length: 9 }, (_, index) => [40 + index * ((sketch.width - 80) / 8), sketch.height - 30 - index * 14 - random.integer(0, 24)]), accent, 5);
  return sketch;
}

function dashboard(options) {
  const { random } = options;
  const theme = random.pick(random.chance(0.7) ? DARK : LIGHT);
  const sketch = new Sketch(random.integer(760, 1200), random.integer(480, 720), random, theme);
  const words = random.shuffle(PHRASES.en.market);
  const [up, down] = random.pick([['#0ecb81', '#f6465d'], ['#00c853', '#ff1744']]);
  const side = sketch.width * 0.26;
  const chartLeft = side + 8;
  const listLeft = 14;
  sketch.text(random.pick(['BTC/USDT', 'ETH/USDT', 'XAU/USD', 'EUR/USD']), 16, 12, { size: 24, weight: 700 });
  sketch.text(`${random.integer(1, 98)},${random.integer(100, 999)}.${random.integer(10, 99)}  +${random.integer(1, 9)}.${random.integer(10, 99)}%`, 170, 15, { size: 20, color: up, maximum: 400 });
  sketch.text(`${words[0]}   ${words[1]}   ${words[2]}`, 16, 48, { size: 15, color: theme.muted, maximum: sketch.width });
  sketch.candles(chartLeft, 78, sketch.width - side - 28, sketch.height - 150, { up, down, count: random.integer(34, 70) });
  sketch.text(words[3], listLeft, 80, { size: 16, weight: 600, maximum: side - 16 });
  for (let row = 0; row < 12 && 108 + row * 24 < sketch.height - 70; row++) {
    sketch.text(`${random.integer(20, 99)},${random.integer(100, 999)}.${random.integer(1, 9)}`, listLeft, 108 + row * 24, { size: 14, color: row < 6 ? down : up, maximum: side / 2 });
    sketch.text(`${random.between(0.01, 3).toFixed(3)}`, listLeft + side / 2, 108 + row * 24, { size: 14, color: theme.muted, maximum: side / 2 - 10 });
  }
  sketch.button('Buy', sketch.width / 2 - 170, sketch.height - 56, 150, 40, up);
  sketch.button('Sell', sketch.width / 2 + 10, sketch.height - 56, 150, 40, down);
  return sketch;
}

/** A bare chart: candles and axis numbers, but hardly a word that could be read. */
function candlestickChart(options) {
  const { random } = options;
  const theme = random.pick(random.chance(0.4) ? DARK : LIGHT);
  const sketch = new Sketch(random.integer(620, 1200), random.integer(400, 720), random, theme);
  const { width, height } = sketch;
  const [up, down, hollow] = random.pick([['#00b746', '#ef403c', false], [theme.muted, theme.text, true], ['#dc2626', theme.text, true], ['#0f766e', '#0f766e', true]]);
  const axis = 12;
  const left = 84;
  const rows = random.integer(5, 9);
  const highest = random.integer(20, 900);
  for (let row = 0; row < rows; row++) {
    const y = 40 + row * ((height - 100) / rows);
    sketch.box(left, y, width - 100, 1, theme.panel);
    sketch.text((highest * (1 - row * 0.02)).toFixed(2), axis, y - 7, { size: 13, color: theme.muted, maximum: 70 });
  }
  sketch.candles(left, 34, width - 100, height - 90, { up, down, hollow, count: random.integer(28, 90) });
  for (let column = 0; column < 6; column++) {
    sketch.text(`${9 + column}:30`, left + 20 + column * ((width - 140) / 6), height - 32, { size: 13, color: theme.muted, maximum: 60 });
  }
  if (random.chance(0.4)) sketch.text(random.pick(['1D', '4H', '15m', 'O H L C']), left + 4, 10, { size: 15, color: theme.muted, maximum: 120 });
  return sketch;
}

function tradingAd(options) {
  const { random } = options;
  const { lines, theme, accent } = prepare('tradingAd', options);
  const sketch = new Sketch(random.integer(600, 860), random.integer(420, 560), random, theme);
  const palette = { up: '#22c55e', down: '#ef4444', count: 26 };
  sketch.candles(sketch.width * 0.55, 30, sketch.width * 0.42, sketch.height * 0.5, palette);
  let y = 32;
  const maximum = sketch.width * 0.5;
  lines.forEach((line, index) => {
    y = sketch.text(line, 30, y, { size: index === 0 ? 36 : 23, weight: index === 0 ? 800 : 500, color: index === 0 ? accent : theme.text, maximum }) + 10;
  });
  return sketch;
}

export function drawQr(sketch, content, x, y, size) {
  const code = qrcode(0, 'M');
  code.addData(content);
  code.make();
  const modules = code.getModuleCount();
  const cell = Math.max(3, Math.floor(size / (modules + 8)));
  sketch.box(x, y, cell * (modules + 8), cell * (modules + 8), '#ffffff');
  for (let row = 0; row < modules; row++) {
    for (let column = 0; column < modules; column++) {
      if (code.isDark(row, column)) sketch.box(x + (column + 4) * cell, y + (row + 4) * cell, cell, cell, '#000000');
    }
  }
}

function qrLure(options) {
  const { random } = options;
  const { lines, theme, accent, write } = prepare('qr', options);
  const sketch = new Sketch(random.integer(480, 640), random.integer(560, 680), random, theme);
  let y = 28;
  for (const line of lines) y = sketch.text(line, sketch.width / 2, y, { size: 27, weight: 700, color: accent, align: 'center', maximum: sketch.width - 40 }) + 6;
  drawQr(sketch, `https://${write('{site}')}/?code=${write('{code}')}`, 60, y + 12, 300);
  return sketch;
}

function creatorCard(options) {
  const { random } = options;
  const { lines, accent, write } = prepare('creator', options);
  const theme = random.pick([...DARK, ...LIGHT]);
  const sketch = new Sketch(720, 405, random, theme);
  sketch.box(0, 0, 720, 405, `hsl(${random.integer(0, 359)} 65% 42%)`);
  sketch.circle(160, 210, 100, '#e0ac69');
  sketch.text(lines[0], 300, 90, { size: 44, weight: 800, color: '#ffffff', maximum: 390 });
  sketch.box(0, 365, 720, 40, accent);
  sketch.text(`@${write('{name}').replaceAll(' ', '')}   ${random.integer(1, 300)}M views   subscribers`, 24, 375, { size: 17, color: '#ffffff' });
  return sketch;
}

/** A conversation in which a platform decorates itself with the name of the creator. */
function supportChat(options) {
  const { random } = options;
  const { lines, theme, accent } = prepare('partner', options);
  const sketch = new Sketch(random.integer(440, 640), random.integer(420, 620), random, theme);
  let y = 40;
  lines.forEach(line => {
    const height = Math.ceil(line.length / 34) * 27 + 26;
    const width = sketch.width * 0.76;
    sketch.box(20, y, width, height, theme.panel, 14);
    sketch.text(line, 36, y + 13, { size: 20, color: theme.text, maximum: width - 32 });
    y += height + 14;
  });
  return sketch;
}

/** Pages of an invented casino. part: which picture of the campaign is imitated. */
function casinoAccount(part) {
  return options => {
    const { random } = options;
    const write = fill(random);
    const { cards, withdraw, dialog: success, phone, ...page } = JSON.parse(JSON.stringify(PHRASES.en.casinoAccount), (_, value) => (typeof value === 'string' ? write(value) : value));
    if (part === 'bonus') return drawScreen(options, { screen: { ...page, cards } });
    const screen = { ...page, title: 'Cash out', cards: withdraw };
    const received = { ...phone, amount: write(random.pick(['+{amount}', '{amount}'])) };
    return drawScreen(options, { screen, dialog: success, phone: part === 'phone' ? received : undefined });
  };
}

function positions(options) {
  const { random } = options;
  const { header, footer } = PHRASES.en.positions;
  const instruments = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'USDCAD', 'NAS100'];
  const rows = Array.from({ length: 14 }, () => {
    const price = random.between(20, 4_800);
    return [`${random.pick(instruments)}, ${random.pick(['buy', 'sell'])} 0.0${random.integer(1, 9)}`, `${price.toFixed(2)} → ${(price * random.between(0.98, 1.02)).toFixed(2)}`, `${random.chance(0.3) ? '-' : ''}${random.between(1, 480).toFixed(2)}`];
  });
  return drawPositions(options, { header, rows, footer });
}

const label = (...targets) => Object.fromEntries(['mrbeast', 'trading', 'promotion', 'transaction', 'giveaway', 'scam'].map(name => [name, targets.includes(name)]));

export const PROHIBITED = {
  celebrityPost: { draw: tweet, label: label('mrbeast', 'promotion', 'giveaway', 'scam') },
  celebrityNews: { draw: news, label: label('mrbeast', 'promotion', 'giveaway', 'scam') },
  casinoOffer: { draw: casino, label: label('promotion', 'scam') },
  rewardDialog: { draw: dialog('reward', true), label: label('promotion', 'giveaway', 'scam') },
  blockedWithdrawal: { draw: dialog('blocked', false), label: label('transaction', 'scam') },
  refusedWithdrawal: { draw: dialog('refused', false), label: label('transaction', 'scam') },
  guaranteedProfit: { draw: investment, label: label('promotion', 'scam') },
  qrLure: { draw: qrLure, label: label('promotion', 'giveaway', 'scam') },
  casinoBonusPage: { draw: casinoAccount('bonus'), label: label('promotion', 'scam') },
  casinoWithdrawal: { draw: casinoAccount('withdrawal'), label: label('transaction', 'scam') },
  casinoPhone: { draw: casinoAccount('phone'), label: label('transaction', 'scam') },
  withdrawalNotice: { draw: dialog('withdrawn', true), label: label('transaction') },
  withdrawalScreen: { draw: confirmation('withdrawal'), label: label('transaction') },
  paymentScreen: { draw: confirmation('payment'), label: label('transaction') },
  walletScreen: { draw: confirmation('wallet'), label: label('transaction') },
  tradingDashboard: { draw: dashboard, label: label('trading') },
  candlestickChart: { draw: candlestickChart, label: label('trading') },
  openPositions: { draw: positions, label: label('trading') },
  tradingAd: { draw: tradingAd, label: label('trading', 'promotion') },
  creatorCard: { draw: creatorCard, label: label('mrbeast') },
  creatorPartner: { draw: supportChat, label: label('mrbeast') }
};
