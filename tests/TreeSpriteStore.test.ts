import { afterEach, describe, expect, it, vi } from 'vitest';
import { TreeRenderMode } from '@renderer/model/TreeRenderMode';
import { TreeSpriteWarningKind } from '@renderer/model/TreeSpriteWarningKind';
import { useTreeSpriteStore, warnTreeSprite } from '@renderer/state/TreeSpriteStore';

describe('TreeSpriteStore — 경고', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('사유 종류마다 한 번씩 남겨 일시 대체 뒤의 영구 실패 원인도 로그에 남는다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    warnTreeSprite(TreeSpriteWarningKind.ELEVATION_UNAVAILABLE, '고도 실패 1');
    warnTreeSprite(TreeSpriteWarningKind.ELEVATION_UNAVAILABLE, '고도 실패 2');
    warnTreeSprite(TreeSpriteWarningKind.ELEVATION_PARTIAL, '일부 제외');
    useTreeSpriteStore.getState().reportSpriteFailure('셰이더 실패');
    useTreeSpriteStore.getState().reportSpriteFailure('또 실패');

    const messages = warn.mock.calls.map((call) => String(call[0]));

    expect(messages).toHaveLength(3);
    expect(messages.some((message) => message.includes('고도 실패 1'))).toBe(true);
    expect(messages.some((message) => message.includes('고도 실패 2'))).toBe(false);
    expect(messages.some((message) => message.includes('일부 제외'))).toBe(true);
    expect(messages.some((message) => message.includes('셰이더 실패'))).toBe(true);
    expect(useTreeSpriteStore.getState().renderMode).toBe(TreeRenderMode.SHAPE);
  });
});
