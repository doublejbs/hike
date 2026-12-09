import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import type { VectorSourceSpecification } from 'maplibre-gl';
import { canUseFeature, resolveEntitlement } from '@shared/billing/Entitlement';
import { PaidFeature } from '@shared/billing/PaidFeature';
import { MapSourceId } from '@renderer/map/MapSourceId';
import { createBaseStyle } from '@renderer/map/MapStyle';
import { LoadState } from '@renderer/model/LoadState';
import { PLUS_SUMMARY_MESSAGE } from '@renderer/service/PlanLimitMessage';
import { PAID_FEATURE_DESCRIPTIONS, PAID_FEATURE_LABELS } from '@renderer/ui/billing/SubscriptionDisplay';
import { createMobileMapStyle } from '@mobile/map/MobileMapStyle';
import { HikingBannerKind } from '@mobile/model/HikingBannerKind';
import { HikingBannerTone } from '@mobile/model/HikingBannerTone';
import { HikingOverlay } from '@mobile/model/HikingOverlay';
import { MobileBackAction } from '@mobile/model/MobileBackAction';
import { MobilePlanListStatus } from '@mobile/model/MobilePlanListStatus';
import { MobileTab } from '@mobile/model/MobileTab';
import { OfflinePackButtonKind } from '@mobile/model/OfflinePackButtonKind';
import { OfflinePackEntryState } from '@mobile/model/OfflinePackEntryState';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import { OfflinePackStatus } from '@mobile/model/OfflinePackStatus';
import { resolveMobileBaseMapVisibility } from '@mobile/util/MobileBaseMapVisibility';
import { resolveMobileBackAction } from '@mobile/util/MobileBackNavigation';
import { describeOfflinePlanListNotice, resolvePlanListStatus } from '@mobile/util/MobilePlanListState';
import {
  OFFLINE_PACK_LOCKED_MESSAGE,
  OFFLINE_PLAN_LIST_ERROR_NOTICE,
  OFFLINE_PLAN_LIST_NOTICE,
  OFFLINE_WITHOUT_PACK_TEXT,
  OFFLINE_WITH_PACK_TEXT,
  describeDownloadConfirm,
  describeOfflineBanner,
  describeOfflinePackButton,
  describeOfflinePackFailure,
  describeOfflinePackRow,
  describeOfflinePackTotal,
  formatByteSize,
  toDownloadPercent,
} from '@mobile/util/OfflinePackDisplay';
import type { OfflinePackEntry } from '@mobile/util/OfflinePackIndex';
import {
  buildOfflineTileIndex,
  findOfflinePackForPlan,
  sumOfflinePackBytes,
} from '@mobile/util/OfflinePackIndex';
import { OFFLINE_PACK_MANIFEST_VERSION } from '@mobile/util/OfflinePackManifest';
import type { OfflinePackManifest } from '@mobile/util/OfflinePackManifest';
import { createPackPlan } from './OfflinePackFakes';

const NOW_MS = Date.parse('2026-12-09T00:00:00.000Z');

const createEntry = (
  state: OfflinePackEntryState,
  overrides: Partial<OfflinePackManifest> = {},
): OfflinePackEntry => {
  const plan = createPackPlan({ id: overrides.planId ?? 'plan-1' });
  const manifest: OfflinePackManifest = {
    version: OFFLINE_PACK_MANIFEST_VERSION,
    packKey: 'plan-00',
    planId: plan.id,
    ownerUserId: 'user-a',
    plan,
    savedAt: '2026-12-08T12:30:00.000Z',
    status:
      state === OfflinePackEntryState.COMPLETE ? OfflinePackStatus.COMPLETE : OfflinePackStatus.DOWNLOADING,
    plannedTileCount: 30,
    baseTiles: ['14/1/1'],
    demTiles: ['12/1/1'],
    byteSize: 12.3 * 1024 * 1024,
    minZoom: 10,
    baseMaxZoom: 14,
    demMaxZoom: 12,
    ...overrides,
  };

  return {
    packKey: manifest.packKey,
    state,
    manifest: state === OfflinePackEntryState.CORRUPT ? null : manifest,
  };
};

describe('PaidFeature.OFFLINE_PACK — Plus 잠금 (F32)', () => {
  it('Plus 전용이고 베타 개방이면 모두에게 열린다', () => {
    expect(PaidFeature.OFFLINE_PACK).toBe('OFFLINE_PACK');
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, false), PaidFeature.OFFLINE_PACK)).toBe(false);
    expect(canUseFeature(resolveEntitlement(null, NOW_MS, true), PaidFeature.OFFLINE_PACK)).toBe(true);
  });

  it('잠금 문구: 이름·설명·Plus 소개 — 결제·웹 구독 유도 문구 없음', () => {
    expect(PAID_FEATURE_LABELS[PaidFeature.OFFLINE_PACK]).toBe('오프라인 지도');
    expect(PAID_FEATURE_DESCRIPTIONS[PaidFeature.OFFLINE_PACK]).toContain('Trail Studio Plus');
    expect(OFFLINE_PACK_LOCKED_MESSAGE).toBe(PAID_FEATURE_DESCRIPTIONS[PaidFeature.OFFLINE_PACK]);
    expect(OFFLINE_PACK_LOCKED_MESSAGE).not.toMatch(/웹에서|결제|구독하세요/);
    expect(PLUS_SUMMARY_MESSAGE).toContain('오프라인 지도');
  });
});

describe('계획 상세 "오프라인 저장" 버튼 (F32 — describeOfflinePackButton)', () => {
  const base = { isAvailable: true, isChecking: false, entry: null, progress: null };

  it('없음 → 오프라인 저장, 잠김 → Plus 전용, 확인 중 → 비활성', () => {
    expect(describeOfflinePackButton(base)).toMatchObject({
      kind: OfflinePackButtonKind.SAVE,
      label: '오프라인 저장',
    });
    expect(describeOfflinePackButton({ ...base, isAvailable: false })).toMatchObject({
      kind: OfflinePackButtonKind.LOCKED,
      label: '오프라인 저장 · Plus 전용',
      isDisabled: false,
    });
    expect(describeOfflinePackButton({ ...base, isAvailable: false, isChecking: true })).toMatchObject({
      kind: OfflinePackButtonKind.CHECKING,
      isDisabled: true,
    });
  });

  it('받는 중 → 진행률 % · 취소 (잠김 여부와 상관없이)', () => {
    expect(
      describeOfflinePackButton({ ...base, isAvailable: false, progress: { completed: 21, total: 50 } }),
    ).toMatchObject({ kind: OfflinePackButtonKind.DOWNLOADING, label: '받는 중 42% · 취소' });
  });

  it('완료 → 저장됨 · 용량 (구독이 끝나도 쓰고 지울 수 있게)', () => {
    const entry = createEntry(OfflinePackEntryState.COMPLETE);

    expect(describeOfflinePackButton({ ...base, entry })).toMatchObject({
      kind: OfflinePackButtonKind.SAVED,
      label: '저장됨 · 12.3 MB',
    });
    expect(describeOfflinePackButton({ ...base, isAvailable: false, entry }).kind).toBe(
      OfflinePackButtonKind.SAVED,
    );
  });

  it('끊김 → 이어 받기 (잠겼으면 잠금), 손상 → 다시 오프라인 저장', () => {
    const incomplete = createEntry(OfflinePackEntryState.INCOMPLETE);

    expect(describeOfflinePackButton({ ...base, entry: incomplete }).kind).toBe(OfflinePackButtonKind.RESUME);
    expect(describeOfflinePackButton({ ...base, isAvailable: false, entry: incomplete }).kind).toBe(
      OfflinePackButtonKind.LOCKED,
    );
    expect(
      describeOfflinePackButton({ ...base, entry: createEntry(OfflinePackEntryState.CORRUPT) }).kind,
    ).toBe(OfflinePackButtonKind.SAVE);
  });

  it('진행률은 끝나기 전 99%를 넘지 않는다', () => {
    expect(toDownloadPercent({ completed: 0, total: 0 })).toBe(0);
    expect(toDownloadPercent({ completed: 99, total: 100 })).toBe(99);
    expect(toDownloadPercent({ completed: 100, total: 100 })).toBe(99);
  });
});

describe('오프라인 팩 문구 (F32)', () => {
  it('용량 표시', () => {
    expect(formatByteSize(0)).toBe('0 KB');
    expect(formatByteSize(10)).toBe('1 KB');
    expect(formatByteSize(820 * 1024)).toBe('820 KB');
    expect(formatByteSize(12.34 * 1024 * 1024)).toBe('12.3 MB');
    expect(formatByteSize(1.25 * 1024 * 1024 * 1024)).toBe('1.3 GB');
  });

  it('받기 확인 "지도 타일 약 N장"', () => {
    expect(describeDownloadConfirm(1240)).toContain('지도 타일 약 1,240장을 받습니다.');
  });

  it('실패 문구: 취소는 문구 없음, 나머지는 한글', () => {
    expect(describeOfflinePackFailure(OfflinePackFailureKind.CANCELLED)).toBeNull();

    for (const kind of Object.values(OfflinePackFailureKind)) {
      if (kind !== OfflinePackFailureKind.CANCELLED) {
        expect(describeOfflinePackFailure(kind)).toMatch(/[가-힣]/);
      }
    }
  });

  it('오프라인 배너: 온라인이면 없음, 팩 유무에 따라 문구', () => {
    expect(describeOfflineBanner(true, true)).toBeNull();
    expect(describeOfflineBanner(false, true)).toEqual({
      kind: HikingBannerKind.OFFLINE,
      text: OFFLINE_WITH_PACK_TEXT,
      tone: HikingBannerTone.INFO,
    });
    expect(describeOfflineBanner(false, false)?.text).toBe(OFFLINE_WITHOUT_PACK_TEXT);
    expect(OFFLINE_WITH_PACK_TEXT).toBe('오프라인 — 저장한 지도를 표시합니다');
  });

  it('설정 목록 행·합계', () => {
    const complete = describeOfflinePackRow(createEntry(OfflinePackEntryState.COMPLETE));

    expect(complete.title).toBe('북한산 백운대');
    expect(complete.detail).toMatch(/저장 · 12\.3 MB$/);
    expect(describeOfflinePackRow(createEntry(OfflinePackEntryState.INCOMPLETE)).detail).toBe(
      '받다 멈춤 · 12.3 MB',
    );
    expect(describeOfflinePackRow(createEntry(OfflinePackEntryState.CORRUPT)).title).toBe(
      '손상된 오프라인 지도',
    );
    expect(describeOfflinePackTotal(2, 3 * 1024 * 1024)).toBe('팩 2개 · 3.0 MB');
  });
});

describe('팩 색인 (F32 — OfflinePackIndex)', () => {
  it('완료된 팩만 색인에 넣고, 계획 id로 팩을 찾고, 용량을 더한다', () => {
    const complete = createEntry(OfflinePackEntryState.COMPLETE, { packKey: 'plan-01', planId: 'plan-1' });
    const incomplete = createEntry(OfflinePackEntryState.INCOMPLETE, {
      packKey: 'plan-02',
      planId: 'plan-2',
      baseTiles: ['14/2/2'],
    });
    const index = buildOfflineTileIndex([complete, incomplete]);

    expect(index.get('base/14/1/1')).toBe('plan-01');
    expect(index.get('dem/12/1/1')).toBe('plan-01');
    expect(index.has('base/14/2/2')).toBe(false);
    expect(findOfflinePackForPlan([complete, incomplete], 'plan-2')).toBe(incomplete);
    expect(findOfflinePackForPlan([complete], 'nope')).toBeNull();
    expect(sumOfflinePackBytes([complete, incomplete])).toBe(2 * 12.3 * 1024 * 1024);
  });
});

describe('계획 탭 오프라인 저장본 목록 (F32 — resolvePlanListStatus 확장)', () => {
  const offline = { isOffline: true, offlinePackCount: 2 };

  it('팩이 있고 오프라인이면 목록 상태와 로그인 여부와 상관없이 오프라인 저장본', () => {
    expect(resolvePlanListStatus(LoadState.READY, 3, true, offline)).toBe(MobilePlanListStatus.OFFLINE_PACKS);
    expect(resolvePlanListStatus(LoadState.LOADING, 0, true, offline)).toBe(
      MobilePlanListStatus.OFFLINE_PACKS,
    );
    // 세션이 만료된 채 오프라인
    expect(resolvePlanListStatus(LoadState.IDLE, 0, false, offline)).toBe(MobilePlanListStatus.OFFLINE_PACKS);
  });

  it('온라인이어도 목록 읽기가 실패하면(로그인) 오류 대신 오프라인 저장본', () => {
    expect(resolvePlanListStatus(LoadState.ERROR, 0, true, { isOffline: false, offlinePackCount: 1 })).toBe(
      MobilePlanListStatus.OFFLINE_PACKS,
    );
  });

  it('팩이 없으면 지금까지와 같다 (오프라인이어도)', () => {
    const none = { isOffline: true, offlinePackCount: 0 };

    expect(resolvePlanListStatus(LoadState.ERROR, 0, true, none)).toBe(MobilePlanListStatus.ERROR);
    expect(resolvePlanListStatus(LoadState.IDLE, 0, false, none)).toBe(MobilePlanListStatus.SIGNED_OUT);
  });

  it('온라인 비로그인이면 팩이 있어도 로그인 안내', () => {
    expect(resolvePlanListStatus(LoadState.IDLE, 0, false, { isOffline: false, offlinePackCount: 1 })).toBe(
      MobilePlanListStatus.SIGNED_OUT,
    );
  });

  it('머리 안내: 오프라인이면 저장본 안내, 온라인 읽기 실패면 다시 시도', () => {
    expect(describeOfflinePlanListNotice(MobilePlanListStatus.READY, LoadState.READY, true)).toBeNull();
    expect(describeOfflinePlanListNotice(MobilePlanListStatus.OFFLINE_PACKS, LoadState.ERROR, false)).toEqual(
      {
        text: OFFLINE_PLAN_LIST_NOTICE,
        canRetry: false,
      },
    );
    expect(describeOfflinePlanListNotice(MobilePlanListStatus.OFFLINE_PACKS, LoadState.ERROR, true)).toEqual({
      text: OFFLINE_PLAN_LIST_ERROR_NOTICE,
      canRetry: true,
    });
  });
});

describe('오프라인 지도 표시 (F32)', () => {
  it('온라인: 위성영상, 오프라인: 일반 지도 — 지명은 늘 보인다', () => {
    expect(resolveMobileBaseMapVisibility(true)).toEqual({
      isSatelliteVisible: true,
      isStandardVisible: false,
      isPlaceLabelsVisible: true,
    });
    expect(resolveMobileBaseMapVisibility(false)).toEqual({
      isSatelliteVisible: false,
      isStandardVisible: true,
      isPlaceLabelsVisible: true,
    });
  });

  it('모바일 스타일만 기본 지도·DEM·글리프를 trailpack:// 로 받는다 (데스크탑·웹 스타일은 그대로)', () => {
    const mobile = createMobileMapStyle();
    const desktop = createBaseStyle(1);
    const base = mobile.sources[MapSourceId.BASE_MAP] as VectorSourceSpecification;

    expect(mobile.glyphs).toBe('trailpack://glyphs/{fontstack}/{range}');
    expect(base.tiles).toEqual(['trailpack://base/{z}/{x}/{y}']);
    expect(base.maxzoom).toBe(14);
    expect(base.url).toBeUndefined();
    expect(mobile.sources[MapSourceId.DEM_TERRAIN]).toMatchObject({
      type: 'raster-dem',
      encoding: 'terrarium',
      tiles: ['trailpack://dem/{z}/{x}/{y}'],
    });
    expect(mobile.sources[MapSourceId.DEM_HILLSHADE]).toMatchObject({
      tiles: ['trailpack://dem/{z}/{x}/{y}'],
    });
    expect(mobile.sources[MapSourceId.SATELLITE]).toEqual(desktop.sources[MapSourceId.SATELLITE]);
    expect(desktop.glyphs).toBe('https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf');
    expect((desktop.sources[MapSourceId.BASE_MAP] as VectorSourceSpecification).url).toBe(
      'https://tiles.openfreemap.org/planet',
    );
    expect(validateStyleMin(mobile)).toEqual([]);
  });

  it('Android 뒤로 버튼: 오프라인 팩 시트가 열려 있으면 먼저 닫는다', () => {
    expect(
      resolveMobileBackAction({
        isLoginDialogOpen: false,
        hikingOverlay: HikingOverlay.OFFLINE_PACK_SHEET,
        isFieldReportOpen: false,
        activeTab: MobileTab.PLANS,
        hasSelectedPlan: true,
      }),
    ).toBe(MobileBackAction.CLOSE_HIKING_OVERLAY);
  });
});
