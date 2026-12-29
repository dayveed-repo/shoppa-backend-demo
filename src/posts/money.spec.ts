import {
  BUDGET_LIMITS,
  lagosDate,
  planInstalments,
  planOrderPayments,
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
    [5_000_000, 3, [1_666_666, 1_666_666, 1_666_668]],
    [100, 3, [33, 33, 34]],
    [101, 2, [50, 51]],
    [1, 3, [0, 0, 1]],
    [7, 1, [7]],
  ])('splits %i into %i parts', (total, parts, expected) => {
    expect(splitAmount(total, parts)).toEqual(expected);
  });

  it('puts the leftover on the last part only', () => {
    const [first, second, last] = splitAmount(5_000_000, 3);
    expect(first).toBe(second);
    expect(last).toBeGreaterThanOrEqual(first);
    expect(last - first).toBeLessThan(3);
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
      { position: 1, amount: 1_666_666 },
      { position: 2, amount: 1_666_666 },
      { position: 3, amount: 1_666_668 },
    ]);
  });
});

describe('lagosDate', () => {
  it('uses the Lagos calendar day (UTC+1)', () => {
    expect(lagosDate(new Date('2026-12-29T10:00:00Z'))).toEqual(
      new Date('2026-12-29T00:00:00Z'),
    );
    // 23:30 UTC is already 00:30 the next day in Lagos.
    expect(lagosDate(new Date('2026-12-29T23:30:00Z'))).toEqual(
      new Date('2026-12-30T00:00:00Z'),
    );
  });
});

describe('planOrderPayments', () => {
  const now = new Date('2026-12-29T13:24:00Z');

  it('makes one payment due today for a full payment', () => {
    expect(planOrderPayments('FULL', 5_000_000, now)).toEqual([
      { position: 1, amount: 5_000_000, dueOn: new Date('2026-12-29') },
    ]);
  });

  it('splits the offer price weekly, leftover on the last', () => {
    expect(planOrderPayments('THREE_INSTALMENTS', 5_000_000, now)).toEqual([
      { position: 1, amount: 1_666_666, dueOn: new Date('2026-12-29') },
      { position: 2, amount: 1_666_666, dueOn: new Date('2027-01-05') },
      { position: 3, amount: 1_666_668, dueOn: new Date('2027-01-12') },
    ]);
  });

  it('adds up to the price exactly for any price', () => {
    for (const price of [100, 101, 4_850_001, 1_000_000_000]) {
      for (const type of [
        'FULL',
        'TWO_INSTALMENTS',
        'THREE_INSTALMENTS',
      ] as const) {
        const sum = planOrderPayments(type, price, now).reduce(
          (total, p) => total + p.amount,
          0,
        );
        expect(sum).toBe(price);
      }
    }
  });

  it('never makes a payment of nothing', () => {
    expect(() => planOrderPayments('THREE_INSTALMENTS', 2, now)).toThrow(
      RangeError,
    );
  });
});
