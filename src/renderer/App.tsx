import { lazy, Suspense } from 'react';
import { AccountStatus } from './model/AccountStatus';
import { AccountSplashView } from './ui/account/AccountSplashView';
import { LoginView } from './ui/account/LoginView';
import { SetupGuideView } from './ui/account/SetupGuideView';
import { useAccountGateState } from './ui/account/useAccountGateState';

// 지도(MapLibre·three.js)를 포함한 본 화면은 로그인한 뒤에만 불러온다
const AppShellView = lazy(async () => ({ default: (await import('./ui/shell/AppShellView')).AppShellView }));

/**
 * 앱 게이트: 서버 설정 오류 → 설정 안내, 세션 확인 중 → 대기 화면, 세션 없음 → 로그인 화면, 로그인됨 → 본 화면.
 * 로그인 전에는 본 화면(지도·데이터 요청)을 마운트하지 않는다. 계정이 바뀌면 본 화면을 새로 마운트한다.
 */
export const App = () => {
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
        <AppShellView key={userId} />
      </Suspense>
    );
  }

  return <LoginView />;
};
