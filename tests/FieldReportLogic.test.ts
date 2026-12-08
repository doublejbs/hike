import { describe, expect, it } from 'vitest';
import type { FieldReportBounds } from '@shared/report/FieldReportBounds';
import {
  FIELD_REPORT_MAX_SPAN_DEGREES,
  FIELD_REPORT_MIN_ZOOM,
  computeFieldReportQueryBounds,
  isPointInFieldReportBounds,
  toFieldReportBoundsKey,
} from '@shared/report/FieldReportBounds';
import { decodeFieldReportRow, decodeFieldReportRows, encodeFieldReportInsert } from '@shared/report/FieldReportCodec';
import { FieldReportDraftError } from '@shared/report/FieldReportDraftError';
import { FieldReportKind } from '@shared/report/FieldReportKind';
import { FIELD_REPORT_KINDS, FIELD_REPORT_KIND_META, isFieldReportKind } from '@shared/report/FieldReportKindMeta';
import { FIELD_REPORT_LIMIT_MESSAGE, describeFieldReportFailure } from '@shared/report/FieldReportMessage';
import type { FieldReportDraftInput } from '@shared/report/FieldReportRules';
import {
  FIELD_REPORT_NOTE_MAX_LENGTH,
  FIELD_REPORT_TTL_DAYS,
  normalizeFieldReportNote,
  validateFieldReportDraft,
} from '@shared/report/FieldReportRules';
import { formatFieldReportAge, formatFieldReportAgeLabel, formatFieldReportExpiry } from '@shared/report/FieldReportTime';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const BASE_INPUT: FieldReportDraftInput = {
  kind: FieldReportKind.HAZARD,
  point: { lat: 37.66, lng: 126.98 },
  elevation: 512.4,
  note: '낙석 주의',
};

const BASE_ROW = {
  id: '6f0c2f3e-0000-4000-8000-000000000001',
  kind: 'CLOSURE',
  lat: 37.66,
  lng: 126.98,
  elevation_m: 640.2,
  note: '탐방로 통제 중',
  created_at: '2026-12-08T01:00:00+00:00',
  expires_at: '2027-01-07T01:00:00+00:00',
  is_mine: false,
};

describe('FieldReportKind (종류 enum·라벨)', () => {
  it('서버 check 제약과 같은 6가지 문자열 값, 모두 한글 라벨·색·한 글자 아이콘이 있다', () => {
    expect(Object.values(FieldReportKind)).toEqual([
      'CLOSURE',
      'HAZARD',
      'TRAIL_DAMAGE',
      'FACILITY',
      'WILDLIFE',
      'OTHER',
    ]);
    expect(FIELD_REPORT_KINDS).toEqual(Object.values(FieldReportKind));

    for (const kind of FIELD_REPORT_KINDS) {
      const meta = FIELD_REPORT_KIND_META[kind];

      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.color).toMatch(/^#[0-9A-F]{6}$/i);
      expect([...meta.glyph]).toHaveLength(1);
    }

    expect(FIELD_REPORT_KIND_META[FieldReportKind.CLOSURE].label).toBe('통제');
    expect(FIELD_REPORT_KIND_META[FieldReportKind.WILDLIFE].label).toBe('야생동물');
  });

  it('isFieldReportKind는 모르는 값·대소문자 다른 값을 거른다', () => {
    expect(isFieldReportKind('HAZARD')).toBe(true);
    expect(isFieldReportKind('hazard')).toBe(false);
    expect(isFieldReportKind('FLOOD')).toBe(false);
    expect(isFieldReportKind(null)).toBe(false);
  });
});

describe('validateFieldReportDraft (초안 검증)', () => {
  it('메모 길이 경계: 0자 실패, 1자·300자 통과, 301자 실패 (코드 포인트 기준)', () => {
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '' })).toEqual({
      ok: false,
      error: FieldReportDraftError.NOTE_EMPTY,
    });
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '가' }).ok).toBe(true);
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '가'.repeat(FIELD_REPORT_NOTE_MAX_LENGTH) }).ok).toBe(true);
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '가'.repeat(301) })).toEqual({
      ok: false,
      error: FieldReportDraftError.NOTE_TOO_LONG,
    });
    // 이모지(서로게이트 쌍)도 한 글자
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '🐗'.repeat(300) }).ok).toBe(true);
  });

  it('공백만 있으면 비었다고 보고, 앞뒤 공백은 지워 보낸다 (300자 + 공백도 통과)', () => {
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '  \n\t  ' })).toEqual({
      ok: false,
      error: FieldReportDraftError.NOTE_EMPTY,
    });

    const result = validateFieldReportDraft({ ...BASE_INPUT, note: `  ${'나'.repeat(300)}  ` });

    expect(result.ok && result.draft.note).toBe('나'.repeat(300));
  });

  it('유니코드 공백(전각 공백 등)도 앞뒤에서 지우고, 그것만 있으면 비었다고 본다', () => {
    const result = validateFieldReportDraft({ ...BASE_INPUT, note: '\u3000가 ' });

    expect(result.ok && result.draft.note).toBe('가');
    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '\u3000' })).toEqual({
      ok: false,
      error: FieldReportDraftError.NOTE_EMPTY,
    });
  });

  it('짝이 없는 서로게이트는 쓸 수 없는 문자로 거부하고, 짝이 맞는 이모지는 통과', () => {
    for (const note of ['낙석\uD83D주의', '낙석\uDC17주의', '\uD83D', '주의\uDC17']) {
      expect(validateFieldReportDraft({ ...BASE_INPUT, note })).toEqual({
        ok: false,
        error: FieldReportDraftError.NOTE_CONTROL_CHARACTER,
      });
    }

    expect(validateFieldReportDraft({ ...BASE_INPUT, note: '멧돼지 🐗 출몰' }).ok).toBe(true);
  });

  it('줄바꿈은 허용(\\r\\n → \\n), 그 밖의 제어문자는 거부', () => {
    const result = validateFieldReportDraft({ ...BASE_INPUT, note: '첫 줄\r\n둘째 줄' });

    expect(result.ok && result.draft.note).toBe('첫 줄\n둘째 줄');
    expect(normalizeFieldReportNote(' a\rb ')).toBe('a\nb');

    for (const control of ['\u0000', '\u0007', '\t', '\u001B', '\u007F']) {
      expect(validateFieldReportDraft({ ...BASE_INPUT, note: `낙석${control}주의` })).toEqual({
        ok: false,
        error: FieldReportDraftError.NOTE_CONTROL_CHARACTER,
      });
    }
  });

  it('종류가 없으면 실패', () => {
    expect(validateFieldReportDraft({ ...BASE_INPUT, kind: null })).toEqual({
      ok: false,
      error: FieldReportDraftError.KIND_MISSING,
    });
  });

  it('좌표: 범위 밖·NaN·무한대·없음은 실패, 경계값(±90·±180)과 한국 밖 좌표는 통과', () => {
    for (const point of [
      { lat: 90.0001, lng: 0 },
      { lat: -91, lng: 0 },
      { lat: 0, lng: 180.5 },
      { lat: 0, lng: -181 },
      { lat: Number.NaN, lng: 127 },
      { lat: 37, lng: Number.POSITIVE_INFINITY },
      null,
    ]) {
      expect(validateFieldReportDraft({ ...BASE_INPUT, point })).toEqual({
        ok: false,
        error: FieldReportDraftError.INVALID_POINT,
      });
    }

    for (const point of [
      { lat: 90, lng: 180 },
      { lat: -90, lng: -180 },
      { lat: 46.55, lng: 7.98 },
    ]) {
      expect(validateFieldReportDraft({ ...BASE_INPUT, point }).ok).toBe(true);
    }
  });

  it('고도는 실패 사유가 아니다: 범위 밖·NaN이면 null로 보낸다', () => {
    const outOfRange = validateFieldReportDraft({ ...BASE_INPUT, elevation: 12_000 });
    const notNumber = validateFieldReportDraft({ ...BASE_INPUT, elevation: Number.NaN });
    const kept = validateFieldReportDraft(BASE_INPUT);

    expect(outOfRange.ok && outOfRange.draft.elevation).toBeNull();
    expect(notNumber.ok && notNumber.draft.elevation).toBeNull();
    expect(kept.ok && kept.draft.elevation).toBe(512.4);
  });

  it('insert 본문에는 user_id·시각을 넣지 않는다', () => {
    const result = validateFieldReportDraft(BASE_INPUT);

    if (!result.ok) {
      throw new Error('검증 실패');
    }

    expect(encodeFieldReportInsert(result.draft)).toEqual({
      kind: 'HAZARD',
      lat: 37.66,
      lng: 126.98,
      elevation_m: 512.4,
      note: '낙석 주의',
    });
  });
});

describe('decodeFieldReportRows (서버 행 디코드)', () => {
  it('정상 행을 해석한다 (시각은 ms, is_mine은 true일 때만)', () => {
    expect(decodeFieldReportRow({ ...BASE_ROW, is_mine: true })).toEqual({
      id: BASE_ROW.id,
      kind: FieldReportKind.CLOSURE,
      point: { lat: 37.66, lng: 126.98 },
      elevation: 640.2,
      note: '탐방로 통제 중',
      createdAtMs: Date.parse(BASE_ROW.created_at),
      expiresAtMs: Date.parse(BASE_ROW.expires_at),
      isMine: true,
    });
    expect(decodeFieldReportRow({ ...BASE_ROW, is_mine: 'true' })?.isMine).toBe(false);
    expect(decodeFieldReportRow({ ...BASE_ROW, elevation_m: null })?.elevation).toBeNull();
  });

  it('깨진 행·모르는 kind는 버리고, 같은 id는 처음 것만 남긴다', () => {
    const rows = [
      BASE_ROW,
      { ...BASE_ROW, id: 'b', kind: 'FLOOD' },
      { ...BASE_ROW, id: 'c', lat: '37.6' },
      { ...BASE_ROW, id: 'd', lat: 91 },
      { ...BASE_ROW, id: 'e', note: '   ' },
      { ...BASE_ROW, id: 'f', created_at: 'not-a-date' },
      { ...BASE_ROW, id: '' },
      { ...BASE_ROW, id: 'g', expires_at: undefined },
      null,
      'row',
      { ...BASE_ROW, note: '중복' },
      { ...BASE_ROW, id: 'h', kind: 'WILDLIFE' },
    ];

    expect(decodeFieldReportRows(rows).map((report) => report.id)).toEqual([BASE_ROW.id, 'h']);
    expect(decodeFieldReportRows(null)).toEqual([]);
    expect(decodeFieldReportRows({ rows })).toEqual([]);
  });
});

describe('경과 시간·만료 표시', () => {
  const created = Date.parse('2026-12-08T00:00:00Z');

  it('방금 / N분 전 / N시간 전 / N일 전 (기기 시계가 늦어도 방금)', () => {
    expect(formatFieldReportAge(created, created + 59_000)).toBe('방금');
    expect(formatFieldReportAge(created, created - 30_000)).toBe('방금');
    expect(formatFieldReportAge(created, created + 5 * 60_000)).toBe('5분 전');
    expect(formatFieldReportAge(created, created + 3 * HOUR_MS + 59 * 60_000)).toBe('3시간 전');
    expect(formatFieldReportAge(created, created + 2 * DAY_MS + HOUR_MS)).toBe('2일 전');
    expect(formatFieldReportAgeLabel(created, created + 3 * HOUR_MS)).toBe('3시간 전 제보');
  });

  it('만료까지: N일 뒤(올림) / 오늘 / 만료됨', () => {
    const expires = created + FIELD_REPORT_TTL_DAYS * DAY_MS;

    expect(formatFieldReportExpiry(expires, created)).toBe('30일 뒤 사라짐');
    expect(formatFieldReportExpiry(expires, expires - DAY_MS - 1)).toBe('2일 뒤 사라짐');
    expect(formatFieldReportExpiry(expires, expires - HOUR_MS)).toBe('오늘 사라짐');
    expect(formatFieldReportExpiry(expires, expires)).toBe('만료됨');
  });
});

describe('computeFieldReportQueryBounds (조회 경계 상자)', () => {
  const VIEW: FieldReportBounds = { minLat: 37.612, minLng: 126.931, maxLat: 37.701, maxLng: 127.049 };

  it('줌 9 미만·NaN 줌·뒤집힌 경계면 조회하지 않는다 (null)', () => {
    expect(computeFieldReportQueryBounds(VIEW, FIELD_REPORT_MIN_ZOOM - 0.01)).toBeNull();
    expect(computeFieldReportQueryBounds(VIEW, Number.NaN)).toBeNull();
    expect(computeFieldReportQueryBounds({ ...VIEW, minLat: 38 }, 12)).toBeNull();
    expect(computeFieldReportQueryBounds({ ...VIEW, maxLng: Number.NaN }, 12)).toBeNull();
  });

  it('0.05° 격자 단위로 바깥쪽으로 넓혀, 조금 움직여도 같은 상자가 된다', () => {
    const bounds = computeFieldReportQueryBounds(VIEW, FIELD_REPORT_MIN_ZOOM);

    expect(bounds).toEqual({ minLat: 37.6, minLng: 126.9, maxLat: 37.75, maxLng: 127.05 });

    const nudged = computeFieldReportQueryBounds(
      { minLat: 37.615, minLng: 126.94, maxLat: 37.72, maxLng: 127.045 },
      13,
    );

    expect(nudged && toFieldReportBoundsKey(nudged)).toBe(bounds && toFieldReportBoundsKey(bounds));
    // 격자 경계에 딱 놓인 화면은 한 칸 더 넓히지 않는다
    expect(computeFieldReportQueryBounds({ minLat: 37.6, minLng: 127, maxLat: 37.7, maxLng: 127.1 }, 12)).toEqual({
      minLat: 37.6,
      minLng: 127,
      maxLat: 37.7,
      maxLng: 127.1,
    });
    expect(isPointInFieldReportBounds({ lat: 37.65, lng: 127 }, bounds ?? VIEW)).toBe(true);
    expect(isPointInFieldReportBounds({ lat: 37.8, lng: 127 }, bounds ?? VIEW)).toBe(false);
  });

  it('한 변이 5°를 넘으면 화면 가운데를 중심으로 5°로 자른다 (위도·경도 각각)', () => {
    const bounds = computeFieldReportQueryBounds({ minLat: 30, minLng: 120, maxLat: 44, maxLng: 132.02 }, 9);

    expect(bounds).not.toBeNull();
    expect((bounds?.maxLat ?? 0) - (bounds?.minLat ?? 0)).toBeCloseTo(FIELD_REPORT_MAX_SPAN_DEGREES, 9);
    expect((bounds?.maxLng ?? 0) - (bounds?.minLng ?? 0)).toBeCloseTo(FIELD_REPORT_MAX_SPAN_DEGREES, 9);
    expect(bounds).toEqual({ minLat: 34.5, minLng: 123.5, maxLat: 39.5, maxLng: 128.5 });
  });

  it('위도 ±90°·경도 ±180° 밖은 잘라 낸다', () => {
    const bounds = computeFieldReportQueryBounds({ minLat: 88.2, minLng: 178.3, maxLat: 91, maxLng: 185 }, 10);

    expect(bounds).toEqual({ minLat: 88.2, minLng: 178.3, maxLat: 90, maxLng: 180 });
  });
});

describe('제보 실패 문구', () => {
  it('한도 초과는 하루 제보 한도 안내, 네트워크는 기존 문구, 모르면 fallback', () => {
    expect(describeFieldReportFailure(CloudErrorKind.LIMIT_EXCEEDED, '실패')).toBe(FIELD_REPORT_LIMIT_MESSAGE);
    expect(FIELD_REPORT_LIMIT_MESSAGE).toBe('하루 제보 한도(20건)를 넘었습니다. 내일 다시 시도해 주세요.');
    expect(describeFieldReportFailure(CloudErrorKind.NETWORK, '실패')).toBe(
      '서버에 연결할 수 없습니다. 네트워크 연결을 확인해 주세요.',
    );
    expect(describeFieldReportFailure(CloudErrorKind.UNKNOWN, '실패')).toBe('실패');
  });
});
