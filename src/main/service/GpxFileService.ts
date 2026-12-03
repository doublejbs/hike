import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import {
  GPX_READ_ERROR_MESSAGE,
  assertGpxFileAcceptable,
  buildGpxFileName,
} from '@shared/domain/gpx/GpxFileRules';
import { serializeGpx } from '@shared/domain/gpx/GpxCodec';
import type { RoutePlan } from '@shared/model/RoutePlan';
import type { BrowserWindow } from 'electron';
import { dialog } from 'electron';

const GPX_FILTERS = [{ name: 'GPX', extensions: ['gpx'] }];

/** GPX 내보내기·가져오기 (네이티브 파일 대화상자). 파일 이름·크기·형식 규칙은 웹과 같은 GpxFileRules를 쓴다 */
export class GpxFileService {
  /** 저장 경로를 반환, 취소 시 null */
  exportGpx = async (window: BrowserWindow, plan: RoutePlan): Promise<string | null> => {
    const result = await dialog.showSaveDialog(window, {
      title: 'GPX 내보내기',
      defaultPath: buildGpxFileName(plan.name),
      filters: GPX_FILTERS,
    });

    if (result.canceled || !result.filePath) {
      return null;
    }

    try {
      await writeFile(result.filePath, serializeGpx(plan), 'utf-8');
    } catch {
      throw new Error('GPX 파일을 저장하지 못했습니다.');
    }

    return result.filePath;
  };

  /** 선택한 GPX 파일의 XML 문자열을 반환, 취소 시 null */
  importGpx = async (window: BrowserWindow): Promise<string | null> => {
    const result = await dialog.showOpenDialog(window, {
      title: 'GPX 가져오기',
      filters: GPX_FILTERS,
      properties: ['openFile'],
    });
    const filePath = result.filePaths[0];

    if (result.canceled || filePath === undefined) {
      return null;
    }

    assertGpxFileAcceptable({ name: basename(filePath), size: await this.readFileSize(filePath) });

    try {
      return await readFile(filePath, 'utf-8');
    } catch {
      throw new Error(GPX_READ_ERROR_MESSAGE);
    }
  };

  private readFileSize = async (filePath: string): Promise<number> => {
    try {
      const { size } = await stat(filePath);

      return size;
    } catch {
      throw new Error(GPX_READ_ERROR_MESSAGE);
    }
  };
}
