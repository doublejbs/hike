import type { ShareFileResult } from '@mobile/model/ShareFileResult';

/** 공유할 텍스트 파일 */
export interface ShareFileRequest {
  fileName: string;
  content: string;
  /** 공유 시트 제목 (Android) */
  dialogTitle: string;
}

/** 파일 공유 포트 (실제 앱: @capacitor/filesystem + @capacitor/share — ShareFileAdapter) */
export interface ShareFilePort {
  /** 파일을 기기 안에 만들고 OS 공유 시트를 연다. 시트를 닫으면 CANCELLED, 그 밖의 실패는 reject */
  shareTextFile: (request: ShareFileRequest) => Promise<ShareFileResult>;
}
