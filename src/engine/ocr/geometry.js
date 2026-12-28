// Geometry of rotated text boxes.

/** Convex hull (monotone chain) of [x, y] points. */
function convexHull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const build = ordered => {
    const chain = [];
    for (const point of ordered) {
      while (chain.length >= 2 && cross(chain.at(-2), chain.at(-1), point) <= 0) chain.pop();
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return points.length < 3 ? points : [...build(points), ...build([...points].reverse())];
}

/** Smallest enclosing rectangle as { cx, cy, width, height, angle } with width along the text direction. */
export function minimumRectangle(points) {
  const hull = convexHull(points);
  let best = null;
  for (let index = 0; index < hull.length; index++) {
    const [x0, y0] = hull[index];
    const [x1, y1] = hull[(index + 1) % hull.length];
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * cos + y * sin;
      const v = y * cos - x * sin;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const u = (minU + maxU) / 2;
      const v = (minV + maxV) / 2;
      best = { area, cx: u * cos - v * sin, cy: u * sin + v * cos, width: maxU - minU, height: maxV - minV, angle };
    }
  }
  if (!best) return null;
  // Normalise to the reading direction closest to horizontal.
  let { width, height, angle } = best;
  while (angle > Math.PI / 4) { angle -= Math.PI / 2; [width, height] = [height, width]; }
  while (angle <= -Math.PI / 4) { angle += Math.PI / 2; [width, height] = [height, width]; }
  return { cx: best.cx, cy: best.cy, width, height, angle };
}

export const isVertical = box => box.height > box.width * 1.5;

/** Turns the reading direction of a box by quarter turns. The covered area stays the same. */
export function turn(box, quarters) {
  const [width, height] = quarters % 2 ? [box.height, box.width] : [box.width, box.height];
  return { cx: box.cx, cy: box.cy, width, height, angle: box.angle + (quarters * Math.PI) / 2 };
}

/**
 * Returns a function giving the position of a box as fractions of the straightened picture, so the
 * lines of a tilted or upside-down screenshot keep their rows and their order.
 */
export function deskew(picture, boxes) {
  // The angle of a short word is imprecise, so long lines decide when there are any.
  const long = boxes.filter(box => box.width > box.height * 4);
  const angles = (long.length ? long : boxes).map(box => box.angle).sort((a, b) => a - b);
  const angle = angles[angles.length >> 1] ?? 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const width = Math.abs(picture.width * cos) + Math.abs(picture.height * sin);
  const height = Math.abs(picture.width * sin) + Math.abs(picture.height * cos);
  const round = value => Number(value.toFixed(4));
  return box => {
    const dx = box.cx - picture.width / 2;
    const dy = box.cy - picture.height / 2;
    return {
      x: round((dx * cos + dy * sin) / width + 0.5),
      y: round((dy * cos - dx * sin) / height + 0.5),
      w: round(box.width / width),
      h: round(box.height / height)
    };
  };
}

/** Bilinear crop of a rotated box, scaled to the given height. Returns normalised planar BGR in [-1, 1]. */
export function cropToTensor({ rgb, width, height }, box, outWidth, outHeight) {
  const plane = outWidth * outHeight;
  const tensor = new Float32Array(plane * 3);
  const cos = Math.cos(box.angle);
  const sin = Math.sin(box.angle);
  for (let row = 0; row < outHeight; row++) {
    const v = ((row + 0.5) / outHeight - 0.5) * box.height;
    for (let column = 0; column < outWidth; column++) {
      const u = ((column + 0.5) / outWidth - 0.5) * box.width;
      const x = Math.min(width - 1.001, Math.max(0, box.cx + u * cos - v * sin));
      const y = Math.min(height - 1.001, Math.max(0, box.cy + u * sin + v * cos));
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const at = (y0 * width + x0) * 3;
      const below = at + width * 3;
      const target = row * outWidth + column;
      for (let channel = 0; channel < 3; channel++) {
        const value = (rgb[at + channel] * (1 - fx) + rgb[at + 3 + channel] * fx) * (1 - fy) +
          (rgb[below + channel] * (1 - fx) + rgb[below + 3 + channel] * fx) * fy;
        tensor[(2 - channel) * plane + target] = value / 127.5 - 1;
      }
    }
  }
  return tensor;
}
