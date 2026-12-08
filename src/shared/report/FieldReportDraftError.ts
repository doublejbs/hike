/** 제보 입력 검증 실패 이유 */
export enum FieldReportDraftError {
  KIND_MISSING = 'kind-missing',
  NOTE_EMPTY = 'note-empty',
  NOTE_TOO_LONG = 'note-too-long',
  NOTE_CONTROL_CHARACTER = 'note-control-character',
  INVALID_POINT = 'invalid-point',
}
