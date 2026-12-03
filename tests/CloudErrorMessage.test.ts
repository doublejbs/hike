import { describe, expect, it } from 'vitest';
import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import {
  LIMIT_EXCEEDED_MESSAGE,
  classifyCloudError,
  toCloudErrorMessage,
} from '@shared/cloud/CloudErrorMessage';

describe('classifyCloudError', () => {
  it.each([
    [{ status: 401, message: 'Unauthorized' }],
    [{ code: 'PGRST301', message: 'JWT expired' }],
    [{ code: 'PGRST302' }],
    [{ code: 'PGRST303' }],
    [{ message: 'invalid JWT: unable to parse or verify signature' }],
    [{ status: 403, message: 'JWT expired' }],
    [{ name: 'AuthSessionMissingError', message: 'Auth session missing!' }],
  ])('인증 만료: %o', (error) => {
    expect(classifyCloudError(error)).toBe(CloudErrorKind.AUTH_EXPIRED);
  });

  it.each([
    [{ status: 403 }],
    [{ code: '42501', message: 'permission denied for table plans' }],
    [{ code: '42501', message: 'new row violates row-level security policy', status: 403 }],
  ])('권한 없음(로그아웃하지 않음): %o', (error) => {
    expect(classifyCloudError(error)).toBe(CloudErrorKind.FORBIDDEN);
  });

  it.each([
    [new TypeError('Failed to fetch')],
    [{ message: 'TypeError: Failed to fetch', code: '', status: 0 }],
    [{ message: 'NetworkError when attempting to fetch resource.' }],
    [{ message: 'Load failed' }],
    [{ status: 0 }],
    [{ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }],
  ])('네트워크 실패: %o', (error) => {
    expect(classifyCloudError(error)).toBe(CloudErrorKind.NETWORK);
  });

  it('서버 응답(상태 코드 있음)의 fetch 문구는 네트워크로 보지 않는다', () => {
    expect(classifyCloudError({ status: 500, message: 'upstream fetch failed' })).toBe(
      CloudErrorKind.UNKNOWN,
    );
  });

  it('한도 트리거 오류는 메시지로 판별한다', () => {
    expect(classifyCloudError({ code: 'P0001', message: LIMIT_EXCEEDED_MESSAGE, details: 'plans' })).toBe(
      CloudErrorKind.LIMIT_EXCEEDED,
    );
    expect(LIMIT_EXCEEDED_MESSAGE).toBe('RIDGELINE_LIMIT_EXCEEDED');
    expect(classifyCloudError({ code: 'P0001', message: 'something else' })).toBe(CloudErrorKind.UNKNOWN);
  });

  it('check 제약 위반(23514)은 크기 초과', () => {
    expect(
      classifyCloudError({ code: '23514', message: 'violates check constraint "plans_data_size"' }),
    ).toBe(CloudErrorKind.TOO_LARGE);
  });

  it.each([
    null,
    undefined,
    'oops',
    42,
    {},
    new Error('boom'),
    new TypeError('x is not a function'),
    { status: 500, code: '23505' },
  ])('그 밖은 UNKNOWN: %o', (error) => {
    expect(classifyCloudError(error)).toBe(CloudErrorKind.UNKNOWN);
  });
});

describe('toCloudErrorMessage', () => {
  it('종류별 한글 문구를 돌려주고 UNKNOWN은 fallback을 쓴다', () => {
    expect(toCloudErrorMessage(CloudErrorKind.NETWORK, '실패')).toContain('네트워크');
    expect(toCloudErrorMessage(CloudErrorKind.AUTH_EXPIRED, '실패')).toContain('다시 로그인');
    expect(toCloudErrorMessage(CloudErrorKind.LIMIT_EXCEEDED, '실패')).toContain('개수');
    expect(toCloudErrorMessage(CloudErrorKind.TOO_LARGE, '실패')).toContain('너무 큽니다');
    expect(toCloudErrorMessage(CloudErrorKind.FORBIDDEN, '실패')).toContain('서버 권한 설정을 확인해 주세요');
    expect(toCloudErrorMessage(CloudErrorKind.UNKNOWN, '계획을 저장하지 못했습니다.')).toBe(
      '계획을 저장하지 못했습니다.',
    );
  });

  it('fallback을 생략하면 기본 문구', () => {
    expect(toCloudErrorMessage(CloudErrorKind.UNKNOWN)).toMatch(/다시 시도/);
  });

  it('원문 메시지는 문구에 들어가지 않는다', () => {
    const error = { status: 401, message: 'JWT secret token=abc' };
    const message = toCloudErrorMessage(classifyCloudError(error), '실패');

    expect(message).not.toContain('token');
    expect(message).not.toContain('JWT');
  });
});
