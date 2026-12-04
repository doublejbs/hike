import type { Mountain } from '../model/Mountain';

/**
 * 큐레이션된 한국 명산 목록. 좌표는 최고봉(정상) 기준이며 OSM 정상 노드와 대조했다.
 * 고도는 국토지리정보원 공식 표기를 따른다.
 * 한 줄에 산 하나를 두는 표 형식을 유지한다.
 */
// prettier-ignore
export const CURATED_MOUNTAINS: Mountain[] = [
  { id: 'bukhansan', name: '북한산', nameEn: 'Bukhansan · 백운대', elevation: 836, region: '서울·경기', summit: { lat: 37.6586, lng: 126.978 } },
  { id: 'dobongsan', name: '도봉산', nameEn: 'Dobongsan · 자운봉', elevation: 740, region: '서울·경기', summit: { lat: 37.699, lng: 127.0154 } },
  { id: 'suraksan', name: '수락산', nameEn: 'Suraksan · 주봉', elevation: 638, region: '서울·경기', summit: { lat: 37.6993, lng: 127.0813 } },
  { id: 'gwanaksan', name: '관악산', nameEn: 'Gwanaksan · 연주대', elevation: 629, region: '서울·경기', summit: { lat: 37.4448, lng: 126.9646 } },
  { id: 'inwangsan', name: '인왕산', nameEn: 'Inwangsan', elevation: 338, region: '서울', summit: { lat: 37.585, lng: 126.9579 } },
  { id: 'unaksan', name: '운악산', nameEn: 'Unaksan · 비로봉', elevation: 935, region: '경기', summit: { lat: 37.8787, lng: 127.3229 } },
  { id: 'myeongseongsan', name: '명성산', nameEn: 'Myeongseongsan', elevation: 922, region: '강원', summit: { lat: 38.1043, lng: 127.3381 } },
  { id: 'seoraksan', name: '설악산', nameEn: 'Seoraksan · 대청봉', elevation: 1708, region: '강원', summit: { lat: 38.1192, lng: 128.4653 } },
  { id: 'odaesan', name: '오대산', nameEn: 'Odaesan · 비로봉', elevation: 1563, region: '강원', summit: { lat: 37.7934, lng: 128.5434 } },
  { id: 'bangtaesan', name: '방태산', nameEn: 'Bangtaesan · 주억봉', elevation: 1444, region: '강원', summit: { lat: 37.8883, lng: 128.3902 } },
  { id: 'gariwangsan', name: '가리왕산', nameEn: 'Gariwangsan', elevation: 1561, region: '강원', summit: { lat: 37.4614, lng: 128.5634 } },
  { id: 'chiaksan', name: '치악산', nameEn: 'Chiaksan · 비로봉', elevation: 1288, region: '강원', summit: { lat: 37.3651, lng: 128.0556 } },
  { id: 'dutasan', name: '두타산', nameEn: 'Dutasan', elevation: 1353, region: '강원', summit: { lat: 37.4266, lng: 129.0044 } },
  { id: 'taebaeksan', name: '태백산', nameEn: 'Taebaeksan · 장군봉', elevation: 1567, region: '강원', summit: { lat: 37.0986, lng: 128.9162 } },
  { id: 'sobaeksan', name: '소백산', nameEn: 'Sobaeksan · 비로봉', elevation: 1439, region: '충북·경북', summit: { lat: 36.9575, lng: 128.4849 } },
  { id: 'woraksan', name: '월악산', nameEn: 'Woraksan · 영봉', elevation: 1097, region: '충북', summit: { lat: 36.8861, lng: 128.1058 } },
  { id: 'songnisan', name: '속리산', nameEn: 'Songnisan · 천왕봉', elevation: 1058, region: '충북·경북', summit: { lat: 36.5432, lng: 127.8709 } },
  { id: 'daedunsan', name: '대둔산', nameEn: 'Daedunsan · 마천대', elevation: 878, region: '전북·충남', summit: { lat: 36.1246, lng: 127.3205 } },
  { id: 'hwangaksan', name: '황악산', nameEn: 'Hwangaksan', elevation: 1111, region: '충북·경북', summit: { lat: 36.118, lng: 127.9668 } },
  { id: 'minjujisan', name: '민주지산', nameEn: 'Minjujisan', elevation: 1242, region: '충북', summit: { lat: 36.0398, lng: 127.8493 } },
  { id: 'deogyusan', name: '덕유산', nameEn: 'Deogyusan · 향적봉', elevation: 1614, region: '전북·경남', summit: { lat: 35.86, lng: 127.7465 } },
  { id: 'gayasan', name: '가야산', nameEn: 'Gayasan · 상왕봉', elevation: 1430, region: '경북·경남', summit: { lat: 35.8236, lng: 128.1206 } },
  { id: 'geumosan', name: '금오산', nameEn: 'Geumosan · 현월봉', elevation: 976, region: '경북', summit: { lat: 36.0917, lng: 128.3002 } },
  { id: 'juwangsan', name: '주왕산', nameEn: 'Juwangsan · 주봉', elevation: 721, region: '경북', summit: { lat: 36.3894, lng: 129.1624 } },
  { id: 'hwangmaesan', name: '황매산', nameEn: 'Hwangmaesan', elevation: 1113, region: '경남', summit: { lat: 35.4942, lng: 127.9746 } },
  { id: 'jirisan', name: '지리산', nameEn: 'Jirisan · 천왕봉', elevation: 1915, region: '경남·전남·전북', summit: { lat: 35.337, lng: 127.7306 } },
  { id: 'geumjeongsan', name: '금정산', nameEn: 'Geumjeongsan · 고당봉', elevation: 801, region: '부산·경남', summit: { lat: 35.2801, lng: 129.0506 } },
  { id: 'naejangsan', name: '내장산', nameEn: 'Naejangsan · 신선봉', elevation: 763, region: '전북', summit: { lat: 35.4783, lng: 126.889 } },
  { id: 'mudeungsan', name: '무등산', nameEn: 'Mudeungsan · 천왕봉', elevation: 1187, region: '광주·전남', summit: { lat: 35.1244, lng: 127.0091 } },
  { id: 'wolchulsan', name: '월출산', nameEn: 'Wolchulsan · 천황봉', elevation: 809, region: '전남', summit: { lat: 34.7666, lng: 126.704 } },
  { id: 'cheongwansan', name: '천관산', nameEn: 'Cheongwansan · 연대봉', elevation: 723, region: '전남', summit: { lat: 34.5317, lng: 126.9197 } },
  { id: 'hallasan', name: '한라산', nameEn: 'Hallasan', elevation: 1947, region: '제주', summit: { lat: 33.3614, lng: 126.5294 } },
];
