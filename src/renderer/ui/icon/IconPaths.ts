import { IconName } from './IconName';

/** 16×16 viewBox 기준 아이콘 획. fill이면 채움, 아니면 1.5px 선 */
interface IconStroke {
  d: string;
  fill?: boolean;
}

const CLOUD_HIGH = 'M4.5 9.5 H11.5 A2.8 2.8 0 0 0 11 4 A3.8 3.8 0 0 0 3.8 5.3 A2.2 2.2 0 0 0 4.5 9.5 Z';
const STAR_OUTLINE = 'M8 1.9 L9.85 5.65 L14 6.25 L11 9.17 L11.7 13.3 L8 11.35 L4.3 13.3 L5 9.17 L2 6.25 L6.15 5.65 Z';
const CIRCLE_FULL = 'M8 2.5 A5.5 5.5 0 1 1 8 13.5 A5.5 5.5 0 1 1 8 2.5 Z';

export const ICON_PATHS: Record<IconName, IconStroke[]> = {
  [IconName.MOUNTAIN]: [{ d: 'M1.5 13.5 L6 5 L9 10.5 L11 7.5 L14.5 13.5 Z' }],
  [IconName.PEAK]: [{ d: 'M8 3 L13.5 13 H2.5 Z' }],
  [IconName.HUT]: [{ d: 'M2.5 7.5 L8 3 L13.5 7.5 M4 6.5 V13 H12 V6.5 M7 13 V10 H9 V13' }],
  [IconName.SHELTER]: [{ d: 'M2 8 L8 3.5 L14 8 M4 7 V13 M12 7 V13 M2 13 H14' }],
  [IconName.SPRING]: [{ d: 'M8 2.5 C8 2.5 12 7.2 12 9.8 A4 4 0 0 1 4 9.8 C4 7.2 8 2.5 8 2.5 Z' }],
  [IconName.VIEWPOINT]: [
    { d: 'M1.5 8 C3.5 4.5 12.5 4.5 14.5 8 C12.5 11.5 3.5 11.5 1.5 8 Z' },
    { d: 'M8 6.2 A1.8 1.8 0 1 1 8 9.8 A1.8 1.8 0 1 1 8 6.2 Z', fill: true },
  ],
  [IconName.PARKING]: [{ d: 'M3 2.5 H13 V13.5 H3 Z M6.5 11 V5 H9 A2 2 0 0 1 9 9 H6.5' }],
  [IconName.INFORMATION]: [{ d: `${CIRCLE_FULL} M8 7.2 V11 M8 5 V5.2` }],
  [IconName.TRAIL]: [{ d: 'M3 14 C3 10 7 10.5 8 8 C9 5.5 13 6 13 2' }],
  [IconName.ROUTE]: [
    { d: 'M3 12.5 L6.5 6.5 L10 10 L13 3.5' },
    { d: 'M3 11 A1.5 1.5 0 1 1 3 14 A1.5 1.5 0 1 1 3 11 Z M13 2 A1.5 1.5 0 1 1 13 5 A1.5 1.5 0 1 1 13 2 Z', fill: true },
  ],
  [IconName.WAYPOINT]: [{ d: 'M8 14 L4.6 9.2 A4 4 0 1 1 11.4 9.2 Z M8 5.4 A1.3 1.3 0 1 0 8 8 A1.3 1.3 0 1 0 8 5.4 Z' }],
  [IconName.SEARCH]: [{ d: 'M7 2.5 A4.5 4.5 0 1 1 7 11.5 A4.5 4.5 0 1 1 7 2.5 Z M10.3 10.3 L14 14' }],
  [IconName.LAYERS]: [{ d: 'M8 2 L14 5.5 L8 9 L2 5.5 Z M2 8.5 L8 12 L14 8.5 M2 11.5 L8 15 L14 11.5' }],
  [IconName.SAVE]: [{ d: 'M2.5 2.5 H11 L13.5 5 V13.5 H2.5 Z M5 2.5 V5.5 H10 V2.5 M5 13.5 V9.5 H11 V13.5' }],
  [IconName.FOLDER]: [{ d: 'M2 3.5 H6.5 L8 5 H14 V13 H2 Z' }],
  [IconName.EXPORT]: [{ d: 'M8 10 V2.5 M5 5.5 L8 2.5 L11 5.5 M3 9 V13.5 H13 V9' }],
  [IconName.IMPORT]: [{ d: 'M8 2.5 V10 M5 7 L8 10 L11 7 M3 9 V13.5 H13 V9' }],
  [IconName.PLAY]: [{ d: 'M4.5 2.8 L13 8 L4.5 13.2 Z', fill: true }],
  [IconName.PAUSE]: [{ d: 'M4 3 H6.8 V13 H4 Z M9.2 3 H12 V13 H9.2 Z', fill: true }],
  [IconName.CLOSE]: [{ d: 'M4 4 L12 12 M12 4 L4 12' }],
  [IconName.UNDO]: [{ d: 'M5.5 3.5 L2.5 6.5 L5.5 9.5 M2.5 6.5 H10 A3.5 3.5 0 0 1 10 13.5 H6' }],
  [IconName.REVERSE]: [{ d: 'M4.5 2.5 V13.5 M2 5 L4.5 2.5 L7 5 M11.5 13.5 V2.5 M9 11 L11.5 13.5 L14 11' }],
  [IconName.TRASH]: [{ d: 'M2.5 4.5 H13.5 M6 4.5 V2.5 H10 V4.5 M4 4.5 L4.8 13.5 H11.2 L12 4.5' }],
  [IconName.PENCIL]: [{ d: 'M10.5 2.5 L13.5 5.5 L5.5 13.5 H2.5 V10.5 Z M9 4 L12 7' }],
  [IconName.PLUS]: [{ d: 'M8 3 V13 M3 8 H13' }],
  [IconName.MINUS]: [{ d: 'M3 8 H13' }],
  [IconName.COMPASS]: [{ d: 'M8 1.5 L10.5 8 H5.5 Z', fill: true }, { d: 'M5.5 8 L8 14.5 L10.5 8' }],
  [IconName.CUBE]: [{ d: 'M8 1.8 L13.5 4.9 V11.1 L8 14.2 L2.5 11.1 V4.9 Z M2.5 4.9 L8 8 L13.5 4.9 M8 8 V14.2' }],
  [IconName.CHEVRON_DOWN]: [{ d: 'M4 6 L8 10 L12 6' }],
  [IconName.CHEVRON_RIGHT]: [{ d: 'M6 4 L10 8 L6 12' }],
  [IconName.CHEVRON_UP]: [{ d: 'M4 10 L8 6 L12 10' }],
  [IconName.WARNING]: [{ d: 'M8 2 L14.5 13.5 H1.5 Z M8 6.5 V9.5 M8 11.6 V11.8' }],
  [IconName.EXTERNAL]: [{ d: 'M9 2.5 H13.5 V7 M13.5 2.5 L7.5 8.5 M11.5 9.5 V13.5 H2.5 V4.5 H6.5' }],
  [IconName.EYE]: [
    { d: 'M1.5 8 C3.5 4.5 12.5 4.5 14.5 8 C12.5 11.5 3.5 11.5 1.5 8 Z' },
    { d: 'M8 6.2 A1.8 1.8 0 1 1 8 9.8 A1.8 1.8 0 1 1 8 6.2 Z', fill: true },
  ],
  [IconName.CAMERA]: [{ d: 'M1.5 4.5 H10.5 V11.5 H1.5 Z M10.5 7 L14.5 5 V11 L10.5 9' }],
  [IconName.PHOTO]: [
    { d: 'M1.5 5 H4.5 L5.8 3.2 H10.2 L11.5 5 H14.5 V13 H1.5 Z' },
    { d: 'M8 6.6 A2.4 2.4 0 1 1 8 11.4 A2.4 2.4 0 1 1 8 6.6 Z' },
  ],
  [IconName.ORBIT]: [
    { d: 'M14 8 A6 2.8 0 1 1 2 8 A6 2.8 0 1 1 14 8 Z' },
    { d: 'M8 6.5 A1.5 1.5 0 1 1 8 9.5 A1.5 1.5 0 1 1 8 6.5 Z', fill: true },
  ],
  [IconName.SUN]: [
    {
      d: 'M8 5 A3 3 0 1 1 8 11 A3 3 0 1 1 8 5 Z M8 1 V2.5 M8 13.5 V15 M1 8 H2.5 M13.5 8 H15 M3 3 L4 4 M12 12 L13 13 M13 3 L12 4 M4 12 L3 13',
    },
  ],
  [IconName.SUNSET]: [{ d: 'M1.5 12.5 H14.5 M4.5 12.5 A3.5 3.5 0 0 1 11.5 12.5 M8 2.5 V7 M6 5 L8 7 L10 5 M3.5 15 H12.5' }],
  [IconName.CLOCK]: [{ d: 'M8 2 A6 6 0 1 1 8 14 A6 6 0 1 1 8 2 Z M8 4.5 V8 L10.5 9.5' }],
  [IconName.WIND]: [{ d: 'M2 6 H10 A2 2 0 1 0 8 4 M2 10 H12.5 A2 2 0 1 1 10.5 12' }],
  [IconName.CROSSHAIR]: [{ d: `${CIRCLE_FULL} M8 1 V4.5 M8 11.5 V15 M1 8 H4.5 M11.5 8 H15` }],
  [IconName.FLY]: [{ d: 'M2 13 L6 8.5 L9 10.5 L14 4 M10.5 4 H14 V7.5' }],
  [IconName.STEP_BACK]: [{ d: 'M3.5 3 V13', fill: false }, { d: 'M13 3 L5.5 8 L13 13 Z', fill: true }],
  [IconName.STEP_FORWARD]: [{ d: 'M12.5 3 V13', fill: false }, { d: 'M3 3 L10.5 8 L3 13 Z', fill: true }],
  [IconName.W_CLEAR]: [
    {
      d: 'M8 5 A3 3 0 1 1 8 11 A3 3 0 1 1 8 5 Z M8 1 V2.5 M8 13.5 V15 M1 8 H2.5 M13.5 8 H15 M3 3 L4 4 M12 12 L13 13 M13 3 L12 4 M4 12 L3 13',
    },
  ],
  [IconName.W_PARTLY]: [
    { d: 'M5.5 1.5 V2.5 M1.5 5.5 H2.5 M2.7 2.7 L3.4 3.4 M8.3 2.7 L7.6 3.4 M3.6 7.6 A2.5 2.5 0 0 1 7.6 3.9' },
    { d: 'M5.5 13 H12 A2.5 2.5 0 0 0 11.5 8 A3.3 3.3 0 0 0 5.2 9.2 A1.9 1.9 0 0 0 5.5 13 Z' },
  ],
  [IconName.W_CLOUDY]: [{ d: 'M4.5 12.5 H11.5 A2.8 2.8 0 0 0 11 7 A3.8 3.8 0 0 0 3.8 8.3 A2.2 2.2 0 0 0 4.5 12.5 Z' }],
  [IconName.W_FOG]: [{ d: 'M2.5 5 H13.5 M2.5 8 H13.5 M2.5 11 H13.5 M5 14 H11' }],
  [IconName.W_DRIZZLE]: [{ d: `${CLOUD_HIGH} M5.5 12.2 V12.4 M8 13.6 V13.8 M10.5 12.2 V12.4` }],
  [IconName.W_RAIN]: [{ d: `${CLOUD_HIGH} M5.8 11.5 L5 14 M8.8 11.5 L8 14 M11.8 11.5 L11 14` }],
  [IconName.W_SNOW]: [{ d: `${CLOUD_HIGH} M5 12.5 H5.2 M8 13.8 H8.2 M11 12.5 H11.2 M6.5 15 H6.7 M9.5 15 H9.7` }],
  [IconName.W_THUNDER]: [{ d: `${CLOUD_HIGH} M8.8 10.5 L7 13 H9 L7.5 15.5` }],
  [IconName.REFRESH]: [{ d: 'M13 2.5 V6 H9.5 M12.7 6 A5 5 0 1 0 13 9.5' }],
  [IconName.ARROW_UP]: [{ d: 'M8 13.5 V2.5 M4 6.5 L8 2.5 L12 6.5' }],
  [IconName.STAR]: [{ d: STAR_OUTLINE }],
  [IconName.STAR_FILLED]: [{ d: STAR_OUTLINE, fill: true }],
  [IconName.LOG_OUT]: [{ d: 'M6.5 2.5 H3 V13.5 H6.5 M10 5 L13 8 L10 11 M13 8 H6' }],
  [IconName.LOCK]: [{ d: 'M3.5 7.5 H12.5 V13.5 H3.5 Z M5.5 7.5 V5.5 A2.5 2.5 0 0 1 10.5 5.5 V7.5' }],
  [IconName.CARD]: [{ d: 'M2 4 H14 V12 H2 Z M2 6.5 H14 M4 9.8 H7' }],
  [IconName.LINK]: [
    {
      d: 'M7 9 A2.5 2.5 0 0 0 10.5 9 L12.8 6.7 A2.5 2.5 0 0 0 9.3 3.2 L8.3 4.2 M9 7 A2.5 2.5 0 0 0 5.5 7 L3.2 9.3 A2.5 2.5 0 0 0 6.7 12.8 L7.7 11.8',
    },
  ],
};
