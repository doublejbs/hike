import type { EncodedSettings } from '@shared/cloud/SettingsCodec';
import type { CloudGateway } from './CloudGateway';
import { CloudTable } from './CloudTable';

const SETTINGS_CONFLICT_COLUMNS = ['user_id'];

/** user_settings 테이블 (계정당 한 행). 해석·검증은 SettingsCodec이 맡는다 */
export class CloudSettingsRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  /** 저장된 data 원시 값. 행이 없으면 null */
  load = async (): Promise<unknown> => {
    const rows = await this.gateway.selectRows(CloudTable.USER_SETTINGS, ['data']);
    const row = rows[0];

    return row === undefined ? null : (row.data ?? null);
  };

  save = async (settings: EncodedSettings): Promise<void> => {
    await this.gateway.upsertRows(
      CloudTable.USER_SETTINGS,
      [{ data: settings, updated_at: new Date().toISOString() }],
      SETTINGS_CONFLICT_COLUMNS,
    );
  };
}
