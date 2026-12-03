import type { GeoPoint } from './GeoPoint';

/** 좌표가 있는 현장 사진 (Wikimedia Commons) */
export interface Photo {
  /** `commons/<pageid>` */
  id: string;
  /** 파일 제목 (`File:` 접두사·확장자 제거) */
  title: string;
  /** 촬영 위치 */
  point: GeoPoint;
  /** 미리보기 이미지 URL (가로 약 640px) */
  thumbnailUrl: string;
  /** 원본 가로·세로 (px) */
  width: number;
  height: number;
  /** Commons 파일 설명 페이지 URL */
  pageUrl: string;
  /** 저작자 (HTML 제거된 평문). 알 수 없으면 빈 문자열 */
  author: string;
  /** 라이선스 약칭 (예: CC BY-SA 4.0). 알 수 없으면 빈 문자열 */
  license: string;
  licenseUrl?: string;
  /** 설명 (HTML 제거된 평문) */
  description?: string;
  /** 촬영 일시 원문 (형식 불규칙) */
  takenAt?: string;
}
