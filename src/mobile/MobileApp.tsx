import { lazy, Suspense } from 'react';
import { AccountStatus } from '@renderer/model/AccountStatus';
import { AccountSplashView } from '@renderer/ui/account/AccountSplashView';
import { LoginView } from '@renderer/ui/account/LoginView';
import { SetupGuideView } from '@renderer/ui/account/SetupGuideView';
import { useAccountGateState } from '@renderer/ui/account/useAccountGateState';

// 지도(MapLibre)를 포함한 모바일 셸은 로그인한 뒤에만 불러온다
const MobileShellView = lazy(async () => ({
  default: (await import('./ui/shell/MobileShellView')).MobileShellView,
}));

/**
 * 모바일 앱 게이트: 데스크탑·웹 App과 같은 순서(설정 안내 → 확인 중 → 로그인 → 본 화면)이고 본 화면만 모바일 셸이다.
 * 계정이 바뀌면 사용자 id를 key로 셸을 새로 마운트한다.
 */
export const MobileApp = () => {
  const { status, userId, configResult } = useAccountGateState();

  if (!configResult.ok) {
    return <SetupGuideView issues={configResult.issues} />;
  }

  if (status === AccountStatus.CHECKING) {
    return <AccountSplashView message="로그인 상태를 확인하는 중입니다" />;
  }

  if (status === AccountStatus.SIGNED_IN && userId !== null) {
    return (
      <Suspense fallback={<AccountSplashView message="화면을 준비하는 중입니다" />}>
        <MobileShellView key={userId} />
      </Suspense>
    );
  }

  return <LoginView />;
};
