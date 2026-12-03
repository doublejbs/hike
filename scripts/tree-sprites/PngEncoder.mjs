// RGBA8 (straight alpha) 버퍼를 PNG 로 인코딩한다. 외부 패키지 없이 node:zlib 만 사용한다.
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BYTES_PER_PIXEL = 4;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let c = n;

    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }

  return table;
})();

const computeCrc32 = (buffers) => {
  let crc = 0xffffffff;

  for (const buffer of buffers) {
    for (let i = 0; i < buffer.length; i += 1) {
      crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
};

const createChunk = (type, data) => {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lengthBuffer = Buffer.alloc(4);
  const crcBuffer = Buffer.alloc(4);

  lengthBuffer.writeUInt32BE(data.length, 0);
  crcBuffer.writeUInt32BE(computeCrc32([typeBuffer, data]), 0);

  return Buffer.concat([lengthBuffer, typeBuffer, data, crcBuffer]);
};

const paethPredict = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);

  if (pa <= pb && pa <= pc) {
    return a;
  }

  if (pb <= pc) {
    return b;
  }

  return c;
};

// 행마다 5가지 필터를 모두 시도해 절대값 합이 가장 작은 것을 고른다(일반적인 휴리스틱).
const filterRows = (rgba, width, height) => {
  const stride = width * BYTES_PER_PIXEL;
  const output = Buffer.alloc((stride + 1) * height);
  const candidates = Array.from({ length: 5 }, () => Buffer.alloc(stride));

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    let bestFilter = 0;
    let bestScore = Infinity;

    for (let filter = 0; filter < 5; filter += 1) {
      const target = candidates[filter];
      let score = 0;

      for (let x = 0; x < stride; x += 1) {
        const raw = rgba[rowStart + x];
        const left = x >= BYTES_PER_PIXEL ? rgba[rowStart + x - BYTES_PER_PIXEL] : 0;
        const up = y > 0 ? rgba[prevStart + x] : 0;
        const upLeft = y > 0 && x >= BYTES_PER_PIXEL ? rgba[prevStart + x - BYTES_PER_PIXEL] : 0;
        let predicted = 0;

        if (filter === 1) {
          predicted = left;
        } else if (filter === 2) {
          predicted = up;
        } else if (filter === 3) {
          predicted = (left + up) >> 1;
        } else if (filter === 4) {
          predicted = paethPredict(left, up, upLeft);
        }

        const value = (raw - predicted) & 0xff;

        target[x] = value;
        score += value < 128 ? value : 256 - value;
      }

      if (score < bestScore) {
        bestScore = score;
        bestFilter = filter;
      }
    }

    const outStart = y * (stride + 1);

    output[outStart] = bestFilter;
    candidates[bestFilter].copy(output, outStart + 1);
  }

  return output;
};

export const encodePng = (rgba, width, height) => {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 비트 깊이
  header[9] = 6; // 컬러 타입: RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const compressed = deflateSync(filterRows(rgba, width, height), { level: 9, memLevel: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    createChunk('IHDR', header),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
};
