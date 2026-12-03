import { InspectorTab } from '@renderer/model/InspectorTab';
import { useExploreStore } from '@renderer/state/ExploreStore';
import { useUiStore } from '@renderer/state/UiStore';
import { ObjectTabView } from './ObjectTabView';
import { RouteTabView } from './RouteTabView';
import { WeatherTabView } from './WeatherTabView';

const TABS: Array<{ id: InspectorTab; label: string; code: string }> = [
  { id: InspectorTab.ROUTE, label: '경로', code: 'RTE' },
  { id: InspectorTab.OBJECT, label: '객체', code: 'OBJ' },
  { id: InspectorTab.WEATHER, label: '기상', code: 'WX' },
];

/** 우측 Object Inspector — 탭: 경로 / 객체 / 기상 */
export const InspectorView = () => {
  const activeTab = useUiStore((state) => state.inspectorTab);
  const setInspectorTab = useUiStore((state) => state.setInspectorTab);
  const hasMountain = useExploreStore((state) => state.mountain !== null);

  return (
    <aside className="side-panel side-panel--right" aria-label="인스펙터">
      <div className="tabs" role="tablist" aria-label="인스펙터 탭">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`inspector-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            aria-controls="inspector-panel"
            className={`tabs__tab${activeTab === tab.id ? ' tabs__tab--active' : ''}`}
            onClick={() => setInspectorTab(tab.id)}
          >
            {tab.label}
            <span className="tabs__code num">{tab.code}</span>
          </button>
        ))}
        <span className={`tabs__status${hasMountain ? ' tabs__status--live' : ''}`}>
          <span className={`status-dot status-dot--${hasMountain ? 'ready' : 'idle'}`} />
          {hasMountain ? 'LIVE' : 'IDLE'}
        </span>
      </div>
      <div
        className="side-panel__scroll"
        id="inspector-panel"
        role="tabpanel"
        aria-labelledby={`inspector-tab-${activeTab}`}
      >
        {activeTab === InspectorTab.ROUTE ? <RouteTabView /> : null}
        {activeTab === InspectorTab.OBJECT ? <ObjectTabView /> : null}
        {activeTab === InspectorTab.WEATHER ? <WeatherTabView /> : null}
      </div>
    </aside>
  );
};
