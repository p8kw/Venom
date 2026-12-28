// Harmless samples. None of them may ever lead to a punishment.

import { HARMLESS } from './phrases.js';
import { Sketch } from './drawing.js';
import { drawScreen } from './screens.js';

const LIGHT = { background: '#ffffff', text: '#1f2937', muted: '#6b7280', panel: '#f3f4f6' };
const DARK = { background: '#313338', text: '#dbdee1', muted: '#949ba4', panel: '#2b2d31' };
const SCREEN = { background: '#1e1e1e', text: '#d4d4d4', muted: '#6a9955', panel: '#252526' };

const lines = (kind, { random }) => random.pick(HARMLESS[kind]);
const hue = random => `hsl(${random.integer(0, 359)} ${random.integer(35, 75)}% ${random.integer(30, 65)}%)`;

function photograph({ random }) {
  const sketch = new Sketch(random.integer(600, 1100), random.integer(420, 760), random, LIGHT);
  const { context, width, height } = sketch;
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, hue(random));
  sky.addColorStop(1, hue(random));
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  sketch.circle(random.between(0, width), random.between(0, height * 0.4), random.between(20, 70), 'rgba(255,250,220,0.8)');
  for (let layer = 0; layer < 4; layer++) {
    context.fillStyle = hue(random);
    context.beginPath();
    context.moveTo(0, height);
    for (let x = 0; x <= width; x += width / 14) context.lineTo(x, height * (0.4 + layer * 0.14) + random.between(-40, 40));
    context.lineTo(width, height);
    context.fill();
  }
  for (let grain = 0; grain < 9_000; grain++) {
    context.fillStyle = `rgba(${random.chance(0.5) ? '255,255,255' : '0,0,0'},0.08)`;
    context.fillRect(random.between(0, width), random.between(0, height), 2, 2);
  }
  return sketch;
}

function game({ random }) {
  const sketch = photograph({ random });
  const { width, height } = sketch;
  sketch.box(20, height - 46, 220, 22, '#111827', 6);
  sketch.box(20, height - 46, random.between(60, 210), 22, '#ef4444', 6);
  sketch.box(20, height - 76, random.between(60, 210), 18, '#22c55e', 6);
  sketch.box(width - 160, 20, 140, 140, 'rgba(0,0,0,0.55)', 8);
  for (let slot = 0; slot < 7; slot++) sketch.box(width / 2 - 190 + slot * 54, height - 64, 48, 48, 'rgba(0,0,0,0.5)', 6);
  sketch.text('Quest: find the lost lantern   Coins 480', 20, 18, { size: 22, weight: 700, color: '#ffffff', maximum: width - 200 });
  return sketch;
}

function chat(options) {
  const { random } = options;
  const theme = random.chance(0.7) ? DARK : LIGHT;
  const sketch = new Sketch(random.integer(520, 860), random.integer(380, 560), random, theme);
  let y = 24;
  for (const line of lines('chat', options)) {
    sketch.circle(44, y + 20, 20, hue(random));
    sketch.text(random.pick(['mika', 'orion', 'lulu', 'saad', 'noor']), 80, y, { size: 16, weight: 700, color: hue(random) });
    y = sketch.text(line, 80, y + 24, { size: 18, maximum: sketch.width - 110 }) + 16;
  }
  return sketch;
}

function post(options) {
  const { random } = options;
  const theme = random.chance(0.5) ? { ...DARK, background: '#000000' } : LIGHT;
  const sketch = new Sketch(random.integer(540, 780), random.integer(280, 420), random, theme);
  sketch.circle(52, 50, 26, hue(random));
  sketch.text('Robin Vale', 92, 26, { size: 20, weight: 700 });
  sketch.text(`@robinvale · ${random.integer(1, 23)}h`, 92, 52, { size: 16, color: theme.muted });
  let y = 100;
  for (const line of lines('tweets', options)) y = sketch.text(line, 28, y, { size: 22 }) + 6;
  sketch.text(`${random.integer(3, 90)} replies   ${random.integer(3, 90)} reposts   ${random.integer(100, 900)} likes`, 28, y + 16, { size: 16, color: theme.muted });
  return sketch;
}

function meme(options) {
  const sketch = photograph(options);
  const [top, bottom] = lines('memes', options);
  sketch.text(top, sketch.width / 2, 20, { size: 44, weight: 800, color: '#ffffff', align: 'center', maximum: sketch.width - 40 });
  sketch.text(bottom, sketch.width / 2, sketch.height - 72, { size: 40, weight: 800, color: '#ffffff', align: 'center', maximum: sketch.width - 40 });
  return sketch;
}

function page(kind, titleSize = 32) {
  return options => {
    const { random } = options;
    const theme = random.chance(0.75) ? LIGHT : DARK;
    const sketch = new Sketch(random.integer(600, 900), random.integer(400, 560), random, theme);
    let y = 36;
    lines(kind, options).forEach((line, index) => {
      y = sketch.text(line, 36, y, { size: index === 0 ? titleSize : 21, weight: index === 0 ? 700 : 400 }) + 14;
    });
    return sketch;
  };
}

function receipt(options) {
  const { random } = options;
  const sketch = new Sketch(random.integer(340, 460), random.integer(520, 720), random, { ...LIGHT, background: random.pick(['#fdfdf8', '#f4f1ea']) });
  const [title, ...rows] = lines('receipts', options);
  let y = sketch.text(title, sketch.width / 2, 28, { size: 23, weight: 700, align: 'center' }) + 14;
  for (let index = 0; index < rows.length; index += 2) {
    sketch.text(rows[index], 24, y, { size: 17, maximum: sketch.width * 0.6 });
    if (rows[index + 1]) sketch.text(rows[index + 1], sketch.width * 0.7, y, { size: 17, maximum: sketch.width * 0.26 });
    y += 34;
  }
  return sketch;
}

function editor(options) {
  const { random } = options;
  const sketch = new Sketch(random.integer(640, 960), random.integer(360, 520), random, random.chance(0.8) ? SCREEN : LIGHT);
  sketch.box(0, 0, sketch.width, 34, sketch.theme.panel);
  let y = 50;
  lines('code', options).forEach((line, index) => {
    sketch.text(String(index + 1), 14, y, { size: 17, color: '#858585' });
    if (line) sketch.text(line, 54, y, { size: 18, color: random.pick(['#9cdcfe', '#ce9178', '#c586c0', '#569cd6']) });
    y += 30;
  });
  return sketch;
}

function thumbnail(options) {
  const { random } = options;
  const sketch = photograph(options);
  sketch.circle(sketch.width * 0.25, sketch.height * 0.55, sketch.height * 0.24, '#e0ac69');
  sketch.text(lines('thumbnails', options), sketch.width * 0.45, 40, { size: 58, weight: 800, color: '#ffe600', maximum: sketch.width * 0.5 });
  sketch.box(sketch.width - 86, sketch.height - 44, 70, 28, '#000000', 5);
  sketch.text('12:47', sketch.width - 76, sketch.height - 40, { size: 18, color: '#ffffff' });
  return sketch;
}

function poster(kind) {
  return options => {
    const { random } = options;
    const sketch = new Sketch(random.integer(600, 860), random.integer(360, 520), random, { ...DARK, background: hue(random), text: '#ffffff' });
    let y = 40;
    lines(kind, options).forEach((line, index) => {
      y = sketch.text(line, sketch.width / 2, y, { size: index === 0 ? 40 : 24, weight: index === 0 ? 800 : 500, align: 'center', maximum: sketch.width - 60 }) + 14;
    });
    return sketch;
  };
}

function chart(options) {
  const { random } = options;
  const theme = random.chance(0.7) ? LIGHT : { ...DARK, background: '#111827' };
  const sketch = new Sketch(random.integer(600, 860), random.integer(400, 540), random, theme);
  const { width, height } = sketch;
  sketch.text(lines('charts', options), 30, 20, { size: 25, weight: 700 });
  const kind = random.pick(['bar', 'grouped', 'histogram', 'line', 'pie']);
  const colors = [hue(random), hue(random), '#22c55e', '#ef4444', '#3b82f6'];
  if (kind === 'pie') {
    let angle = 0;
    colors.forEach(color => {
      const slice = random.between(0.6, 1.6);
      sketch.context.fillStyle = color;
      sketch.context.beginPath();
      sketch.context.moveTo(width / 2, height / 2 + 20);
      sketch.context.arc(width / 2, height / 2 + 20, height * 0.33, angle, angle += slice);
      sketch.context.fill();
    });
    return sketch;
  }
  const count = random.integer(6, 12);
  const step = (width - 100) / count;
  if (kind === 'bar') {
    for (let index = 0; index < count; index++) {
      const value = random.between(0.2, 0.95) * (height - 150);
      sketch.box(60 + index * step, height - 50 - value, step * 0.7, value, colors[index % 5]);
    }
  } else if (kind === 'grouped') {
    // Several bars side by side for every year, in red and green as well.
    const members = random.integer(2, 4);
    const palette = random.shuffle(colors).slice(0, members);
    for (let index = 0; index < count * members; index++) {
      const value = random.between(0.1, 0.95) * (height - 150);
      const x = 60 + Math.floor(index / members) * step + (index % members) * ((step * 0.8) / members);
      sketch.box(x, height - 50 - value, (step * 0.7) / members, value, palette[index % members]);
    }
  } else if (kind === 'histogram') {
    const bars = random.integer(30, 70);
    const peak = random.between(0.3, 0.7);
    for (let index = 0; index < bars; index++) {
      const value = Math.exp(-(((index / bars - peak) / 0.2) ** 2)) * random.between(0.75, 1) * (height - 150);
      sketch.box(60 + index * ((width - 100) / bars), height - 50 - value, ((width - 100) / bars) * 0.7, value, colors[0]);
    }
  } else {
    for (const color of colors.slice(0, 3)) {
      sketch.path(Array.from({ length: count }, (_, index) => [60 + index * step, height - 60 - random.between(0.1, 0.9) * (height - 160)]), color, 3);
    }
  }
  for (let index = 0; index < count; index++) sketch.text(String(2010 + index), 60 + index * step, height - 38, { size: 14, color: theme.muted, maximum: step });
  return sketch;
}

function settings(options) {
  const { random } = options;
  const theme = random.chance(0.5) ? DARK : LIGHT;
  const sketch = new Sketch(random.integer(420, 640), random.integer(460, 620), random, theme);
  const [title, ...rows] = lines('settings', options);
  sketch.text(title, 28, 24, { size: 30, weight: 700 });
  rows.forEach((row, index) => {
    const y = 88 + index * 58;
    sketch.box(20, y, sketch.width - 40, 48, theme.panel, 10);
    sketch.text(row, 38, y + 13, { size: 19 });
    sketch.box(sketch.width - 88, y + 12, 46, 24, random.chance(0.5) ? '#22c55e' : '#9ca3af', 12);
  });
  return sketch;
}

/** The same page, dialog and phone as the invented casino, with everyday content. */
function accountScreen(options) {
  const { random } = options;
  const { screen, dialog, phone } = lines('screens', options);
  return drawScreen(options, { screen, dialog: random.chance(0.6) ? dialog : undefined, phone: random.chance(0.6) ? phone : undefined });
}

export const HARMLESS_TEMPLATES = {
  photograph, game, chat, post, meme,
  education: page('education'),
  receipt, editor, thumbnail,
  communityGiveaway: poster('community'),
  serverAd: poster('serverAds'),
  chart, settings,
  news: page('news', 36),
  shopOrder: page('shop', 28),
  accountScreen,
  gameEconomy: poster('economy'),
  shopCoupon: poster('coupons'),
  awareness: poster('awareness')
};
