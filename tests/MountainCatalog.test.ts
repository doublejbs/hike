import { describe, expect, it } from 'vitest';
import type { Mountain } from '@shared/model/Mountain';
import {
  isMountainCatalog,
  mergeMountainCatalog,
  readCatalogMountains,
  searchMountains,
} from '@shared/domain/mountain/MountainCatalog';
import { limitMountainList, MOUNTAIN_LIST_RENDER_LIMIT } from '@shared/domain/mountain/MountainListLimit';
import KFS_MOUNTAIN_CATALOG from '@shared/data/KfsMountainCatalog.json';
import { CURATED_MOUNTAINS } from '@shared/data/CuratedMountains';
import { MOUNTAINS } from '@renderer/data/Mountains';

const createMountain = (
  id: string,
  name: string,
  elevation: number,
  extra: Partial<Mountain> = {},
): Mountain => ({
  id,
  name,
  elevation,
  region: '강원',
  summit: { lat: 37.5, lng: 128 },
  ...extra,
});

const pickIds = (mountains: Mountain[]): string[] => mountains.map((mountain) => mountain.id);

const createCatalog = (mountains: unknown = [createMountain('kfs-1', '가산', 500)]) => ({
  version: 1,
  builtAt: '2026-12-04T00:00:00.000Z',
  kfsReferenceDate: '2016-12-31',
  mountains,
});

describe('MountainCatalog — mergeMountainCatalog', () => {
  it('큐레이션은 주어진 순서 그대로 앞에, 산림청 산은 고도 내림차순으로 뒤에 둔다', () => {
    const curated = [createMountain('b', '나산', 100), createMountain('a', '가산', 2000)];
    const generated = [
      createMountain('kfs-1', '다산', 300),
      createMountain('kfs-2', '라산', 900),
      createMountain('kfs-3', '마산', 600),
    ];

    expect(pickIds(mergeMountainCatalog(curated, generated))).toEqual(['b', 'a', 'kfs-2', 'kfs-3', 'kfs-1']);
  });

  it('고도가 같으면 이름순(한국어)으로 정렬한다', () => {
    const generated = [
      createMountain('kfs-1', '하산', 500),
      createMountain('kfs-2', '가산', 500),
      createMountain('kfs-3', '마산', 500),
    ];

    expect(pickIds(mergeMountainCatalog([], generated))).toEqual(['kfs-2', 'kfs-3', 'kfs-1']);
  });

  it('id가 큐레이션과 같은 산림청 산은 뺀다', () => {
    const curated = [createMountain('seoraksan', '설악산', 1708)];
    const generated = [createMountain('seoraksan', '설악산', 1700), createMountain('kfs-1', '가산', 500)];
    const merged = mergeMountainCatalog(curated, generated);

    expect(pickIds(merged)).toEqual(['seoraksan', 'kfs-1']);
    expect(merged[0]?.elevation).toBe(1708);
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const generated = [createMountain('kfs-1', '가산', 100), createMountain('kfs-2', '나산', 900)];

    mergeMountainCatalog([], generated);

    expect(pickIds(generated)).toEqual(['kfs-1', 'kfs-2']);
  });
});

describe('MountainCatalog — searchMountains', () => {
  const mountains = [
    createMountain('1', '북한산성', 500),
    createMountain('2', '한산', 300),
    createMountain('3', '북한산', 836, { nameEn: 'Bukhansan', region: '서울·경기' }),
    createMountain('4', '설악산', 1708, { nameEn: 'Seoraksan', region: '강원' }),
    createMountain('5', '북한산', 700, { region: '경북' }),
    createMountain('6', '남한산', 480),
  ];

  it('검색어가 비거나 공백뿐이면 입력을 그대로 돌려준다', () => {
    expect(searchMountains(mountains, '')).toBe(mountains);
    expect(searchMountains(mountains, '   ')).toBe(mountains);
  });

  it('이름 일치 → 이름 시작 → 나머지 포함 순이고, 같은 단계 안에서는 입력 순서를 유지한다', () => {
    expect(pickIds(searchMountains(mountains, '북한산'))).toEqual(['3', '5', '1']);
    expect(pickIds(searchMountains(mountains, '한산'))).toEqual(['2', '1', '3', '5', '6']);
  });

  it('검색어 앞뒤 공백을 지운다', () => {
    expect(pickIds(searchMountains(mountains, '  설악산 '))).toEqual(['4']);
  });

  it('영문 이름과 지역도 찾고, 대소문자를 가리지 않는다', () => {
    expect(pickIds(searchMountains(mountains, 'BUKHAN'))).toEqual(['3']);
    expect(pickIds(searchMountains(mountains, 'seorak'))).toEqual(['4']);
    expect(pickIds(searchMountains(mountains, '경북'))).toEqual(['5']);
    expect(pickIds(searchMountains(mountains, '강원'))).toEqual(['1', '2', '4', '6']);
  });

  it('일치하는 산이 없으면 빈 배열', () => {
    expect(searchMountains(mountains, '없는산')).toEqual([]);
  });
});

describe('MountainCatalog — isMountainCatalog', () => {
  it('올바른 형식을 받아들인다', () => {
    expect(isMountainCatalog(createCatalog())).toBe(true);
    expect(isMountainCatalog(createCatalog([]))).toBe(true);
  });

  it('형식이 틀리면 거부한다', () => {
    expect(isMountainCatalog(null)).toBe(false);
    expect(isMountainCatalog([])).toBe(false);
    expect(isMountainCatalog({ ...createCatalog(), version: 2 })).toBe(false);
    expect(isMountainCatalog({ ...createCatalog(), builtAt: 0 })).toBe(false);
    expect(isMountainCatalog({ ...createCatalog(), kfsReferenceDate: undefined })).toBe(false);
    expect(isMountainCatalog(createCatalog({}))).toBe(false);
  });

  it('산 하나라도 깨졌으면 거부한다', () => {
    const valid = createMountain('kfs-1', '가산', 500);

    expect(isMountainCatalog(createCatalog([valid, { ...valid, name: '' }]))).toBe(false);
    expect(isMountainCatalog(createCatalog([{ ...valid, elevation: Number.NaN }]))).toBe(false);
    expect(isMountainCatalog(createCatalog([{ ...valid, summit: { lat: 120, lng: 128 } }]))).toBe(false);
    expect(isMountainCatalog(createCatalog([{ ...valid, region: 3 }]))).toBe(false);
    expect(isMountainCatalog(createCatalog(['산']))).toBe(false);
  });
});

describe('MountainCatalog — readCatalogMountains', () => {
  it('형식이 맞으면 산 목록을 돌려주고 handleInvalid는 부르지 않는다', () => {
    let invalidCount = 0;
    const mountains = readCatalogMountains(createCatalog(), () => {
      invalidCount += 1;
    });

    expect(pickIds(mountains)).toEqual(['kfs-1']);
    expect(invalidCount).toBe(0);
  });

  it('형식이 깨졌으면 빈 목록을 돌려주고 handleInvalid를 한 번 부른다', () => {
    let invalidCount = 0;
    const handleInvalid = (): void => {
      invalidCount += 1;
    };

    expect(readCatalogMountains({ ...createCatalog(), version: 2 }, handleInvalid)).toEqual([]);
    expect(readCatalogMountains(null)).toEqual([]);
    expect(invalidCount).toBe(1);
  });
});

describe('MountainCatalog — 묶은 산림청 목록', () => {
  it('형식이 맞고 id가 모두 kfs-로 시작하며 큐레이션 id와 겹치지 않는다', () => {
    const curatedIds = new Set(pickIds(CURATED_MOUNTAINS));

    expect(isMountainCatalog(KFS_MOUNTAIN_CATALOG)).toBe(true);

    for (const mountain of KFS_MOUNTAIN_CATALOG.mountains as Mountain[]) {
      expect(mountain.id.startsWith('kfs-')).toBe(true);
      expect(curatedIds.has(mountain.id)).toBe(false);
    }
  });

  it('MOUNTAINS는 큐레이션 순서 그대로 시작하고 id가 겹치지 않는다', () => {
    const ids = pickIds(MOUNTAINS);

    expect(ids.slice(0, CURATED_MOUNTAINS.length)).toEqual(pickIds(CURATED_MOUNTAINS));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('MountainListLimit — limitMountainList', () => {
  const createMany = (count: number): Mountain[] =>
    Array.from({ length: count }, (_, index) => createMountain(`kfs-${index}`, `산${index}`, 100));

  it('그리는 상한은 100개다', () => {
    expect(MOUNTAIN_LIST_RENDER_LIMIT).toBe(100);
  });

  it('상한 이하이면 전부 그리고 숨긴 수는 0', () => {
    const mountains = createMany(3);
    const limited = limitMountainList(mountains, 3);

    expect(limited.visible).toBe(mountains);
    expect(limited.hiddenCount).toBe(0);
    expect(limitMountainList([], 100)).toEqual({ visible: [], hiddenCount: 0 });
  });

  it('상한을 넘으면 앞에서부터 상한만큼만 그리고 나머지 수를 돌려준다', () => {
    const mountains = createMany(250);
    const limited = limitMountainList(mountains, MOUNTAIN_LIST_RENDER_LIMIT);

    expect(limited.visible).toHaveLength(100);
    expect(limited.visible[0]?.id).toBe('kfs-0');
    expect(limited.visible[99]?.id).toBe('kfs-99');
    expect(limited.hiddenCount).toBe(150);
  });
});
