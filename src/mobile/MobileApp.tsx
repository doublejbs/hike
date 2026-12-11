import { lazy, Suspense } from 'react';
import { AccountDeleteDialogView } from '@renderer/ui/account/AccountDeleteDialogView';
import { AccountSplashView } from '@renderer/ui/account/AccountSplashView';
import { LoginDialogView } from '@renderer/ui/account/LoginDialogView';
import { SetupGuideView } from '@renderer/ui/account/SetupGuideView';
import { useAccountGateState } from '@renderer/ui/account/useAccountGateState';

// 지도(MapLibre)를 포함한 모바일 셸은 세션 확인이 끝난 뒤 불러온다
const MobileShellView = lazy(async () => ({
  default: (await import('./ui/shell/MobileShellView')).MobileShellView,
}));

/**
 * 모바일 앱 게이트: 데스크탑·웹 App과 같은 순서(설정 안내 → 확인 중 → 본 화면, 로그인은 로그인 창)이고 본 화면만 모바일 셸이다.
 * 로그아웃·계정 전환이면 셸을 새로 마운트하고, 비로그인 → 로그인은 유지한다 (F12-A).
 */
export const MobileApp = () => {
  const { isChecking, shellKey, isShellInert, configResult } = useAccountGateState();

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
          <MobileShellView key={shellKey} />
        </Suspense>
      </div>
      <LoginDialogView />
      <AccountDeleteDialogView />
    </>
  );
};
