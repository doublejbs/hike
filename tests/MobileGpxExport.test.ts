import { describe, expect, it } from 'vitest';
import { ToastLevel } from '@renderer/model/ToastLevel';
import type { RoutePlan } from '@shared/model/RoutePlan';
import { GpxExportOutcome } from '@mobile/model/GpxExportOutcome';
import {
  GPX_EXPORT_FAILURE_MESSAGE,
  GPX_EXPORT_SUCCESS_MESSAGE,
  type GpxExportNotice,
  runGpxExport,
} from '@mobile/util/MobileGpxExport';

const PLAN = { id: 'plan-1', name: '북한산' } as RoutePlan;

const createHarness = (exportGpx: (plan: RoutePlan) => Promise<string | null>) => {
  const notices: GpxExportNotice[] = [];
  const runningChanges: boolean[] = [];
  const inFlight = { current: false };

  const run = () =>
    runGpxExport({
      plan: PLAN,
      exportGpx,
      inFlight,
      notify: (notice) => notices.push(notice),
      onRunningChange: (isRunning) => runningChanges.push(isRunning),
    });

  return { notices, runningChanges, inFlight, run };
};

describe('runGpxExport (계획 상세 GPX 내보내기)', () => {
  it('공유를 마치면 완료 알림(SUCCESS)을 띄운다', async () => {
    const harness = createHarness(async () => '북한산.gpx');

    await expect(harness.run()).resolves.toBe(GpxExportOutcome.SHARED);
    expect(GPX_EXPORT_SUCCESS_MESSAGE).toBe('GPX를 내보냈습니다.');
    expect(harness.notices).toEqual([{ message: GPX_EXPORT_SUCCESS_MESSAGE, level: ToastLevel.SUCCESS }]);
    expect(harness.runningChanges).toEqual([true, false]);
    expect(harness.inFlight.current).toBe(false);
  });

  it('공유 시트를 닫으면(null) 알림이 없다', async () => {
    const harness = createHarness(async () => null);

    await expect(harness.run()).resolves.toBe(GpxExportOutcome.CANCELLED);
    expect(harness.notices).toEqual([]);
    expect(harness.runningChanges).toEqual([true, false]);
  });

  it('실패하면 오류 메시지를 DANGER로 띄운다', async () => {
    const harness = createHarness(async () => {
      throw new Error('경로가 너무 깁니다.');
    });

    await expect(harness.run()).resolves.toBe(GpxExportOutcome.FAILED);
    expect(harness.notices).toEqual([{ message: '경로가 너무 깁니다.', level: ToastLevel.DANGER }]);
    expect(harness.runningChanges).toEqual([true, false]);
    expect(harness.inFlight.current).toBe(false);
  });

  it('오류 메시지가 없으면 기본 안내를 띄운다', async () => {
    const harness = createHarness(async () => {
      throw new Error('');
    });

    await harness.run();
    expect(GPX_EXPORT_FAILURE_MESSAGE).toBe('GPX를 내보내지 못했습니다.');
    expect(harness.notices).toEqual([{ message: GPX_EXPORT_FAILURE_MESSAGE, level: ToastLevel.DANGER }]);
  });

  it('진행 중에 다시 누르면 한 번만 실행한다', async () => {
    let calls = 0;
    let finish: (value: string | null) => void = () => undefined;
    const harness = createHarness(() => {
      calls += 1;

      return new Promise((resolve) => {
        finish = resolve;
      });
    });

    const first = harness.run();
    const second = harness.run();

    await expect(second).resolves.toBe(GpxExportOutcome.SKIPPED);
    expect(calls).toBe(1);
    expect(harness.inFlight.current).toBe(true);

    finish('북한산.gpx');
    await expect(first).resolves.toBe(GpxExportOutcome.SHARED);
    expect(harness.notices).toHaveLength(1);
    expect(harness.runningChanges).toEqual([true, false]);

    const third = harness.run();

    expect(calls).toBe(2);
    finish(null);
    await expect(third).resolves.toBe(GpxExportOutcome.CANCELLED);
  });
});
