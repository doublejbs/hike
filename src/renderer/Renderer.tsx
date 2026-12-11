import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style/Tokens.css';
import './style/Base.css';
import './style/Shell.css';
import './style/Toast.css';
import './style/Panels.css';
import './style/Map.css';
import './style/Compact.css';
import './style/Inspector.css';
import './style/Profile.css';
import './style/Account.css';
import './style/Billing.css';
import './style/FieldReport.css';
import './style/PlanShare.css';
import { App } from './App';

const container = document.getElementById('root');

if (!container) {
  throw new Error('루트 요소(#root)를 찾을 수 없습니다.');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
