import { clamp } from '../util/MathUtil';
import { isRecord } from '../util/TypeGuard';

/** 서버(user_settings.data)에 저장하는 형식 버전 */
export const SETTINGS_VERSION = 1;
export const MIN_SETTINGS_EXAGGERATION = 1;
export const MAX_SETTINGS_EXAGGERATION = 2;

/**
 * 계정에 저장하는 사용자 설정. K는 레이어 id, B는 배경 지도 id
 * (shared는 renderer의 LayerId·BaseMapId를 몰라 인자로 받는다)
 */
export interface UserSettings<K extends string = string, B extends string = string> {
  visibility: Partial<Record<K, boolean>>;
  exaggeration: number;
  baseMap: B;
}

/** user_settings.data에 넣는 JSON */
export interface EncodedSettings {
  version: number;
  visibility: Record<string, boolean>;
  exaggeration: number;
  /** 배경 지도 id. encodeSettings는 항상 넣고, 이 필드가 생기기 전에 저장된 형식(버전 1)에는 없다 */
  baseMap?: string;
}

export const encodeSettings = <K extends string, B extends string>(
  settings: UserSettings<K, B>,
): EncodedSettings => {
  const visibility: Record<string, boolean> = {};

  for (const [id, visible] of Object.entries<boolean | undefined>(settings.visibility)) {
    if (typeof visible === 'boolean') {
      visibility[id] = visible;
    }
  }

  return {
    version: SETTINGS_VERSION,
    visibility,
    exaggeration: settings.exaggeration,
    baseMap: settings.baseMap,
  };
};

/**
 * 서버에서 읽은 설정을 검증한다. 형식이 깨졌으면 기본값, 알 수 없는 레이어·불리언 아닌 값은 무시(기본값 유지),
 * 과장은 유한수면 1.0–2.0으로 clamp·아니면 기본값. 배경 지도는 아는 id 문자열일 때만 쓰고 아니면(필드가 없는
 * 이전 저장분 포함) 기본값. version은 아직 1뿐이라 해석에 쓰지 않는다(배경 지도는 필드 추가라 버전을 올리지 않음).
 */
export const decodeSettings = <K extends string, B extends string>(
  raw: unknown,
  knownLayerIds: readonly K[],
  defaults: UserSettings<K, B>,
  knownBaseMapIds: readonly B[],
): UserSettings<K, B> => {
  const visibility: Partial<Record<K, boolean>> = { ...defaults.visibility };

  if (!isRecord(raw)) {
    return { visibility, exaggeration: defaults.exaggeration, baseMap: defaults.baseMap };
  }

  const storedVisibility = isRecord(raw.visibility) ? raw.visibility : {};

  for (const id of knownLayerIds) {
    const visible = Object.hasOwn(storedVisibility, id) ? storedVisibility[id] : undefined;

    if (typeof visible === 'boolean') {
      visibility[id] = visible;
    }
  }

  const exaggeration =
    typeof raw.exaggeration === 'number' && Number.isFinite(raw.exaggeration)
      ? clamp(raw.exaggeration, MIN_SETTINGS_EXAGGERATION, MAX_SETTINGS_EXAGGERATION)
      : defaults.exaggeration;
  const storedBaseMap = raw.baseMap;
  const baseMap = knownBaseMapIds.find((id) => id === storedBaseMap) ?? defaults.baseMap;

  return { visibility, exaggeration, baseMap };
};
