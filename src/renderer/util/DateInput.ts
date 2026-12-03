const pad2 = (value: number): string => String(value).padStart(2, '0');

/** ISO → datetime-local 입력값 (로컬 시각) */
export const toLocalInputValue = (iso: string): string => {
  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

/** datetime-local 입력값 → ISO. 잘못된 값이면 null */
export const fromLocalInputValue = (value: string): string | null => {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/** 기본 출발 시각: 내일 07:00 (로컬) */
export const createDefaultDeparture = (): string => {
  const date = new Date();

  date.setDate(date.getDate() + 1);
  date.setHours(7, 0, 0, 0);

  return date.toISOString();
};
