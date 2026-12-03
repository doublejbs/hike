import type { AccountUser } from '@renderer/model/AccountUser';
import { isRecord } from '@shared/util/TypeGuard';

/** Supabase User 중 화면 표시에 쓰는 부분 */
export interface AuthUserSource {
  id: string;
  email?: string | null;
  user_metadata?: unknown;
}

/** 공급자 프로필에서 표시 이름을 찾는 순서 (Google: full_name·name, Kakao: nickname·name, GitHub: user_name) */
const DISPLAY_NAME_KEYS = ['full_name', 'name', 'nickname', 'user_name', 'preferred_username'];
const MAX_DISPLAY_TEXT_LENGTH = 100;

const readDisplayText = (value: unknown): string | null => {
  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();

  return text === '' ? null : text.slice(0, MAX_DISPLAY_TEXT_LENGTH);
};

const findDisplayName = (metadata: unknown): string | null => {
  if (!isRecord(metadata)) {
    return null;
  }

  for (const key of DISPLAY_NAME_KEYS) {
    const name = readDisplayText(metadata[key]);

    if (name !== null) {
      return name;
    }
  }

  return null;
};

/** 화면에 보여 줄 사용자 정보만 꺼낸다 (토큰·공급자 원본 메타데이터는 버린다) */
export const toAccountUser = (user: AuthUserSource): AccountUser => ({
  id: user.id,
  displayName: findDisplayName(user.user_metadata),
  email: readDisplayText(user.email),
});
