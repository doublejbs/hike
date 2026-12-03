import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { PlanRepository } from '@shared/port/PlanRepository';
import { assertPlanId } from '@shared/service/PlanLibraryService';
import { KeyedSerialQueue } from '@shared/util/KeyedSerialQueue';

const PLAN_FILE_EXTENSION = '.json';
/** 원자적 쓰기용 임시 파일 접미사 (`<id>.json.<uuid>.tmp`) */
const TEMPORARY_FILE_SUFFIX = '.tmp';

/**
 * 데스크탑 PlanRepository 어댑터: 계획을 `<directory>/<id>.json` 파일로 저장한다.
 * 같은 id의 쓰기·삭제는 호출 순서대로 직렬화해 늦게 끝난 오래된 쓰기가 최신 내용을 덮어쓰지 않게 한다.
 * 생성 시 이전 실행이 쓰기 도중 끝나 남긴 임시 파일을 정리한다(쓰기·삭제는 정리가 끝난 뒤 진행).
 */
export class PlanStore implements PlanRepository {
  private readonly directory: string;

  private readonly queue = new KeyedSerialQueue();

  private readonly cleanup: Promise<void>;

  constructor(directory: string) {
    this.directory = directory;
    this.cleanup = this.removeTemporaryFiles();
  }

  readAll = async (): Promise<unknown[]> => {
    let fileNames: string[];

    try {
      fileNames = await readdir(this.directory);
    } catch {
      return [];
    }

    const entries = await Promise.all(
      fileNames.filter((fileName) => fileName.endsWith(PLAN_FILE_EXTENSION)).map(this.readPlanFile),
    );

    return entries.filter((entry) => entry !== null);
  };

  write = async (plan: RoutePlan): Promise<void> => {
    const target = this.resolvePath(plan.id);

    await this.cleanup;
    await this.queue.run(plan.id, async () => {
      // 직렬화되어 있지만 이전 실행의 잔여 파일과도 겹치지 않게 고유 접미사를 쓴다
      const temporary = `${target}.${randomUUID()}${TEMPORARY_FILE_SUFFIX}`;

      await mkdir(this.directory, { recursive: true });
      await writeFile(temporary, JSON.stringify(plan, null, 2), 'utf-8');
      await rename(temporary, target);
    });
  };

  remove = async (id: string): Promise<void> => {
    const target = this.resolvePath(id);

    await this.cleanup;
    await this.queue.run(id, async () => {
      await rm(target, { force: true });
    });
  };

  private readPlanFile = async (fileName: string): Promise<unknown> => {
    try {
      return JSON.parse(await readFile(join(this.directory, fileName), 'utf-8')) as unknown;
    } catch {
      return null;
    }
  };

  /** 쓰기 도중 앱이 끝나 남은 임시 파일을 지운다. 실패는 무시한다 (다음 시작 때 다시 시도) */
  private removeTemporaryFiles = async (): Promise<void> => {
    let fileNames: string[];

    try {
      fileNames = await readdir(this.directory);
    } catch {
      return;
    }

    const removeQuietly = async (fileName: string): Promise<void> => {
      try {
        await rm(join(this.directory, fileName), { force: true });
      } catch {
        // 지우지 못한 임시 파일은 목록(.json만 읽음)에 영향을 주지 않는다
      }
    };

    await Promise.all(
      fileNames.filter((fileName) => fileName.endsWith(TEMPORARY_FILE_SUFFIX)).map(removeQuietly),
    );
  };

  /** 파일 경로를 만들기 전에 id 형식(경로 문자 없음)을 다시 확인한다 */
  private resolvePath = (id: string): string => {
    assertPlanId(id);

    return join(this.directory, `${id}${PLAN_FILE_EXTENSION}`);
  };
}
