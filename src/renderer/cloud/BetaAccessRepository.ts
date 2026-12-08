import { CloudErrorKind } from '@shared/cloud/CloudErrorKind';
import type { CloudGateway, CloudRow } from './CloudGateway';
import { toCloudRequestError } from './CloudRequestError';
import { CloudTable } from './CloudTable';

/** app_settings에서 읽는 열 (행은 하나뿐 — id = true 고정) */
const BETA_COLUMNS = ['beta_open'];

/**
 * 베타 기간 전체 개방 설정 읽기 (F14-B, app_settings — authenticated select만, 쓰기는 운영자 SQL).
 * 행이 없거나 값이 boolean true가 아니거나 읽기에 실패하면 false(닫힘) — 실패하면 잠그는 원칙.
 * 단 인증 만료(AUTH_EXPIRED)는 분류된 CloudRequestError로 reject 한다 — 구독 읽기 실패와 같이 보고되어 로그아웃된다.
 */
export class BetaAccessRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  loadIsBetaOpen = async (): Promise<boolean> => {
    let rows: CloudRow[];

    try {
      rows = await this.gateway.selectRows(CloudTable.APP_SETTINGS, BETA_COLUMNS);
    } catch (error) {
      const requestError = toCloudRequestError(error);

      if (requestError.kind === CloudErrorKind.AUTH_EXPIRED) {
        throw requestError;
      }

      return false;
    }

    return rows[0]?.beta_open === true;
  };
}
