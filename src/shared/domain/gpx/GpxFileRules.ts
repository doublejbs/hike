/** GPX 가져오기 파일 크기 상한 (바이트) */
export const MAX_GPX_BYTES = 20 * 1024 * 1024;
export const GPX_FILE_EXTENSION = '.gpx';
export const GPX_MIME_TYPE = 'application/gpx+xml';
export const GPX_READ_ERROR_MESSAGE = 'GPX 파일을 읽지 못했습니다.';
const FALLBACK_FILE_NAME = 'route';
const MAX_FILE_NAME_LENGTH = 80;

interface GpxFileInfo {
  /** 파일 이름 (경로 포함 가능) */
  name: string;
  /** 바이트 */
  size: number;
}

/** 파일명에 쓸 수 없는 문자를 제거한다 (비면 'route') */
export const sanitizeGpxFileName = (name: string): string => {
  const cleaned = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, MAX_FILE_NAME_LENGTH);

  return cleaned === '' ? FALLBACK_FILE_NAME : cleaned;
};

/** 내보낼 파일 이름 (`<계획 이름>.gpx`) */
export const buildGpxFileName = (planName: string): string =>
  `${sanitizeGpxFileName(planName)}${GPX_FILE_EXTENSION}`;

/** 가져올 파일이 .gpx 확장자이고 20 MB 이하인지 검사한다. 아니면 한글 메시지로 던진다 */
export const assertGpxFileAcceptable = ({ name, size }: GpxFileInfo): void => {
  if (!name.toLowerCase().endsWith(GPX_FILE_EXTENSION)) {
    throw new Error('GPX(.gpx) 파일만 가져올 수 있습니다.');
  }

  if (!Number.isFinite(size) || size < 0) {
    throw new Error(GPX_READ_ERROR_MESSAGE);
  }

  if (size > MAX_GPX_BYTES) {
    throw new Error('GPX 파일이 너무 큽니다. (최대 20 MB)');
  }
};
