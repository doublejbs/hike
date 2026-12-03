import { clamp } from '../util/MathUtil';
import { isRecord } from '../util/TypeGuard';

/** 서버(user_settings.data)에 저장하는 형식 버전 */
export const SETTINGS_VERSION = 1;
export const MIN_SETTINGS_EXAGGERATION = 1;
export const MAX_SETTINGS_EXAGGERATION = 2;

/** 계정에 저장하는 사용자 설정. K는 레이어 id (shared는 renderer의 LayerId를 몰라 인자로 받는다) */
export interface UserSettings<K extends string = string> {
  visibility: Partial<Record<K, boolean>>;
  exaggeration: number;
}

/** user_settings.data에 넣는 JSON */
export interface EncodedSettings {
  version: number;
  visibility: Record<string, boolean>;
  exaggeration: number;
}

export const encodeSettings = <K extends string>(settings: UserSettings<K>): EncodedSettings => {
  const visibility: Record<string, boolean> = {};

  for (const [id, visible] of Object.entries<boolean | undefined>(settings.visibility)) {
    if (typeof visible === 'boolean') {
      visibility[id] = visible;
    }
  }

  return { version: SETTINGS_VERSION, visibility, exaggeration: settings.exaggeration };
};

/**
 * 서버에서 읽은 설정을 검증한다. 형식이 깨졌으면 기본값, 알 수 없는 레이어·불리언 아닌 값은 무시(기본값 유지),
 * 과장은 유한수면 1.0–2.0으로 clamp·아니면 기본값. version은 아직 1뿐이라 해석에 쓰지 않는다.
 */
export const decodeSettings = <K extends string>(
  raw: unknown,
  knownLayerIds: readonly K[],
  defaults: UserSettings<K>,
): UserSettings<K> => {
  const visibility: Partial<Record<K, boolean>> = { ...defaults.visibility };

  if (!isRecord(raw)) {
    return { visibility, exaggeration: defaults.exaggeration };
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

  return { visibility, exaggeration };
};
