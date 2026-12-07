/**
 * 동서트레일 시범운영 구간 정보 (F19)
 * 출처: 산림청 숲나들e 동서트레일 "2026 시범운영 구간 코스정보"(ewt_course.pdf, 2026-10-01 기준)에서 사람이 옮겨 적었다.
 * via = PDF 원 안의 지점 목록(첫 항목 = 시작, 마지막 = 끝), regions = "시·군·구" 줄.
 */
import type { GeoPoint } from '../../src/shared/model/GeoPoint';

/** 노선도·코스정보 기준일 */
export const EAST_WEST_TRAIL_REFERENCE_DATE = '2026-10-01';

export interface EastWestTrailSectionInfo {
  number: number;
  via: string[];
  officialKm: number;
  regions: string[];
  /** 구간 시작 지점의 실제 좌표 — 있으면 경계를 이 점 근처에서 자른다 (아직 없음) */
  startAnchor?: GeoPoint;
}

/** 연속한 구간 묶음 (묶음 사이는 미개통이라 노선이 끊겨 있다) */
export interface EastWestTrailGroup {
  firstNumber: number;
  lastNumber: number;
}

export const EAST_WEST_TRAIL_GROUPS: EastWestTrailGroup[] = [
  { firstNumber: 1, lastNumber: 14 },
  { firstNumber: 20, lastNumber: 22 },
  { firstNumber: 32, lastNumber: 36 },
  { firstNumber: 46, lastNumber: 55 },
];

export const EAST_WEST_TRAIL_SECTIONS: EastWestTrailSectionInfo[] = [
  {
    number: 1,
    via: ['안면도 자연휴양림', '안면도 수목원', '방포해수욕장', '백사장항'],
    officialKm: 15.9,
    regions: ['태안군'],
  },
  { number: 2, via: ['백사장항', '청포대해수욕장', '몽산포해수욕장'], officialKm: 14.6, regions: ['태안군'] },
  {
    number: 3,
    via: ['몽산포해수욕장', '진산리해변', '태안읍행정복지센터'],
    officialKm: 13.7,
    regions: ['태안군'],
  },
  {
    number: 4,
    via: ['태안읍행정복지센터', '흥주사', '오석산', '팔봉산주차장'],
    officialKm: 14.7,
    regions: ['태안군', '서산시'],
  },
  {
    number: 5,
    via: ['팔봉산주차장', '금강산', '풍전저수지', '부춘산', '율목리마을'],
    officialKm: 20.4,
    regions: ['서산시'],
  },
  {
    number: 6,
    via: ['율목리마을', '간대산', '안국사지', '성당초등학교', '삼웅2리마을회관'],
    officialKm: 14,
    regions: ['서산시', '당진시'],
  },
  {
    number: 7,
    via: ['삼웅2리마을회관', '팔중리마을회관', '보원사지', '용현리'],
    officialKm: 16.6,
    regions: ['당진시', '서산시'],
  },
  {
    number: 8,
    via: ['용현리', '내포문화숲길예산센터', '옥계리', '대치리', '충의사'],
    officialKm: 20.6,
    regions: ['서산시', '예산군'],
  },
  {
    number: 9,
    via: ['충의사', '뫼넘이고개', '용봉산입구', '이응노생가기념관'],
    officialKm: 11.5,
    regions: ['예산군', '홍성군'],
  },
  {
    number: 10,
    via: ['이응노생가기념관', '홍천문화마을', '살포쟁이고개', '맞고개', '내포문화숲길홍성센터'],
    officialKm: 11.7,
    regions: ['홍성군'],
  },
  {
    number: 11,
    via: ['내포문화숲길홍성센터', '척괴마을', '광천읍', '오서산상담마을'],
    officialKm: 15.4,
    regions: ['홍성군'],
  },
  {
    number: 12,
    via: ['오서산상담마을', '내원사', '기러기재', '대현1리마을회관'],
    officialKm: 15.8,
    regions: ['홍성군'],
  },
  {
    number: 13,
    via: ['대현1리마을회관', '산성리', '위라1리마을회관'],
    officialKm: 17.6,
    regions: ['홍성군', '청양군'],
  },
  {
    number: 14,
    via: ['위라1리마을회관', '금자봉', '국사봉', '대룡1리'],
    officialKm: 19,
    regions: ['청양군', '공주시'],
  },
  {
    number: 20,
    via: ['봉산동버스기점', '문평동', '신탄진동', '삼정생태공원'],
    officialKm: 14.7,
    regions: ['대전시'],
  },
  {
    number: 21,
    via: ['삼정생태공원', '계족산성', '절고개', '대청호자연생태관'],
    officialKm: 20.6,
    regions: ['대전시'],
  },
  {
    number: 22,
    via: ['대청호자연생태관', '주산동', '신상동', '신촌동', '대정리'],
    officialKm: 19.4,
    regions: ['대전시'],
  },
  { number: 32, via: ['태성리', '유하리', '행촌리', '삼풍리'], officialKm: 16.2, regions: ['괴산군'] },
  {
    number: 33,
    via: ['삼풍리', '분지제', '분지리', '평전치', '하내리'],
    officialKm: 19,
    regions: ['괴산군', '문경시'],
  },
  {
    number: 34,
    via: ['하내리', '가은읍', '갈전리', '수예리마을회관'],
    officialKm: 12.1,
    regions: ['문경시'],
  },
  {
    number: 35,
    via: ['수예리마을회관', '안용2리', '양범리', '대조못', '모전동'],
    officialKm: 19.6,
    regions: ['문경시', '상주시'],
  },
  {
    number: 36,
    via: ['모전동', '점촌2동', '의곡리', '율곡2리', '이목리'],
    officialKm: 17.4,
    regions: ['문경시'],
  },
  {
    number: 46,
    via: ['의풍1리마을회관', '강변방면', '남대교', '오전리', '오전약수관광지주차장'],
    officialKm: 16.8,
    regions: ['단양군', '영주시', '봉화군'],
  },
  {
    number: 47,
    via: ['오전약수관광지주차장', '박달령', '주실령', '도심3리마을회관', '애당교'],
    officialKm: 18.2,
    regions: ['봉화군'],
  },
  {
    number: 48,
    via: ['애당교', '거포재', '한국산림과학고', '춘양면사무소'],
    officialKm: 10.9,
    regions: ['봉화군'],
  },
  {
    number: 49,
    via: ['춘양면사무소', '구영재골', '새장골', '아홉사리봉', '현동삼거리'],
    officialKm: 10.2,
    regions: ['봉화군'],
  },
  {
    number: 50,
    via: ['현동삼거리', '현동3리마을회관', '분천1리마을회관', '길이박골', '풍애교', '분천역'],
    officialKm: 15.4,
    regions: ['봉화군'],
  },
  {
    number: 51,
    via: ['분천역', '척구마을', '승부역', '원곡교'],
    officialKm: 16.5,
    regions: ['봉화군', '울진군'],
  },
  {
    number: 52,
    via: ['원곡교', '쌍전리', '큰넓재', '한나무재', '소광리'],
    officialKm: 12.2,
    regions: ['울진군'],
  },
  {
    number: 53,
    via: ['소광리', '너삼밭재', '찬물내기', '바릿재', '두천리'],
    officialKm: 13.2,
    regions: ['울진군'],
  },
  { number: 54, via: ['두천1리', '흥륜사', '보부천상부계곡', '중섬교'], officialKm: 15, regions: ['울진군'] },
  {
    number: 55,
    via: ['중섬교', '찬물내기', '막금마을', '수곡대교', '망양정해수욕장'],
    officialKm: 20,
    regions: ['울진군'],
  },
];
