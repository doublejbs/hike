import { serializeGpx } from '@shared/domain/gpx/GpxCodec';
import {
  GPX_FILE_EXTENSION,
  GPX_MIME_TYPE,
  GPX_READ_ERROR_MESSAGE,
  assertGpxFileAcceptable,
  buildGpxFileName,
} from '@shared/domain/gpx/GpxFileRules';
import type { RoutePlan } from '@shared/model/RoutePlan';

/** 다운로드가 시작될 시간을 준 뒤 Blob URL을 해제한다 (ms) */
const REVOKE_DELAY_MS = 60_000;
const FILE_INPUT_ACCEPT = `${GPX_FILE_EXTENSION},${GPX_MIME_TYPE}`;
/** 파일 대화상자가 닫혀 창 포커스가 돌아온 뒤 취소로 판정하기까지 기다리는 시간 (ms) */
const FOCUS_CANCEL_DELAY_MS = 500;

/** 가져오기 검증에 필요한 파일 정보 (File과 호환, 테스트에서는 가짜 객체) */
export interface GpxFileSource {
  name: string;
  size: number;
  text: () => Promise<string>;
}

/** 확장자·크기(20 MB)를 데스크탑과 같은 규칙으로 검사한 뒤 XML 문자열을 읽는다 */
export const readGpxFile = async (file: GpxFileSource): Promise<string> => {
  assertGpxFileAcceptable({ name: file.name, size: file.size });

  try {
    return await file.text();
  } catch {
    throw new Error(GPX_READ_ERROR_MESSAGE);
  }
};

/**
 * `<input type=file>`로 파일 하나를 고른다. 취소하면 null.
 * cancel 이벤트를 지원하지 않는 브라우저를 위해, 대화상자가 닫혀 창 포커스가 돌아온 뒤 잠시 기다려도 파일이 없으면 취소로 본다.
 * 어떤 경로로 끝나든 숨은 input과 리스너를 정리한다.
 */
const pickFile = async (): Promise<File | null> =>
  new Promise((resolve) => {
    const input = document.createElement('input');
    let isFinished = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    input.type = 'file';
    input.accept = FILE_INPUT_ACCEPT;
    input.hidden = true;

    const finish = (file: File | null) => {
      if (isFinished) {
        return;
      }

      isFinished = true;

      if (focusTimer !== null) {
        clearTimeout(focusTimer);
      }

      input.removeEventListener('change', handleChange);
      input.removeEventListener('cancel', handleCancel);
      window.removeEventListener('focus', handleWindowFocus);
      input.remove();
      resolve(file);
    };

    const handleChange = () => finish(input.files?.[0] ?? null);
    const handleCancel = () => finish(null);
    const handleWindowFocus = () => {
      if (focusTimer !== null) {
        clearTimeout(focusTimer);
      }

      // change 이벤트는 포커스 복귀 직후에 올 수 있으므로 잠시 기다린다. 파일이 골라져 있으면 change를 기다린다
      focusTimer = setTimeout(() => {
        focusTimer = null;

        if ((input.files?.length ?? 0) === 0) {
          finish(null);
        }
      }, FOCUS_CANCEL_DELAY_MS);
    };

    input.addEventListener('change', handleChange);
    input.addEventListener('cancel', handleCancel);
    window.addEventListener('focus', handleWindowFocus);
    document.body.append(input);
    input.click();
  });

/** 파일 선택 → 검증 → XML 문자열. 취소 시 null */
export const importGpxFromPicker = async (): Promise<string | null> => {
  const file = await pickFile();

  return file ? readGpxFile(file) : null;
};

/** plan은 validateRoutePlan으로 검증된 계획. Blob 다운로드를 시작하고 파일 이름을 돌려준다 */
export const exportGpxAsDownload = (plan: RoutePlan): string => {
  const fileName = buildGpxFileName(plan.name);
  const url = URL.createObjectURL(new Blob([serializeGpx(plan)], { type: GPX_MIME_TYPE }));
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);

  return fileName;
};
