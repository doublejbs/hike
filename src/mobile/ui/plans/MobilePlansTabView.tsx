import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { MobileCourseListView } from '@mobile/ui/courses/MobileCourseListView';
import { MobilePlanListView } from './MobilePlanListView';
import { useMobilePlansTabState } from './useMobilePlansTabState';

interface Props {
  onOpenPlan: (planId: string) => void;
  /** 비로그인일 때 인기 코스 미리 보기를 연다 */
  onOpenCourse: (course: FeaturedCourse) => void;
}

/** 계획 탭: 머리 + 목록 본문(불러오는 중·빈 목록·실패·목록). 비로그인이면 로그인 안내 아래에 인기 코스 목록 */
export const MobilePlansTabView = ({ onOpenPlan, onOpenCourse }: Props) => {
  const { status, rows, offlineNotice, canRetryOnline, handleRetry, handleOpenLogin } = useMobilePlansTabState();

  return (
    <section className="m-screen" aria-labelledby="m-plans-title">
      <header className="m-header">
        <h1 className="m-header__title" id="m-plans-title">
          계획
        </h1>
      </header>
      <div className="m-screen__body">
        <MobilePlanListView
          status={status}
          rows={rows}
          offlineNotice={offlineNotice}
          canRetryOnline={canRetryOnline}
          onRetry={handleRetry}
          onOpenPlan={onOpenPlan}
          onSignIn={handleOpenLogin}
        />
        {status === MobilePlanListStatus.SIGNED_OUT && <MobileCourseListView onOpenCourse={onOpenCourse} />}
      </div>
    </section>
  );
};
