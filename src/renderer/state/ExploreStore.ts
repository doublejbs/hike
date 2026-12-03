import { create } from 'zustand';
import type { GeocodeResult } from '@shared/model/GeocodeResult';
import type { Mountain } from '@shared/model/Mountain';
import type { TrailNetwork } from '@shared/model/TrailNetwork';
import type { WeatherForecast } from '@shared/model/WeatherForecast';
import type { TrailGraph } from '@shared/domain/route/TrailGraph';
import { LoadState } from '@renderer/model/LoadState';

interface ExploreState {
  mountain: Mountain | null;
  network: TrailNetwork | null;
  graph: TrailGraph | null;
  networkState: LoadState;
  weather: WeatherForecast | null;
  weatherState: LoadState;
  query: string;
  searchResults: GeocodeResult[];
  searchState: LoadState;
  setMountain: (mountain: Mountain | null) => void;
  setNetwork: (network: TrailNetwork | null, graph: TrailGraph | null, state: LoadState) => void;
  setNetworkState: (state: LoadState) => void;
  setWeather: (weather: WeatherForecast | null, state: LoadState) => void;
  setQuery: (query: string) => void;
  setSearch: (results: GeocodeResult[], state: LoadState) => void;
  /** 로그아웃·계정 전환 시 선택한 산과 조회 결과를 비운다 */
  resetExplore: () => void;
}

const INITIAL_EXPLORE = {
  mountain: null,
  network: null,
  graph: null,
  networkState: LoadState.IDLE,
  weather: null,
  weatherState: LoadState.IDLE,
  query: '',
  searchResults: [],
  searchState: LoadState.IDLE,
};

export const useExploreStore = create<ExploreState>()((set) => ({
  ...INITIAL_EXPLORE,
  setMountain: (mountain) => set({ mountain }),
  setNetwork: (network, graph, networkState) => set({ network, graph, networkState }),
  setNetworkState: (networkState) => set({ networkState }),
  setWeather: (weather, weatherState) => set({ weather, weatherState }),
  setQuery: (query) => set({ query }),
  setSearch: (searchResults, searchState) => set({ searchResults, searchState }),
  resetExplore: () => set(INITIAL_EXPLORE),
}));
