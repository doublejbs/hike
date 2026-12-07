const ROOT_ELEMENT_ID = 'root';

/** 렌더러 대신 #root에 안내 문구를 보여준다 (시작 실패·실행 불가 환경 — 웹·모바일 진입점 공용) */
export const showStartupMessage = (message: string): void => {
  const root = document.getElementById(ROOT_ELEMENT_ID);

  if (!root) {
    return;
  }

  const paragraph = document.createElement('p');

  paragraph.className = 'startup-message';
  paragraph.setAttribute('role', 'alert');
  paragraph.textContent = message;
  root.replaceChildren(paragraph);
};
