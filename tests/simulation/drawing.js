import { createCanvas, GlobalFonts } from '@napi-rs/canvas';

const PREFERRED = ['Segoe UI', 'Arial', 'Tahoma', 'Verdana', 'Calibri', 'Trebuchet MS', 'Times New Roman', 'Georgia', 'DejaVu Sans', 'Liberation Sans', 'Noto Sans', 'Noto Sans Arabic'];
const ARABIC = ['Segoe UI', 'Arial', 'Tahoma', 'Times New Roman', 'DejaVu Sans', 'Noto Sans Arabic'];
const installed = new Set(GlobalFonts.families.map(({ family }) => family));
const available = list => {
  const found = list.filter(family => installed.has(family));
  return found.length ? found : ['sans-serif'];
};
const LATIN_FONTS = available(PREFERRED);
const ARABIC_FONTS = available(ARABIC);

const isArabic = text => /[\u0600-\u06FF]/.test(text);

/** A canvas with the few drawing helpers the templates need. */
export class Sketch {
  constructor(width, height, random, theme) {
    this.width = width;
    this.height = height;
    this.random = random;
    this.theme = theme;
    this.canvas = createCanvas(width, height);
    this.context = this.canvas.getContext('2d');
    this.latin = random.pick(LATIN_FONTS);
    this.arabic = random.pick(ARABIC_FONTS);
    if (theme.background) this.box(0, 0, width, height, theme.background);
  }

  box(x, y, width, height, color, radius = 0) {
    this.context.fillStyle = color;
    this.context.beginPath();
    this.context.roundRect(x, y, width, height, radius);
    this.context.fill();
  }

  circle(x, y, radius, color) {
    this.context.fillStyle = color;
    this.context.beginPath();
    this.context.arc(x, y, radius, 0, Math.PI * 2);
    this.context.fill();
  }

  path(points, color, width) {
    this.context.strokeStyle = color;
    this.context.lineWidth = width;
    this.context.lineCap = this.context.lineJoin = 'round';
    this.context.beginPath();
    points.forEach(([x, y], index) => (index ? this.context.lineTo(x, y) : this.context.moveTo(x, y)));
    this.context.stroke();
  }

  /** Draws wrapped text and returns the y position below it. x is the start edge, or the centre. */
  text(content, x, y, { size = 18, color = this.theme.text, weight = 400, maximum = this.width - x * 2, align = 'start' } = {}) {
    const { context } = this;
    const arabic = isArabic(content);
    context.font = `${weight} ${size}px "${arabic ? this.arabic : this.latin}"`;
    context.fillStyle = color;
    context.direction = arabic ? 'rtl' : 'ltr';
    context.textAlign = align === 'center' ? 'center' : arabic ? 'right' : 'left';
    context.textBaseline = 'top';
    const position = align === 'center' ? x : arabic ? x + maximum : x;
    let line = '';
    for (const word of content.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maximum) {
        context.fillText(line, position, y);
        y += size * 1.35;
        line = word;
      } else {
        line = candidate;
      }
    }
    context.fillText(line, position, y);
    return y + size * 1.35;
  }

  button(label, x, y, width, height, color, textColor = '#ffffff') {
    this.box(x, y, width, height, color, height * this.random.between(0.1, 0.5));
    this.text(label, x + width / 2, y + height * 0.28, { size: height * 0.4, color: textColor, weight: 600, align: 'center', maximum: width });
  }

  check(x, y, radius, color, success = true) {
    this.circle(x, y, radius, color);
    const unit = radius / 2;
    if (success) this.path([[x - unit, y], [x - unit * 0.2, y + unit * 0.8], [x + unit, y - unit * 0.7]], '#ffffff', radius * 0.18);
    else {
      this.path([[x, y - unit], [x, y + unit * 0.3]], '#ffffff', radius * 0.2);
      this.circle(x, y + unit, radius * 0.11, '#ffffff');
    }
  }

  /** hollow: rising candles are only an outline, as in many classic charts. */
  candles(x, y, width, height, { up, down, count, hollow = false }) {
    const step = width / count;
    let price = 0.5;
    for (let index = 0; index < count; index++) {
      const change = this.random.between(-0.09, 0.09);
      const open = price;
      price = Math.min(0.93, Math.max(0.07, price + change));
      const color = price > open ? up : down;
      const top = Math.max(open, price) + this.random.between(0, 0.05);
      const bottom = Math.min(open, price) - this.random.between(0, 0.05);
      const center = x + step * (index + 0.5);
      this.box(center - 0.75, y + height * (1 - top), 1.5, height * (top - bottom), color);
      const body = [center - step * 0.32, y + height * (1 - Math.max(open, price)), step * 0.64, Math.max(2, height * Math.abs(price - open))];
      this.box(...body, color);
      if (hollow && price > open && body[2] > 3 && body[3] > 3) this.box(body[0] + 1, body[1] + 1, body[2] - 2, body[3] - 2, this.theme.background);
    }
  }
}
