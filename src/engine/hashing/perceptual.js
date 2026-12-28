// 64-bit perceptual hashes on 8-bit grayscale planes. All hashes are 16-digit hex strings.

const DCT_SIZE = 32;
const HASH_SIDE = 8;
// A plain surface only has rounding noise. Its hash is empty, so that it never resembles anything.
const FLAT = 400;

const cosines = Array.from({ length: HASH_SIDE + 1 }, (_, u) =>
  Float64Array.from({ length: DCT_SIZE }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * DCT_SIZE))));

/** Area-averaged resize of a region of a grayscale plane. */
function resample(gray, width, region, outWidth, outHeight) {
  const output = new Float64Array(outWidth * outHeight);
  for (let row = 0; row < outHeight; row++) {
    const top = region.top + Math.floor((row * region.height) / outHeight);
    const bottom = Math.max(top + 1, region.top + Math.floor(((row + 1) * region.height) / outHeight));
    for (let column = 0; column < outWidth; column++) {
      const left = region.left + Math.floor((column * region.width) / outWidth);
      const right = Math.max(left + 1, region.left + Math.floor(((column + 1) * region.width) / outWidth));
      let sum = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) sum += gray[y * width + x];
      }
      output[row * outWidth + column] = sum / ((bottom - top) * (right - left));
    }
  }
  return output;
}

function toHex(bits) {
  let hex = '';
  for (let index = 0; index < 64; index += 4) {
    hex += ((bits[index] << 3) | (bits[index + 1] << 2) | (bits[index + 2] << 1) | bits[index + 3]).toString(16);
  }
  return hex;
}

/** DCT hash: robust against scaling, compression and brightness changes. */
export function pHash(gray, width, region) {
  const pixels = resample(gray, width, region, DCT_SIZE, DCT_SIZE);
  const coefficients = [];
  for (let v = 0; v < HASH_SIDE; v++) {
    for (let u = 1; u <= HASH_SIDE; u++) {
      let sum = 0;
      for (let y = 0; y < DCT_SIZE; y++) {
        let line = 0;
        for (let x = 0; x < DCT_SIZE; x++) line += pixels[y * DCT_SIZE + x] * cosines[u][x];
        sum += line * cosines[v][y];
      }
      coefficients.push(sum);
    }
  }
  if (coefficients.every(value => Math.abs(value) < FLAT)) return '0'.repeat(16);
  const median = [...coefficients].sort((a, b) => a - b)[32];
  return toHex(coefficients.map(value => Number(value > median)));
}

/** Gradient hash: compares horizontal neighbours. */
export function dHash(gray, width, region) {
  const pixels = resample(gray, width, region, 9, 8);
  const bits = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) bits.push(Number(pixels[y * 9 + x] > pixels[y * 9 + x + 1]));
  }
  return toHex(bits);
}

/** Average hash: coarse light and dark distribution. */
export function aHash(gray, width, region) {
  const pixels = resample(gray, width, region, 8, 8);
  const mean = pixels.reduce((sum, value) => sum + value, 0) / 64;
  return toHex(Array.from(pixels, value => Number(value > mean)));
}

const POPCOUNT = Uint8Array.from({ length: 16 }, (_, value) => value.toString(2).replaceAll('0', '').length);

export function hammingDistance(left, right) {
  let distance = 0;
  for (let index = 0; index < 16; index++) {
    distance += POPCOUNT[parseInt(left[index], 16) ^ parseInt(right[index], 16)];
  }
  return distance;
}
