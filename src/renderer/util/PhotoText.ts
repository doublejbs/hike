import type { Photo } from '@shared/model/Photo';

const UNKNOWN_AUTHOR = '저작자 미상';
const UNKNOWN_LICENSE = '라이선스 정보 없음';

export const formatPhotoAuthor = (photo: Photo): string => photo.author || UNKNOWN_AUTHOR;

export const formatPhotoLicense = (photo: Photo): string => photo.license || UNKNOWN_LICENSE;

/** 사진을 보여주는 모든 곳에 붙이는 저작자 · 라이선스 표기 */
export const formatPhotoAttribution = (photo: Photo): string =>
  `${formatPhotoAuthor(photo)} · ${formatPhotoLicense(photo)}`;

export const formatPhotoResolution = (photo: Photo): string =>
  photo.width > 0 && photo.height > 0 ? `${photo.width} × ${photo.height} px` : '—';
