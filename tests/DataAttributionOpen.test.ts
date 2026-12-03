import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_ATTRIBUTIONS } from '@renderer/model/DataAttribution';
import { useDataAttributionState } from '@renderer/ui/shell/useDataAttributionState';

const stubHike = (openExternal: (url: string) => Promise<void>): void => {
  vi.stubGlobal('window', { hike: { openExternal } });
};

describe('출처 링크 열기·포커스 (F16)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('항목을 누르면 그 항목의 링크를 외부 링크 통로로 연다', async () => {
    const openExternal = vi.fn(async (_url: string) => undefined);

    stubHike(openExternal);

    const { handleOpen } = useDataAttributionState();

    for (const attribution of DATA_ATTRIBUTIONS) {
      await handleOpen(attribution);
    }

    expect(openExternal.mock.calls.map(([url]) => url)).toEqual(
      DATA_ATTRIBUTIONS.map((attribution) => attribution.url),
    );
  });

  it('열기 실패(거부·동기 예외)는 조용히 무시한다', async () => {
    const { handleOpen } = useDataAttributionState();

    stubHike(async () => {
      throw new Error('거부');
    });
    await expect(handleOpen(DATA_ATTRIBUTIONS[0])).resolves.toBeUndefined();

    stubHike(() => {
      throw new Error('동기 예외');
    });
    await expect(handleOpen(DATA_ATTRIBUTIONS[0])).resolves.toBeUndefined();
  });

  it('포커스를 받은 항목을 보이게 스크롤한다', () => {
    const scrollIntoView = vi.fn();
    const { handleFocus } = useDataAttributionState();

    handleFocus({ currentTarget: { scrollIntoView } } as never);

    expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' });
  });

  it('포커스가 묶음 밖으로 나가면 처음 위치로 되돌린다', () => {
    const inside = {};
    const container = { scrollLeft: 120, contains: (node: unknown) => node === inside };
    const { handleBlur } = useDataAttributionState();

    handleBlur({ currentTarget: container, relatedTarget: inside } as never);
    expect(container.scrollLeft).toBe(120);

    handleBlur({ currentTarget: container, relatedTarget: null } as never);
    expect(container.scrollLeft).toBe(0);
  });
});
