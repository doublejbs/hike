/** 경유점 자리를 따라 움직이는 시간표 배열 (머묾 F27·숙박 F30). 경유점 추가·삭제·뒤집기 때 함께 움직인다 */
export interface TimetableWaypointSlots {
  stayMinutes: number[];
  overnights: (string | null)[];
}
