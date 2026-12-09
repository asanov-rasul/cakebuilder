import { describe, it, expect } from 'vitest';
import { localDateAfter } from './dates';

describe('localDateAfter', () => {
  it('uses the local calendar day, also just after midnight', () => {
    expect(localDateAfter(1, new Date(2026, 11, 9, 0, 30))).toBe('2026-12-10');
  });
  it('rolls over months and years', () => {
    expect(localDateAfter(1, new Date(2026, 11, 31, 23, 0))).toBe('2027-01-01');
  });
});
