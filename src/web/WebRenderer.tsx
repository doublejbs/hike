import './style/WebPlatform.css';
import { createWebHikeApi } from './WebHikeApi';

const ROOT_ELEMENT_ID = 'root';
const STARTUP_FAILED_MESSAGE =
  '앱을 시작하지 못했습니다. 페이지를 새로 고치거나 다른 브라우저에서 열어 주세요.';
const INSECURE_CONTEXT_MESSAGE =
  'Ridgeline 웹 버전은 https 주소 또는 localhost에서만 실행할 수 있습니다. https 주소로 다시 열어 주세요.';

/** 렌더러 대신 #root에 안내 문구를 보여준다 (시작 실패·실행 불가 환경) */
const showStartupMessage = (message: string): void => {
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

/** 사이트 데이터(계획)를 브라우저가 임의로 지우지 않도록 영구 저장을 요청한다. 거절·미지원·실패는 무시한다 */
const requestPersistentStorage = async (): Promise<void> => {
  try {
    await navigator.storage?.persist?.();
  } catch {
    // 영구 저장은 선택 사항이다
  }
};

/**
 * 웹 진입점: 브라우저 구현 HikeApi를 window.hike로 주입한 뒤 데스크탑과 같은 렌더러(@renderer/Renderer — 스타일·App 렌더)를 불러온다.
 * App이 마운트 즉시 window.hike를 쓰므로 주입이 끝난 다음에 동적으로 불러온다.
 * 플랫폼 차이는 이 주입과 index.html 루트의 data-platform="web"(WebPlatform.css)에만 둔다.
 * 보안 컨텍스트(https·localhost)가 아니면 시작하지 않고 안내 문구를 보여준다.
 */
const startWebApp = async (): Promise<void> => {
  if (!window.isSecureContext) {
    showStartupMessage(INSECURE_CONTEXT_MESSAGE);

    return;
  }

  void requestPersistentStorage();

  try {
    window.hike = await createWebHikeApi();
    await import('@renderer/Renderer');
  } catch (error) {
    console.error('[RIDGELINE] 웹 앱을 시작하지 못했습니다.', error);
    showStartupMessage(STARTUP_FAILED_MESSAGE);
  }
};

void startWebApp();
