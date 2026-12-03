import { describe, expect, it } from 'vitest';
import type { ProfileSample } from '@shared/model/ProfileSample';
import { computeProfileKey } from '@renderer/util/ProfileKey';

const createProfile = (count: number, offset = 0): ProfileSample[] =>
  Array.from({ length: count }, (_, index) => ({
    point: { lng: 127 + index * 0.0002 + offset, lat: 37.5 + index * 0.0001 },
    distance: index * 20,
    elevation: 300 + index,
  }));

describe('ProfileKey', () => {
  it('내용이 같은 새 배열은 같은 키다', () => {
    expect(computeProfileKey(createProfile(500))).toBe(computeProfileKey(createProfile(500)));
  });

  it('고도·거리만 다르고 좌표가 같으면 같은 키다 (나무·건물은 좌표만 쓴다)', () => {
    const base = createProfile(100);
    const reElevated = base.map((sample) => ({ ...sample, elevation: sample.elevation + 12, distance: sample.distance * 1.01 }));

    expect(computeProfileKey(reElevated)).toBe(computeProfileKey(base));
  });

  it('점 하나만 바뀌어도 다른 키다', () => {
    const base = createProfile(500);
    const moved = base.map((sample, index) =>
      index === 250 ? { ...sample, point: { ...sample.point, lat: sample.point.lat + 0.00001 } } : sample,
    );

    expect(computeProfileKey(moved)).not.toBe(computeProfileKey(base));
  });

  it('점 개수가 다르면 다른 키다', () => {
    expect(computeProfileKey(createProfile(10))).not.toBe(computeProfileKey(createProfile(11)));
    expect(computeProfileKey(createProfile(10))).not.toBe(computeProfileKey(createProfile(10).slice().reverse()));
  });

  it('빈 프로파일도 키를 만든다', () => {
    expect(computeProfileKey([])).toBe(computeProfileKey([]));
    expect(computeProfileKey([])).not.toBe(computeProfileKey(createProfile(1)));
  });
});

describe('ProfileKey 해시 자릿수', () => {
  it('두 해시 줄을 각각 8자리로 채워 이어 붙인다 (경계가 모호하지 않다)', () => {
    for (let count = 0; count < 200; count += 1) {
      const key = computeProfileKey(createProfile(count, count * 0.001));
      const [length, hash] = key.split(':');

      expect(length).toBe(String(count));
      expect(hash).toMatch(/^[0-9a-f]{16}$/);
    }
  });
});
