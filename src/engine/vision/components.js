/**
 * Connected components (8-neighbourhood) of a binary mask. The mask is consumed.
 * visit receives { area, left, top, right, bottom, pixels } where pixels is only valid during the call.
 */
export function forEachComponent(mask, width, height, visit) {
  const stack = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start]) continue;
    let read = 0;
    let write = 0;
    stack[write++] = start;
    mask[start] = 0;
    let left = width, right = 0, top = height, bottom = 0;
    while (read < write) {
      const index = stack[read++];
      const x = index % width;
      const y = (index - x) / width;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const neighbour = ny * width + nx;
          if (mask[neighbour]) {
            mask[neighbour] = 0;
            stack[write++] = neighbour;
          }
        }
      }
    }
    visit({ area: write, left, top, right, bottom, pixels: stack.subarray(0, write) });
  }
}
