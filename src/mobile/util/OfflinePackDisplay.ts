import { PaidFeature } from '@shared/billing/PaidFeature';
import { PAID_FEATURE_DESCRIPTIONS } from '@renderer/ui/billing/SubscriptionDisplay';
import { formatDateTime } from '@renderer/util/Format';
import { HikingBannerKind } from '@mobile/model/HikingBannerKind';
import { HikingBannerTone } from '@mobile/model/HikingBannerTone';
import { OfflinePackButtonKind } from '@mobile/model/OfflinePackButtonKind';
import { OfflinePackEntryState } from '@mobile/model/OfflinePackEntryState';
import { OfflinePackFailureKind } from '@mobile/model/OfflinePackFailureKind';
import type { OfflinePackProgress } from '@mobile/offline/OfflinePackDownloader';
import type { HikingBanner } from './HikingDisplay';
import type { OfflinePackEntry } from './OfflinePackIndex';

const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;
const GIGABYTE = MEGABYTE * 1024;
const PERCENT = 100;

/** 오프라인인데 이 계획의 팩이 있을 때 (docs/MobileSpec.md 17.6) */
export const OFFLINE_WITH_PACK_TEXT = '오프라인 — 저장한 지도를 표시합니다';
/** 오프라인인데 이 계획의 팩이 없을 때 */
export const OFFLINE_WITHOUT_PACK_TEXT = '오프라인 — 저장한 지도가 없어 지도가 보이지 않을 수 있습니다';
export const OFFLINE_PACK_SAVED_MESSAGE = '오프라인 지도를 저장했습니다.';
export const OFFLINE_PACK_DELETED_MESSAGE = '오프라인 지도를 삭제했습니다.';
export const OFFLINE_PACK_DELETE_FAILED_MESSAGE = '오프라인 지도를 삭제하지 못했습니다.';
/** 잠긴 기능 안내 (결제·외부 결제 안내 없음 — docs/MobileSpec.md 6) */
export const OFFLINE_PACK_LOCKED_MESSAGE = PAID_FEATURE_DESCRIPTIONS[PaidFeature.OFFLINE_PACK];
export const OFFLINE_PACK_PLUS_BADGE = 'Plus 전용';
/** 오프라인 계획 목록 머리 안내 */
export const OFFLINE_PLAN_LIST_NOTICE = '오프라인 저장본입니다. 연결되면 최신 계획을 불러옵니다.';
export const OFFLINE_PLAN_LIST_ERROR_NOTICE = '계획 목록을 불러오지 못해 오프라인 저장본을 보여 드립니다.';
export const OFFLINE_PACK_BADGE = '오프라인';
export const CORRUPT_PACK_TITLE = '손상된 오프라인 지도';

const FAILURE_MESSAGES: Record<OfflinePackFailureKind, string | null> = {
  [OfflinePackFailureKind.OFFLINE]: '인터넷에 연결된 상태에서 받아 주세요.',
  [OfflinePackFailureKind.NETWORK]: '지도를 받다가 연결이 끊겼습니다. "이어 받기"를 눌러 이어서 받아 주세요.',
  [OfflinePackFailureKind.STORAGE]: '기기에 저장하지 못했습니다. 저장 공간을 확인해 주세요.',
  [OfflinePackFailureKind.INVALID_PLAN]:
    '이 계획은 오프라인 지도로 저장할 수 없습니다. 경로가 없거나 너무 깁니다.',
  [OfflinePackFailureKind.BLOCKED_URL]: '지도 서버 응답이 올바르지 않아 받지 못했습니다.',
  [OfflinePackFailureKind.CANCELLED]: null,
};

/** 받기 실패 문구. 사용자 취소는 문구 없음(null) */
export const describeOfflinePackFailure = (kind: OfflinePackFailureKind): string | null =>
  FAILURE_MESSAGES[kind];

/** 알 수 없는 오류 */
export const OFFLINE_PACK_UNKNOWN_FAILURE_MESSAGE = '오프라인 지도를 받지 못했습니다.';

/** 바이트 → "820 KB" / "12.3 MB" / "1.2 GB" (0보다 크면 최소 1 KB) */
export const formatByteSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }

  if (bytes >= GIGABYTE) {
    return `${(bytes / GIGABYTE).toFixed(1)} GB`;
  }

  if (bytes >= MEGABYTE) {
    return `${(bytes / MEGABYTE).toFixed(1)} MB`;
  }

  return `${Math.max(1, Math.round(bytes / KILOBYTE)).toLocaleString('en-US')} KB`;
};

/** 진행률 % (0–99 — 끝나기 전에는 100%를 보이지 않는다) */
export const toDownloadPercent = ({ completed, total }: OfflinePackProgress): number => {
  if (total <= 0 || completed <= 0) {
    return 0;
  }

  return Math.min(PERCENT - 1, Math.floor((completed / total) * PERCENT));
};

/** 받기 확인 문구 "지도 타일 약 1,240장을 받습니다." */
export const describeDownloadConfirm = (tileCount: number): string =>
  `지도 타일 약 ${tileCount.toLocaleString('en-US')}장을 받습니다. 받는 동안 앱을 켜 두세요. Wi-Fi에서 받는 것을 권장합니다.`;

/** 계획 상세 하단 버튼 */
export interface OfflinePackButton {
  kind: OfflinePackButtonKind;
  label: string;
  /** 화면 낭독기용 설명 */
  ariaLabel: string;
  isDisabled: boolean;
}

export interface OfflinePackButtonInput {
  /** Plus(또는 베타 개방)로 새로 받을 수 있는지 */
  isAvailable: boolean;
  /** 로그인·구독 상태를 확인하는 중인지 */
  isChecking: boolean;
  /** 이 계획의 팩 (보이는 팩 중에서). 없으면 null */
  entry: OfflinePackEntry | null;
  /** 받는 중이면 진행률, 아니면 null */
  progress: OfflinePackProgress | null;
}

/**
 * 하단 "오프라인 저장" 버튼 상태 (docs/MobileSpec.md 17.6):
 * 받는 중 → 진행률(누르면 취소), 완료 → "저장됨 · 12.3 MB"(다시 받기·삭제 시트 — 구독이 끝나도 쓰고 지울 수 있다),
 * 끊김 → "이어 받기"(잠겼으면 잠금), 없음(손상 포함) → "오프라인 저장"(잠겼으면 잠금, 확인 중이면 비활성)
 */
export const describeOfflinePackButton = ({
  isAvailable,
  isChecking,
  entry,
  progress,
}: OfflinePackButtonInput): OfflinePackButton => {
  if (progress !== null) {
    const percent = toDownloadPercent(progress);

    return {
      kind: OfflinePackButtonKind.DOWNLOADING,
      label: `받는 중 ${percent}% · 취소`,
      ariaLabel: `오프라인 지도를 받는 중입니다 ${percent}%. 누르면 받기를 멈춥니다`,
      isDisabled: false,
    };
  }

  if (entry?.state === OfflinePackEntryState.COMPLETE && entry.manifest !== null) {
    const sizeText = formatByteSize(entry.manifest.byteSize);

    return {
      kind: OfflinePackButtonKind.SAVED,
      label: `저장됨 · ${sizeText}`,
      ariaLabel: `오프라인 지도 저장됨, ${sizeText}. 누르면 다시 받거나 삭제할 수 있습니다`,
      isDisabled: false,
    };
  }

  if (isAvailable && entry?.state === OfflinePackEntryState.INCOMPLETE) {
    return {
      kind: OfflinePackButtonKind.RESUME,
      label: '이어 받기',
      ariaLabel: '오프라인 지도 이어 받기',
      isDisabled: false,
    };
  }

  if (isAvailable) {
    return {
      kind: OfflinePackButtonKind.SAVE,
      label: '오프라인 저장',
      ariaLabel: '오프라인 지도 저장',
      isDisabled: false,
    };
  }

  if (isChecking) {
    return {
      kind: OfflinePackButtonKind.CHECKING,
      label: '오프라인 저장',
      ariaLabel: '오프라인 지도 — 구독 상태를 확인하는 중입니다',
      isDisabled: true,
    };
  }

  return {
    kind: OfflinePackButtonKind.LOCKED,
    label: `오프라인 저장 · ${OFFLINE_PACK_PLUS_BADGE}`,
    ariaLabel: `오프라인 지도 — ${OFFLINE_PACK_PLUS_BADGE} 기능입니다`,
    isDisabled: false,
  };
};

/** 계획 상세 오프라인 배너 — 온라인이면 없음 */
export const describeOfflineBanner = (isOnline: boolean, hasCompletePack: boolean): HikingBanner | null => {
  if (isOnline) {
    return null;
  }

  return {
    kind: HikingBannerKind.OFFLINE,
    text: hasCompletePack ? OFFLINE_WITH_PACK_TEXT : OFFLINE_WITHOUT_PACK_TEXT,
    tone: HikingBannerTone.INFO,
  };
};

/** 설정 "오프라인 지도" 목록 한 줄 */
export interface OfflinePackRow {
  packKey: string;
  title: string;
  /** "12.08 (화) 21:30 저장 · 12.3 MB" */
  detail: string;
}

/** 설정 목록 행 문구 (완료·받다 만 팩·손상) */
export const describeOfflinePackRow = (entry: OfflinePackEntry): OfflinePackRow => {
  const { manifest } = entry;

  if (manifest === null) {
    return {
      packKey: entry.packKey,
      title: CORRUPT_PACK_TITLE,
      detail: '읽을 수 없는 팩입니다 · 삭제만 할 수 있습니다',
    };
  }

  const savedAtMs = Date.parse(manifest.savedAt);
  const savedText = Number.isNaN(savedAtMs) ? '' : `${formatDateTime(new Date(savedAtMs))} `;
  const stateText = entry.state === OfflinePackEntryState.COMPLETE ? `${savedText}저장` : '받다 멈춤';

  return {
    packKey: entry.packKey,
    title: manifest.plan.name,
    detail: `${stateText} · ${formatByteSize(manifest.byteSize)}`,
  };
};

/** 설정 "오프라인 지도" 합계 "팩 2개 · 24.6 MB" */
export const describeOfflinePackTotal = (count: number, bytes: number): string =>
  `팩 ${count.toLocaleString('en-US')}개 · ${formatByteSize(bytes)}`;
