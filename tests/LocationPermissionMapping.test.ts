import { describe, expect, it } from 'vitest';
import { LocationPermissionResult } from '@mobile/model/LocationPermissionResult';
import { mapPermissionStatus } from '@mobile/util/LocationPermissionMapping';

describe('mapPermissionStatus (위치 권한 상태 → 결과)', () => {
  it('정확한 위치가 허용이면 GRANTED', () => {
    expect(mapPermissionStatus({ location: 'granted', coarseLocation: 'granted' })).toBe(
      LocationPermissionResult.GRANTED,
    );
    expect(mapPermissionStatus({ location: 'granted', coarseLocation: 'denied' })).toBe(
      LocationPermissionResult.GRANTED,
    );
  });

  it('대략적 위치만 허용이면 APPROXIMATE_ONLY', () => {
    expect(mapPermissionStatus({ location: 'denied', coarseLocation: 'granted' })).toBe(
      LocationPermissionResult.APPROXIMATE_ONLY,
    );
  });

  it('둘 다 허용이 아니면 DENIED', () => {
    expect(mapPermissionStatus({ location: 'denied', coarseLocation: 'denied' })).toBe(
      LocationPermissionResult.DENIED,
    );
    expect(mapPermissionStatus({ location: 'prompt', coarseLocation: 'prompt-with-rationale' })).toBe(
      LocationPermissionResult.DENIED,
    );
  });
});
