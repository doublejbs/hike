import { CloudErrorKind } from '../cloud/CloudErrorKind';
import { toCloudErrorMessage } from '../cloud/CloudErrorMessage';
import { FIELD_REPORT_DAILY_LIMIT, FIELD_REPORT_TTL_DAYS } from './FieldReportRules';

/** 현장 제보 화면 문구 (F22) */
export const FIELD_REPORT_LIMIT_MESSAGE = `하루 제보 한도(${FIELD_REPORT_DAILY_LIMIT}건)를 넘었습니다. 내일 다시 시도해 주세요.`;
export const FIELD_REPORT_CREATED_MESSAGE = `제보했습니다. ${FIELD_REPORT_TTL_DAYS}일 동안 표시됩니다.`;
export const FIELD_REPORT_DELETED_MESSAGE = '제보를 지웠습니다.';
export const FIELD_REPORT_OFFLINE_MESSAGE = '연결되면 다시 시도해 주세요.';
export const FIELD_REPORT_CREATE_FAILED_MESSAGE = '제보하지 못했습니다. 잠시 후 다시 시도해 주세요.';
export const FIELD_REPORT_DELETE_FAILED_MESSAGE = '제보를 지우지 못했습니다.';
export const FIELD_REPORT_LOAD_FAILED_MESSAGE = '현장 제보를 불러오지 못했습니다.';

/** 제보 쓰기 실패 문구: 한도 초과는 제보 한도 안내, 그 밖은 기존 분류 문구(모르면 fallback) */
export const describeFieldReportFailure = (kind: CloudErrorKind, fallback: string): string =>
  kind === CloudErrorKind.LIMIT_EXCEEDED ? FIELD_REPORT_LIMIT_MESSAGE : toCloudErrorMessage(kind, fallback);
