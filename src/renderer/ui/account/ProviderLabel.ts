import { AuthProvider } from '@shared/cloud/AuthProvider';

/** 로그인 버튼에 보여 줄 공급자 이름 (로고 이미지는 쓰지 않는다) */
export const PROVIDER_LABELS: Record<AuthProvider, string> = {
  [AuthProvider.GOOGLE]: 'Google',
  [AuthProvider.KAKAO]: '카카오',
  [AuthProvider.GITHUB]: 'GitHub',
  [AuthProvider.APPLE]: 'Apple',
};

/** 로그인 버튼 문구 (조사가 공급자마다 달라 통째로 둔다) */
export const PROVIDER_CONTINUE_LABELS: Record<AuthProvider, string> = {
  [AuthProvider.GOOGLE]: 'Google로 계속하기',
  [AuthProvider.KAKAO]: '카카오로 계속하기',
  [AuthProvider.GITHUB]: 'GitHub으로 계속하기',
  [AuthProvider.APPLE]: 'Apple로 계속하기',
};

/** 버튼 앞에 두는 한 글자 표식 */
export const PROVIDER_MONOGRAMS: Record<AuthProvider, string> = {
  [AuthProvider.GOOGLE]: 'G',
  [AuthProvider.KAKAO]: 'K',
  [AuthProvider.GITHUB]: 'GH',
  [AuthProvider.APPLE]: 'A',
};
