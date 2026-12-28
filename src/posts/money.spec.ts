import {
  BUDGET_LIMITS,
  planInstalments,
  splitAmount,
  toMinorUnits,
} from './money.js';

describe('toMinorUnits', () => {
  it('turns whole naira into kobo', () => {
    expect(toMinorUnits(1)).toBe(100);
    expect(toMinorUnits(50_000)).toBe(5_000_000);
  });

  it('keeps the largest budget inside a Postgres integer', () => {
    expect(toMinorUnits(BUDGET_LIMITS.max)).toBeLessThanOrEqual(2_147_483_647);
  });
});

describe('splitAmount', () => {
  it.each([
    [5_000_000, 2, [2_500_000, 2_500_000]],
    [5_000_000, 3, [1_666_667, 1_666_667, 1_666_666]],
    [100, 3, [34, 33, 33]],
    [1, 3, [1, 0, 0]],
    [7, 1, [7]],
  ])('splits %i into %i parts', (total, parts, expected) => {
    expect(splitAmount(total, parts)).toEqual(expected);
  });

  it('always adds back up to the total', () => {
    for (const total of [1, 99, 100, 101, 1_234_567, 1_000_000_000]) {
      for (const parts of [1, 2, 3]) {
        const sum = splitAmount(total, parts).reduce((a, b) => a + b, 0);
        expect(sum).toBe(total);
      }
    }
  });

  it('refuses fractions and nonsense', () => {
    expect(() => splitAmount(10.5, 2)).toThrow(RangeError);
    expect(() => splitAmount(-1, 2)).toThrow(RangeError);
    expect(() => splitAmount(10, 0)).toThrow(RangeError);
  });
});

describe('planInstalments', () => {
  it('has no rows for a full payment', () => {
    expect(planInstalments('FULL', 5_000_000)).toEqual([]);
  });

  it('numbers the payments from 1', () => {
    expect(planInstalments('TWO_INSTALMENTS', 5_000_000)).toEqual([
      { position: 1, amount: 2_500_000 },
      { position: 2, amount: 2_500_000 },
    ]);
    expect(planInstalments('THREE_INSTALMENTS', 5_000_000)).toEqual([
      { position: 1, amount: 1_666_667 },
      { position: 2, amount: 1_666_667 },
      { position: 3, amount: 1_666_666 },
    ]);
  });
});
