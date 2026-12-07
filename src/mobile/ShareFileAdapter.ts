import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { ShareFileResult } from './model/ShareFileResult';
import type { ShareFilePort } from './port/ShareFilePort';
import { isShareCancelledError } from './util/ShareCancel';

/** 캐시 폴더 안 내보내기 폴더 (쓰기 전에 지워서 이전 내보내기 파일이 쌓이지 않게 한다) */
const EXPORT_DIRECTORY = 'gpx-export';

/** 이전 내보내기 폴더를 지운다. 폴더가 없을 수도 있으므로 오류는 무시한다 */
const clearExportDirectory = async () => {
  try {
    await Filesystem.rmdir({ path: EXPORT_DIRECTORY, directory: Directory.Cache, recursive: true });
  } catch {
    // 폴더가 없으면 지울 것이 없다
  }
};

/** @capacitor/filesystem(캐시 폴더)에 쓰고 @capacitor/share로 공유 시트를 여는 ShareFilePort */
export const createShareFileAdapter = (): ShareFilePort => ({
  shareTextFile: async ({ fileName, content, dialogTitle }) => {
    await clearExportDirectory();

    const { uri } = await Filesystem.writeFile({
      path: `${EXPORT_DIRECTORY}/${fileName}`,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });

    try {
      await Share.share({ files: [uri], dialogTitle });
    } catch (error) {
      if (isShareCancelledError(error)) {
        return ShareFileResult.CANCELLED;
      }

      throw error;
    }

    return ShareFileResult.SHARED;
  },
});
