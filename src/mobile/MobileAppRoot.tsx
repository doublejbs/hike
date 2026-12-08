import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@renderer/style/Tokens.css';
import '@renderer/style/Base.css';
import '@renderer/style/Account.css';
import '@renderer/style/Toast.css';
import '@renderer/style/FieldReport.css';
import './style/Mobile.css';
import { MobileApp } from './MobileApp';

// 데스크탑 타이틀바·패널·인스펙터·고도 도크 CSS는 불러오지 않는다 (docs/MobileSpec.md 11.5)
const container = document.getElementById('root');

if (!container) {
  throw new Error('루트 요소(#root)를 찾을 수 없습니다.');
}

createRoot(container).render(
  <StrictMode>
    <MobileApp />
  </StrictMode>,
);
