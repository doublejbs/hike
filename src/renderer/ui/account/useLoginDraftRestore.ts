import { useEffect } from 'react';
import { restoreRouteAfterLogin } from '@renderer/service/LoginDraftService';

/** 본 화면이 마운트될 때 한 번: 웹 소셜 로그인(페이지 이동) 전에 그리던 경로가 보관되어 있으면 다시 연다 */
export const useLoginDraftRestore = () => {
  useEffect(() => {
    void restoreRouteAfterLogin();
  }, []);
};
