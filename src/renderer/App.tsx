import { lazy, Suspense } from 'react';
import { AccountSplashView } from './ui/account/AccountSplashView';
import { AccountDeleteDialogView } from '@renderer/ui/account/AccountDeleteDialogView';
import { LoginDialogView } from './ui/account/LoginDialogView';
import { SetupGuideView } from './ui/account/SetupGuideView';
import { useAccountGateState } from './ui/account/useAccountGateState';
import { useIsCompactViewport } from './ui/shell/useIsCompactViewport';

// 지도(MapLibre·three.js)를 포함한 본 화면은 세션 확인이 끝난 뒤 불러온다
const AppShellView = lazy(async () => ({ default: (await import('./ui/shell/AppShellView')).AppShellView }));
// 좁은 화면(F33)은 인기 코스 미리 보기 셸
const CompactShellView = lazy(async () => ({
  default: (await import('./ui/compact/CompactShellView')).CompactShellView,
}));

/**
 * 앱 게이트 (F12-A): 서버 설정 오류 → 설정 안내, 세션 확인 중 → 대기 화면, 그 밖(비로그인·로그인 중·로그인됨) → 본 화면.
 * 로그인은 본 화면 위 로그인 창에서 한다. 로그아웃·계정 전환이면 본 화면을 새로 마운트하고, 비로그인 → 로그인은 유지한다.
 */
export const App = () => {
  const { isChecking, shellKey, isShellInert, configResult } = useAccountGateState();
  const isCompact = useIsCompactViewport();

  if (!configResult.ok) {
    return <SetupGuideView issues={configResult.issues} />;
  }

  if (isChecking) {
    return <AccountSplashView message="로그인 상태를 확인하는 중입니다" />;
  }

  return (
    <>
      <div className="shell-host" inert={isShellInert}>
        <Suspense fallback={<AccountSplashView message="화면을 준비하는 중입니다" />}>
          {isCompact ? <CompactShellView key={shellKey} /> : <AppShellView key={shellKey} />}
        </Suspense>
      </div>
      <LoginDialogView />
      <AccountDeleteDialogView />
    </>
  );
};
