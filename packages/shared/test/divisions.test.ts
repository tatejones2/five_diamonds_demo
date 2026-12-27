import { expect, it } from 'vitest';
import { ageRangeLabel, feeRangeLabel, formatFee } from '../src';

it('sums up fees', () => {
  expect(feeRangeLabel([10000, 40000, 25000])).toBe('$100-$400');
  expect(feeRangeLabel([35000, null, 35000])).toBe('$350');
  expect(feeRangeLabel([null])).toBeNull();
  expect(feeRangeLabel([])).toBeNull();
  expect(formatFee(9950)).toBe('$99.50');
});

it('sums up ages without hiding gaps', () => {
  expect(ageRangeLabel(['7U', '8U', '9U', '10U', '11U', '12U', '13U', '14U', '15U'])).toBe('7U-15U');
  expect(ageRangeLabel(['8U', '10U', '12U'])).toBe('8U · 10U · 12U');
  expect(ageRangeLabel(['10U', '11U'])).toBe('10U · 11U');
  expect(ageRangeLabel(['10U', 'Open', '11U'])).toBe('10U · Open · 11U');
  expect(ageRangeLabel([])).toBe('');
});
