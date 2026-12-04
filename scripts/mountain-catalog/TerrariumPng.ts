import { inflateSync } from 'node:zlib';

/** 푼 PNG: 픽셀은 줄 순서대로 채널(RGB 또는 RGBA)을 이어 붙인 값 */
export interface DecodedPng {
  width: number;
  height: number;
  channels: 3 | 4;
  pixels: Uint8Array;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHUNK_HEADER_LENGTH = 8;
const CHUNK_CRC_LENGTH = 4;
const IHDR_LENGTH = 13;
const SUPPORTED_BIT_DEPTH = 8;
const COLOR_TYPE_RGB = 2;
const COLOR_TYPE_RGBA = 6;
const RGB_CHANNELS = 3;
const RGBA_CHANNELS = 4;

const FILTER_NONE = 0;
const FILTER_SUB = 1;
const FILTER_UP = 2;
const FILTER_AVERAGE = 3;
const FILTER_PAETH = 4;

const TERRARIUM_OFFSET = 32768;

const failPng = (reason: string): never => {
  throw new Error(`PNG 디코드 실패: ${reason}`);
};

const readUint32 = (bytes: Uint8Array, offset: number): number => {
  if (offset + 4 > bytes.length) {
    return failPng('파일이 잘렸음');
  }

  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
};

const readChunkType = (bytes: Uint8Array, offset: number): string =>
  String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  );

const predictPaeth = (left: number, up: number, upLeft: number): number => {
  const estimate = left + up - upLeft;
  const distanceLeft = Math.abs(estimate - left);
  const distanceUp = Math.abs(estimate - up);
  const distanceUpLeft = Math.abs(estimate - upLeft);

  if (distanceLeft <= distanceUp && distanceLeft <= distanceUpLeft) {
    return left;
  }

  return distanceUp <= distanceUpLeft ? up : upLeft;
};

/** 필터를 푼 줄 하나를 pixels에 쓴다 (이전 줄은 이미 pixels에 있다) */
const unfilterRow = (
  filtered: Uint8Array,
  sourceOffset: number,
  pixels: Uint8Array,
  rowOffset: number,
  stride: number,
  channels: number,
  filter: number,
): void => {
  const hasPrevious = rowOffset >= stride;

  for (let i = 0; i < stride; i += 1) {
    const value = filtered[sourceOffset + i] ?? 0;
    const left = i >= channels ? (pixels[rowOffset + i - channels] ?? 0) : 0;
    const up = hasPrevious ? (pixels[rowOffset - stride + i] ?? 0) : 0;
    const upLeft = hasPrevious && i >= channels ? (pixels[rowOffset - stride + i - channels] ?? 0) : 0;
    let predictor: number;

    if (filter === FILTER_NONE) {
      predictor = 0;
    } else if (filter === FILTER_SUB) {
      predictor = left;
    } else if (filter === FILTER_UP) {
      predictor = up;
    } else if (filter === FILTER_AVERAGE) {
      predictor = Math.floor((left + up) / 2);
    } else if (filter === FILTER_PAETH) {
      predictor = predictPaeth(left, up, upLeft);
    } else {
      predictor = failPng(`알 수 없는 필터 ${filter}`);
    }

    pixels[rowOffset + i] = (value + predictor) & 0xff;
  }
};

/** PNG 서명(첫 8바이트)으로 시작하는지 */
export const checkPngSignature = (bytes: Uint8Array): boolean =>
  bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((value, index) => bytes[index] === value);

/**
 * 8비트 RGB·RGBA 비인터레이스 PNG를 푼다 (의존성 없이 node:zlib만 사용). 그 밖의 형식은 던진다.
 * CRC는 검사하지 않는다
 */
export const decodePng = (bytes: Uint8Array): DecodedPng => {
  if (!checkPngSignature(bytes)) {
    return failPng('PNG 서명이 아님');
  }

  let offset = PNG_SIGNATURE.length;
  let header: { width: number; height: number; channels: 3 | 4 } | null = null;
  const dataChunks: Uint8Array[] = [];
  let ended = false;

  while (offset < bytes.length && !ended) {
    const length = readUint32(bytes, offset);
    const type = readChunkType(bytes, offset + 4);
    const dataStart = offset + CHUNK_HEADER_LENGTH;
    const dataEnd = dataStart + length;

    if (dataEnd + CHUNK_CRC_LENGTH > bytes.length) {
      return failPng(`${type} 청크가 잘렸음`);
    }

    const data = bytes.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      if (length !== IHDR_LENGTH) {
        return failPng('IHDR 길이');
      }

      const bitDepth = data[8];
      const colorType = data[9];
      const compression = data[10];
      const filterMethod = data[11];
      const interlace = data[12];

      if (bitDepth !== SUPPORTED_BIT_DEPTH) {
        return failPng(`비트 깊이 ${bitDepth}`);
      }

      if (colorType !== COLOR_TYPE_RGB && colorType !== COLOR_TYPE_RGBA) {
        return failPng(`색 형식 ${colorType}`);
      }

      if (compression !== 0 || filterMethod !== 0) {
        return failPng('압축·필터 방식');
      }

      if (interlace !== 0) {
        return failPng('인터레이스');
      }

      header = {
        width: readUint32(data, 0),
        height: readUint32(data, 4),
        channels: colorType === COLOR_TYPE_RGB ? RGB_CHANNELS : RGBA_CHANNELS,
      };
    } else if (type === 'IDAT') {
      dataChunks.push(data);
    } else if (type === 'IEND') {
      ended = true;
    }

    offset = dataEnd + CHUNK_CRC_LENGTH;
  }

  if (!header) {
    return failPng('IHDR 없음');
  }

  if (dataChunks.length === 0) {
    return failPng('IDAT 없음');
  }

  const { width, height, channels } = header;
  const stride = width * channels;
  const filtered = new Uint8Array(inflateSync(Buffer.concat(dataChunks)));

  if (filtered.length < (stride + 1) * height) {
    return failPng('픽셀 데이터가 모자람');
  }

  const pixels = new Uint8Array(stride * height);

  for (let row = 0; row < height; row += 1) {
    const sourceOffset = row * (stride + 1);

    unfilterRow(
      filtered,
      sourceOffset + 1,
      pixels,
      row * stride,
      stride,
      channels,
      filtered[sourceOffset] ?? 0,
    );
  }

  return { width, height, channels, pixels };
};

/** Terrarium 인코딩 RGB를 고도(m)로: R×256 + G + B/256 − 32768 */
export const decodeTerrariumElevation = (r: number, g: number, b: number): number =>
  r * 256 + g + b / 256 - TERRARIUM_OFFSET;
