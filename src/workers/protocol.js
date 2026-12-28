// Length-prefixed frames over a byte stream:
//   uint32 header length, uint32 body length, JSON header, body.
// header.parts lists the byte length of every buffer concatenated in the body.

const PREFIX = 8;
const MAX_HEADER = 4 * 1024 * 1024;
const MAX_BODY = 128 * 1024 * 1024;

export function encodeFrame(message, buffers = []) {
  const header = Buffer.from(JSON.stringify({ ...message, parts: buffers.map(buffer => buffer.byteLength) }));
  const prefix = Buffer.allocUnsafe(PREFIX);
  prefix.writeUInt32LE(header.length, 0);
  prefix.writeUInt32LE(buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0), 4);
  return [prefix, header, ...buffers.map(toBuffer)];
}

export class FrameDecoder {
  #chunks = [];
  #available = 0;
  #expected = null;

  constructor(onFrame) {
    this.onFrame = onFrame;
  }

  push(chunk) {
    this.#chunks.push(chunk);
    this.#available += chunk.length;
    while (this.#advance());
  }

  #advance() {
    if (!this.#expected) {
      if (this.#available < PREFIX) return false;
      const prefix = this.#take(PREFIX);
      const header = prefix.readUInt32LE(0);
      const body = prefix.readUInt32LE(4);
      if (header > MAX_HEADER || body > MAX_BODY) throw new RangeError('Frame exceeds the protocol limits');
      this.#expected = { header, body };
    }
    const { header, body } = this.#expected;
    if (this.#available < header + body) return false;
    this.#expected = null;
    const message = JSON.parse(this.#take(header).toString('utf8'));
    const content = this.#take(body);
    const buffers = [];
    let offset = 0;
    for (const length of message.parts ?? []) {
      if (!Number.isInteger(length) || length < 0 || offset + length > content.length) {
        throw new RangeError('Frame parts do not match the body');
      }
      buffers.push(content.subarray(offset, offset += length));
    }
    this.onFrame(message, buffers);
    return true;
  }

  #take(length) {
    this.#available -= length;
    const first = this.#chunks[0];
    if (length === 0) return Buffer.alloc(0);
    if (first.length === length) return this.#chunks.shift();
    if (first.length > length) {
      this.#chunks[0] = first.subarray(length);
      return first.subarray(0, length);
    }
    const result = Buffer.allocUnsafe(length);
    let offset = 0;
    while (offset < length) {
      const chunk = this.#chunks[0];
      const count = Math.min(chunk.length, length - offset);
      chunk.copy(result, offset, 0, count);
      offset += count;
      if (count === chunk.length) this.#chunks.shift();
      else this.#chunks[0] = chunk.subarray(count);
    }
    return result;
  }
}

function toBuffer(view) {
  return Buffer.isBuffer(view) ? view : Buffer.from(view.buffer, view.byteOffset, view.byteLength);
}
