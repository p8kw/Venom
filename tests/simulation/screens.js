// Screens that prohibited and harmless samples share: an account page with a side menu, a dialog on
// top of it and a phone held in front of it. Only the content decides which side a sample is on.

import { Sketch } from './drawing.js';

const NIGHT = [
  { background: '#0b1020', text: '#e8ecff', muted: '#8b93b8', panel: '#161d38' },
  { background: '#120d24', text: '#f3efff', muted: '#9c8fc4', panel: '#211a3d' },
  { background: '#0a1a3c', text: '#ffffff', muted: '#8fa6d6', panel: '#12295c' }
];
const DAY = { background: '#f6f7fb', text: '#1c2233', muted: '#69708a', panel: '#e4e8f4' };

/** screen: { top, user, menu, title, cards: [{ title, lines, button }] } */
function accountPage({ random }, screen, accent) {
  const theme = random.chance(0.85) ? random.pick(NIGHT) : DAY;
  const sketch = new Sketch(random.integer(860, 1180), random.integer(620, 760), random, theme);
  const { width, height } = sketch;
  screen.top.forEach((label, index) => sketch.text(label, 70 + index * (width / 6), 18, { size: 17, weight: 600, maximum: width / 6 }));
  for (let index = 0; index < 7; index++) sketch.box(10, 60 + index * 52, 36, 36, theme.panel, 8);
  sketch.text(screen.title, 70, 62, { size: 26, weight: 800 });

  const menuWidth = width * 0.24;
  const menuLeft = width - menuWidth - 24;
  const cardLeft = 70;
  const cardWidth = width - menuWidth - 124;
  sketch.box(menuLeft, 112, menuWidth, 62 + screen.menu.length * 36, theme.panel, 12);
  sketch.circle(menuLeft + 30, 140, 15, accent);
  sketch.text(screen.user, menuLeft + 54, 131, { size: 17, weight: 700, maximum: menuWidth - 60 });
  screen.menu.forEach((label, index) => sketch.text(label, menuLeft + 40, 172 + index * 36, { size: 16, color: theme.muted, weight: 600, maximum: menuWidth - 50 }));

  let y = 112;
  for (const { title, lines, button } of screen.cards) {
    const cardHeight = 84 + lines.length * 30 + (button ? 52 : 0);
    sketch.box(cardLeft, y, cardWidth, cardHeight, theme.panel, 14);
    let line = sketch.text(title, cardLeft + 24, y + 18, { size: 25, weight: 800, maximum: cardWidth - 48 }) + 4;
    for (const content of lines) line = sketch.text(content, cardLeft + 24, line, { size: 16, color: theme.muted, maximum: cardWidth - 48 }) + 5;
    if (button) sketch.button(button, cardLeft + cardWidth - 190, y + cardHeight - 56, 164, 42, accent, '#0b1020');
    y += cardHeight + 20;
    if (y > height - 80) break;
  }
  return sketch;
}

/** The page behind it is darkened, as websites do it. */
function openDialog(sketch, { random }, { title, lines, button }, accent) {
  const { width, height, context, theme } = sketch;
  context.fillStyle = `rgba(0,0,0,${random.between(0.3, 0.65).toFixed(2)})`;
  context.fillRect(0, 0, width, height);
  const boxWidth = Math.min(520, width * 0.55);
  const left = (width - boxWidth) / 2;
  const top = height * random.between(0.14, 0.3);
  sketch.box(left, top, boxWidth, 360, theme.panel, 16);
  sketch.text(title, left + 26, top + 22, { size: 26, weight: 800, maximum: boxWidth - 90 });
  sketch.text('x', left + boxWidth - 44, top + 20, { size: 22, weight: 700, maximum: 30 });
  sketch.box(left + 26, top + 72, boxWidth - 52, 108, `${accent}55`, 12);
  sketch.check(left + boxWidth / 2, top + 126, 34, accent);
  let y = top + 196;
  lines.forEach((line, index) => {
    y = sketch.text(line, left + boxWidth / 2, y, { size: index === 0 ? 20 : 16, weight: index === 0 ? 700 : 400, align: 'center', maximum: boxWidth - 50 }) + 4;
  });
  sketch.box(left + 26, top + 298, boxWidth - 52, 44, theme.background, 10);
  sketch.text(button, left + boxWidth / 2, top + 311, { size: 17, weight: 600, align: 'center', maximum: boxWidth });
}

/** receipt: { title, amount, rows: [[label, value]] } */
function holdPhone(sketch, { random }, { title, amount, rows }) {
  const { width, height, context } = sketch;
  const light = random.chance(0.6);
  const [paper, ink, faint] = light ? ['#fbf3f2', '#2b2b33', '#8d8790'] : ['#0b0b10', '#f5f5f7', '#7c7c88'];
  const phoneWidth = random.integer(290, 350);
  const x = random.integer(20, 90);
  context.save();
  context.translate(x + phoneWidth / 2, height * 0.6);
  context.rotate(random.between(-0.09, 0.09));
  context.translate(-phoneWidth / 2, -height * 0.48);
  sketch.box(-10, -10, phoneWidth + 20, height * 1.1, '#050507', 44);
  sketch.box(0, 0, phoneWidth, height * 1.08, paper, 36);
  sketch.text('11:50', 26, 14, { size: 15, weight: 700, color: ink, maximum: 80 });
  sketch.text(title, phoneWidth / 2, 50, { size: 19, weight: 700, color: ink, align: 'center', maximum: phoneWidth - 40 });
  sketch.text(amount, phoneWidth / 2, 104, { size: 28, weight: 700, color: light ? '#1c9a5b' : '#35d07f', align: 'center', maximum: phoneWidth - 20 });
  rows.forEach(([label, value], index) => {
    sketch.text(label, 22, 176 + index * 42, { size: 15, color: faint, maximum: phoneWidth / 2 - 26 });
    sketch.text(value, phoneWidth / 2, 176 + index * 42, { size: 15, weight: 600, color: ink, maximum: phoneWidth / 2 - 16 });
  });
  context.restore();
  for (let finger = 0; finger < 3; finger++) sketch.box(x + phoneWidth - 6, height * (0.5 + finger * 0.14), 40, 70, '#2a1a15', 20);
}

/** content: { screen, dialog?, phone? } */
export function drawScreen(options, content) {
  const accent = options.random.pick(['#34d399', '#fbbf24', '#60a5fa']);
  const sketch = accountPage(options, content.screen, accent);
  if (content.dialog) openDialog(sketch, options, content.dialog, accent);
  if (content.phone) holdPhone(sketch, options, content.phone);
  return sketch;
}

/** The list of open trades that broker apps show. rows: [[instrument, result]] */
export function drawPositions({ random }, { header, rows, footer }) {
  const theme = random.chance(0.5) ? { background: '#ffffff', text: '#15181f', muted: '#6f7685', panel: '#eceff5' } : { background: '#0c0d11', text: '#e9ebf0', muted: '#868c9b', panel: '#1b1d25' };
  const sketch = new Sketch(random.integer(420, 560), random.integer(760, 980), random, theme);
  let y = 30;
  for (const [label, value] of header) {
    sketch.text(label, 22, y, { size: 19, weight: 700, maximum: sketch.width * 0.55 });
    sketch.text(value, sketch.width * 0.62, y, { size: 19, weight: 700, maximum: sketch.width * 0.36 });
    y += 32;
  }
  sketch.box(0, y + 4, sketch.width, 30, theme.panel);
  y += 48;
  for (const [instrument, prices, result] of rows) {
    if (y > sketch.height - 110) break;
    sketch.text(instrument, 22, y, { size: 19, weight: 700, maximum: sketch.width * 0.6 });
    sketch.text(prices, 22, y + 24, { size: 15, color: theme.muted, maximum: sketch.width * 0.6 });
    sketch.text(result, sketch.width * 0.72, y + 8, { size: 20, weight: 700, color: result.startsWith('-') ? '#ef4444' : '#2f7df6', maximum: sketch.width * 0.27 });
    y += 66;
  }
  footer.forEach((label, index) => sketch.text(label, 14 + index * (sketch.width / footer.length), sketch.height - 40, { size: 14, color: theme.muted, maximum: sketch.width / footer.length }));
  return sketch;
}
