import { describe, expect, it } from 'vitest';
import { normalizeCustomerPhone } from '@shared/billing/CustomerPhone';

describe('구매자 휴대폰 번호 정리 (normalizeCustomerPhone)', () => {
  it('하이픈·공백·점을 지우고 숫자만 돌려준다', () => {
    expect(normalizeCustomerPhone('010-1234-5678')).toBe('01012345678');
    expect(normalizeCustomerPhone(' 010 1234 5678 ')).toBe('01012345678');
    expect(normalizeCustomerPhone('010.1234.5678')).toBe('01012345678');
    expect(normalizeCustomerPhone('011-123-4567')).toBe('0111234567');
  });

  it('국내 휴대폰 번호 형식이 아니면 null', () => {
    expect(normalizeCustomerPhone('')).toBeNull();
    expect(normalizeCustomerPhone('02-123-4567')).toBeNull();
    expect(normalizeCustomerPhone('010-123-456')).toBeNull();
    expect(normalizeCustomerPhone('010-1234-56789')).toBeNull();
    expect(normalizeCustomerPhone('+82-10-1234-5678')).toBeNull();
    expect(normalizeCustomerPhone('010-12a4-5678')).toBeNull();
  });
});
