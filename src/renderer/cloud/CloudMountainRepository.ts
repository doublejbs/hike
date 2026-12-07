import { decodeMountain, encodeMountain, isTransientMountainId } from '@shared/cloud/MountainCodec';
import type { RecentEntry } from '@shared/cloud/RecentList';
import type { Mountain } from '@shared/model/Mountain';
import type { CloudGateway, CloudRow } from './CloudGateway';
import { CloudTable } from './CloudTable';

const MOUNTAIN_CONFLICT_COLUMNS = ['user_id', 'mountain_id'];
const MOUNTAIN_ID_COLUMN = 'mountain_id';

/** 서버의 mountain jsonb 중 형식 검증을 통과한 것만 (임시 산(GPX·동서트레일) 제외) */
const readMountain = (row: CloudRow): Mountain | null => {
  const mountain = decodeMountain(row.mountain);

  return mountain && !isTransientMountainId(mountain.id) ? mountain : null;
};

const readRecentEntry = (row: CloudRow): RecentEntry | null => {
  const mountain = readMountain(row);
  const viewedAt = row.viewed_at;

  if (!mountain || typeof viewedAt !== 'string' || Number.isNaN(Date.parse(viewedAt))) {
    return null;
  }

  return { mountain, viewedAt };
};

/** 즐겨찾기(favorite_mountains)·최근 본 산(recent_mountains) 테이블 */
export class CloudMountainRepository {
  private readonly gateway: CloudGateway;

  constructor(gateway: CloudGateway) {
    this.gateway = gateway;
  }

  /** 최근에 추가한 순 */
  listFavorites = async (): Promise<Mountain[]> => {
    const rows = await this.gateway.selectRows(CloudTable.FAVORITE_MOUNTAINS, ['mountain', 'created_at'], {
      column: 'created_at',
      ascending: false,
    });

    return rows.map(readMountain).filter((mountain): mountain is Mountain => mountain !== null);
  };

  addFavorite = async (mountain: Mountain): Promise<void> => {
    await this.gateway.upsertRows(
      CloudTable.FAVORITE_MOUNTAINS,
      [{ mountain_id: mountain.id, mountain: encodeMountain(mountain) }],
      MOUNTAIN_CONFLICT_COLUMNS,
    );
  };

  removeFavorite = async (mountainId: string): Promise<void> => {
    await this.gateway.deleteRows(CloudTable.FAVORITE_MOUNTAINS, MOUNTAIN_ID_COLUMN, [mountainId]);
  };

  /** 최신순 */
  listRecent = async (): Promise<RecentEntry[]> => {
    const rows = await this.gateway.selectRows(CloudTable.RECENT_MOUNTAINS, ['mountain', 'viewed_at'], {
      column: 'viewed_at',
      ascending: false,
    });

    return rows.map(readRecentEntry).filter((entry): entry is RecentEntry => entry !== null);
  };

  /**
   * 본 산을 기록한다. viewed_at은 보내지 않는다 — 서버 트리거(BEFORE INSERT OR UPDATE)가 now()로 정한다
   * (기기 시계가 어긋나도 방금 본 산이 정리되지 않게). 계정당 개수를 넘는 오래된 행은 서버 트리거(AFTER INSERT)가 지운다
   */
  upsertRecent = async (mountain: Mountain): Promise<void> => {
    await this.gateway.upsertRows(
      CloudTable.RECENT_MOUNTAINS,
      [{ mountain_id: mountain.id, mountain: encodeMountain(mountain) }],
      MOUNTAIN_CONFLICT_COLUMNS,
    );
  };
}
