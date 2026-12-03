import { afterEach, describe, expect, it, vi } from 'vitest';
import { toCloudFraction } from '@shared/domain/scene/CloudCover';
import { isCacheEntryFresh } from '@shared/util/CacheFreshness';
import { clampChannel, formatHexColor, lerpRgb, parseHexColor } from '@shared/util/Color';
import { clamp, hashToUnit, lerp, mixHash32 } from '@shared/util/MathUtil';
import { KeyedSerialQueue } from '@shared/util/KeyedSerialQueue';
import { computeSha256Hex } from '@shared/util/Sha256';
import { isRecord } from '@shared/util/TypeGuard';
import { createUuid } from '@shared/util/Uuid';

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('MathUtil', () => {
  it('clamp·lerp', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });

  it('해시는 결정적이고 부호 없는 32비트이며 입력 순서·값에 민감하다', () => {
    expect(mixHash32(1, 2, 3)).toBe(mixHash32(1, 2, 3));
    expect(mixHash32(1, 2, 3)).not.toBe(mixHash32(3, 2, 1));
    expect(mixHash32(1, 2, 3)).not.toBe(mixHash32(1, 2, 4));

    for (let i = 0; i < 200; i += 1) {
      const hash = mixHash32(7, i);

      expect(Number.isInteger(hash)).toBe(true);
      expect(hash).toBeGreaterThanOrEqual(0);
      expect(hash).toBeLessThan(2 ** 32);
    }
  });

  it('[0, 1) 해시는 고르게 퍼진다', () => {
    const buckets = Array.from({ length: 10 }, () => 0);

    for (let i = 0; i < 10_000; i += 1) {
      const value = hashToUnit(11, i, -i);
      const bucket = Math.floor(value * 10);

      buckets[bucket] = (buckets[bucket] ?? 0) + 1;
    }

    for (const count of buckets) {
      expect(count).toBeGreaterThan(850);
      expect(count).toBeLessThan(1150);
    }
  });
});

describe('Color', () => {
  it('hex ↔ RGB 변환과 채널 자르기', () => {
    expect(parseHexColor('#b3a99c')).toEqual([179, 169, 156]);
    expect(formatHexColor([179, 169, 156])).toBe('#b3a99c');
    expect(formatHexColor([300, -4, 15.6])).toBe('#ff0010');
    expect(clampChannel(255.6)).toBe(255);
    expect(clampChannel(-1)).toBe(0);
    expect(lerpRgb([0, 100, 200], [100, 100, 0], 0.5)).toEqual([50, 100, 100]);
  });
});

describe('CloudCover·TypeGuard', () => {
  it('운량을 0–1로 바꾼다', () => {
    expect(toCloudFraction(50)).toBe(0.5);
    expect(toCloudFraction(150)).toBe(1);
    expect(toCloudFraction(Number.NaN)).toBe(0);
  });

  it('isRecord는 배열·null을 거른다', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('a')).toBe(false);
  });
});

describe('CacheFreshness (데스크탑·웹 공용 신선도 판정)', () => {
  const SAVED_AT = 1_000_000;

  it('저장 후 maxAge 이하면 신선, 초과면 만료', () => {
    expect(isCacheEntryFresh(SAVED_AT, 100, SAVED_AT)).toBe(true);
    expect(isCacheEntryFresh(SAVED_AT, 100, SAVED_AT + 100)).toBe(true);
    expect(isCacheEntryFresh(SAVED_AT, 100, SAVED_AT + 101)).toBe(false);
  });

  it('미래 시각 저장 기록·비유한 값은 미스', () => {
    expect(isCacheEntryFresh(SAVED_AT + 1, 100, SAVED_AT)).toBe(false);
    expect(isCacheEntryFresh(Number.NaN, 100, SAVED_AT)).toBe(false);
    expect(isCacheEntryFresh(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, SAVED_AT)).toBe(false);
  });
});

describe('Uuid', () => {
  it('randomUUID가 있으면 그대로 쓴다', () => {
    expect(createUuid({ randomUUID: () => '11111111-2222-4333-8444-555555555555' })).toBe(
      '11111111-2222-4333-8444-555555555555',
    );
  });

  it('randomUUID가 없으면 getRandomValues로 UUID v4를 만든다 (버전·변형 비트)', () => {
    const zeros = createUuid({ getRandomValues: (array) => array.fill(0) });
    const ones = createUuid({ getRandomValues: (array) => array.fill(0xff) });

    expect(zeros).toBe('00000000-0000-4000-8000-000000000000');
    expect(ones).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(ones).toMatch(UUID_V4_PATTERN);
  });

  it('실제 환경의 값은 v4 형식이고 서로 다르다', () => {
    const first = createUuid();

    expect(first).toMatch(UUID_V4_PATTERN);
    expect(createUuid()).not.toBe(first);
  });

  it('난수 원천이 없으면 한글 메시지로 던진다', () => {
    expect(() => createUuid({})).toThrow('고유 ID를 만들 수 없는 환경입니다.');
  });
});

describe('KeyedSerialQueue', () => {
  it('같은 키의 작업은 앞 작업이 끝난 뒤(실패해도) 차례로 실행하고, 다른 키는 기다리지 않는다', async () => {
    const queue = new KeyedSerialQueue();
    const events: string[] = [];
    let releaseFirst = () => {};
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const first = queue.run('a', async () => {
      events.push('a1 시작');
      await firstGate;
      events.push('a1 끝');

      throw new Error('a1 실패');
    });
    const second = queue.run('a', async () => {
      events.push('a2 시작');

      return 'a2';
    });
    const other = queue.run('b', async () => {
      events.push('b1 시작');

      return 'b1';
    });

    expect(await other).toBe('b1');
    expect(events).toEqual(['a1 시작', 'b1 시작']);

    releaseFirst();
    await expect(first).rejects.toThrow('a1 실패');
    expect(await second).toBe('a2');
    expect(events).toEqual(['a1 시작', 'b1 시작', 'a1 끝', 'a2 시작']);
  });
});

describe('Sha256', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('SHA-256 16진수 (알려진 값)', async () => {
    expect(await computeSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('Web Crypto(subtle)가 없으면(보안 컨텍스트 아님) 던지지 않고 null', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (array: Uint8Array) => array });

    expect(await computeSha256Hex('abc')).toBeNull();
  });
});
