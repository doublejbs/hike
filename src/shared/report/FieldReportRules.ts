import type { GeoPoint } from '../model/GeoPoint';
import type { FieldReportDraft } from './FieldReport';
import { FieldReportDraftError } from './FieldReportDraftError';
import type { FieldReportKind } from './FieldReportKind';
import { isFieldReportKind } from './FieldReportKindMeta';

/** 제보가 지도에 보이는 기간 (일). 서버 expires_at 기본값과 같다 */
export const FIELD_REPORT_TTL_DAYS = 30;
/** 메모 최대 글자 수 (유니코드 코드 포인트 기준 — 서버 char_length와 같다) */
export const FIELD_REPORT_NOTE_MAX_LENGTH = 300;
/** 계정당 24시간 제보 한도 (서버 insert 트리거) */
export const FIELD_REPORT_DAILY_LIMIT = 20;
/** 고도 허용 범위 (m) — 벗어나면 고도 없이 보낸다 */
export const FIELD_REPORT_MIN_ELEVATION = -500;
export const FIELD_REPORT_MAX_ELEVATION = 9000;

const LINE_FEED_CODE = 0x0a;
const LAST_C0_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;
const CARRIAGE_RETURN_PATTERN = /\r\n?/g;
/** 짝이 없는 서로게이트(UTF-16으로 잘못된 문자열 — 서버로 보낼 수 없다) */
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** 검증 실패 안내 문구 */
export const FIELD_REPORT_DRAFT_ERROR_MESSAGES: Record<FieldReportDraftError, string> = {
  [FieldReportDraftError.KIND_MISSING]: '제보 종류를 골라 주세요.',
  [FieldReportDraftError.NOTE_EMPTY]: '메모를 적어 주세요.',
  [FieldReportDraftError.NOTE_TOO_LONG]: `메모는 ${FIELD_REPORT_NOTE_MAX_LENGTH}자까지 쓸 수 있습니다.`,
  [FieldReportDraftError.NOTE_CONTROL_CHARACTER]: '메모에 쓸 수 없는 문자가 있습니다.',
  [FieldReportDraftError.INVALID_POINT]: '제보 위치가 올바르지 않습니다. 지도에서 다시 골라 주세요.',
};

/** 줄바꿈(\n)을 뺀 제어문자(U+0000–U+001F, U+007F)가 있는지 (서버 check 제약과 같은 범위) */
const hasControlCharacter = (text: string): boolean =>
  [...text].some((character) => {
    const code = character.codePointAt(0) ?? 0;

    return (code <= LAST_C0_CONTROL_CODE && code !== LINE_FEED_CODE) || code === DELETE_CODE;
  });

/** 메모 정규화: 줄바꿈을 \n으로 통일하고 앞뒤 공백을 지운다 */
export const normalizeFieldReportNote = (note: string): string => note.replace(CARRIAGE_RETURN_PATTERN, '\n').trim();

/** 글자 수 (코드 포인트 — 이모지·확장 한자도 한 글자) */
export const countFieldReportNoteLength = (note: string): number => [...note].length;

/** 유효한 위도·경도인지 (한국 밖도 허용) */
export const isValidReportPoint = (point: GeoPoint | null | undefined): point is GeoPoint =>
  point !== null &&
  point !== undefined &&
  Number.isFinite(point.lat) &&
  Number.isFinite(point.lng) &&
  point.lat >= -90 &&
  point.lat <= 90 &&
  point.lng >= -180 &&
  point.lng <= 180;

/** 고도는 선택 값: 유한하고 범위 안이면 그대로, 아니면 null */
export const normalizeReportElevation = (elevation: number | null | undefined): number | null =>
  typeof elevation === 'number' &&
  Number.isFinite(elevation) &&
  elevation >= FIELD_REPORT_MIN_ELEVATION &&
  elevation <= FIELD_REPORT_MAX_ELEVATION
    ? elevation
    : null;

/** 검증 전 입력 (작성 창 상태) */
export interface FieldReportDraftInput {
  kind: FieldReportKind | null;
  point: GeoPoint | null;
  elevation: number | null;
  note: string;
}

export type FieldReportDraftResult =
  | { ok: true; draft: FieldReportDraft }
  | { ok: false; error: FieldReportDraftError };

/**
 * 제보 입력 검증: 종류 → 위치 → 메모(정규화 뒤 1–300자, 줄바꿈 외 제어문자 불가) 순서로 첫 실패를 돌려준다.
 * 고도는 실패 사유가 아니다(범위 밖이면 null로 보낸다).
 */
export const validateFieldReportDraft = (input: FieldReportDraftInput): FieldReportDraftResult => {
  if (!isFieldReportKind(input.kind)) {
    return { ok: false, error: FieldReportDraftError.KIND_MISSING };
  }

  if (!isValidReportPoint(input.point)) {
    return { ok: false, error: FieldReportDraftError.INVALID_POINT };
  }

  const note = normalizeFieldReportNote(input.note);

  if (note.length === 0) {
    return { ok: false, error: FieldReportDraftError.NOTE_EMPTY };
  }

  if (hasControlCharacter(note) || LONE_SURROGATE_PATTERN.test(note)) {
    return { ok: false, error: FieldReportDraftError.NOTE_CONTROL_CHARACTER };
  }

  if (countFieldReportNoteLength(note) > FIELD_REPORT_NOTE_MAX_LENGTH) {
    return { ok: false, error: FieldReportDraftError.NOTE_TOO_LONG };
  }

  return {
    ok: true,
    draft: {
      kind: input.kind,
      point: { lng: input.point.lng, lat: input.point.lat },
      elevation: normalizeReportElevation(input.elevation),
      note,
    },
  };
};
