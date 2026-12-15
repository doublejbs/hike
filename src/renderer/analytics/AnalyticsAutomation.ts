/** 자동화 여부를 읽는 데 필요한 navigator의 부분 */
export interface AutomationSignals {
  webdriver?: boolean;
  userAgent?: string;
}

const AUTOMATION_USER_AGENT_PATTERN = /headless|bot\b|crawler|spider|lighthouse|vercel-screenshot|prerender/i;

/**
 * 자동화 브라우저(배포 미리 보기 캡처, 크롤러, 테스트 도구)인지 본다 (F34).
 * 스스로 밝히는 신호(navigator.webdriver, User-Agent)만 보므로 숨기는 도구는 걸러지지 않는다 (순수 함수 — 테스트 대상)
 */
export const isAutomatedBrowser = (signals: AutomationSignals | null | undefined): boolean => {
  if (!signals) {
    return false;
  }

  if (signals.webdriver === true) {
    return true;
  }

  return AUTOMATION_USER_AGENT_PATTERN.test(signals.userAgent ?? '');
};
