import { useRef } from 'react';
import type { FeaturedCourse } from '@shared/model/FeaturedCourse';
import { FLYTHROUGH_SLIDER_STEPS } from '@mobile/util/MobileCoursePreview';
import { useMobileCoursePreviewState } from './useMobileCoursePreviewState';

interface Props {
  course: FeaturedCourse;
  onBack: () => void;
  onSignIn: () => void;
}

/**
 * 앱 코스 미리 보기 (docs/MobileSpec.md 18): 전체 화면 3D 지도, 왼쪽 위 "‹ 목록"·코스 이름,
 * 아래 시트에 산 이름·지표·소개와 "가상 등산"·로그인 버튼. 가상 등산 중에는 시트 대신 재생·진행 막대·끝내기 줄을 보인다
 */
export const MobileCoursePreviewView = ({ course, onBack, onSignIn }: Props) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const {
    statsText,
    isMapReady,
    isFlying,
    isPlaying,
    sliderValue,
    handleStartFlythrough,
    handleTogglePlaying,
    handleSeek,
    handleStopFlythrough,
  } = useMobileCoursePreviewState(course, containerRef);

  return (
    <section className="m-hiking m-course-preview" aria-labelledby="m-course-preview-title">
      <div className="m-hiking-map">
        <div className="m-hiking-map__canvas" ref={containerRef} aria-label="코스 지도" role="region" />
      </div>
      <header className="m-detail-header">
        <button type="button" className="m-detail-header__back" onClick={onBack} aria-label="코스 목록으로 돌아가기">
          ‹ 목록
        </button>
        <h1 className="m-detail-header__title" id="m-course-preview-title">
          {course.title}
        </h1>
      </header>
      {isFlying ? (
        <div className="m-hiking-sheet m-flythrough-bar" role="group" aria-label="가상 등산">
          <button
            type="button"
            className="m-hiking-footer__button m-flythrough-bar__play"
            onClick={handleTogglePlaying}
            aria-label={isPlaying ? '일시 정지' : '재생'}
          >
            {isPlaying ? '일시 정지' : '재생'}
          </button>
          <input
            className="m-flythrough-bar__slider"
            type="range"
            min={0}
            max={FLYTHROUGH_SLIDER_STEPS}
            value={sliderValue}
            onChange={handleSeek}
            aria-label="가상 등산 진행"
          />
          <button type="button" className="m-hiking-footer__button" onClick={handleStopFlythrough}>
            끝내기
          </button>
        </div>
      ) : (
        <div className="m-hiking-sheet m-course-sheet">
          <p className="m-course-sheet__mountain">{course.plan.mountain.name}</p>
          <p className="m-course-sheet__stats num">{statsText}</p>
          <p className="m-course-sheet__summary">{course.summary}</p>
          <div className="m-course-sheet__actions">
            <button
              type="button"
              className="btn btn--primary m-course-sheet__fly"
              onClick={handleStartFlythrough}
              disabled={!isMapReady}
            >
              가상 등산
            </button>
            <button type="button" className="btn m-course-sheet__login" onClick={onSignIn}>
              로그인하고 내 계획 보기
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
