import { shortName, toOfferSummary } from './offer.response.js';

describe('shortName', () => {
  it('keeps the first name and the last initial', () => {
    expect(shortName('Adamu', 'Garbinus')).toBe('Adamu G.');
  });

  it('capitalises the initial and trims', () => {
    expect(shortName(' Chioma ', ' nwosu')).toBe('Chioma N.');
  });

  it('falls back to the first name with no last name', () => {
    expect(shortName('Tunde', '  ')).toBe('Tunde');
  });
});

describe('toOfferSummary', () => {
  it('never returns the shopper’s full last name', () => {
    const summary = toOfferSummary({
      id: 'o1',
      priceAmount: 4_850_000,
      currency: 'NGN',
      status: 'PENDING',
      createdAt: new Date('2026-12-28T15:02:00Z'),
      conversation: { id: 'c1' },
      shopper: {
        id: 'u1',
        firstName: 'Adamu',
        lastName: 'Garbinus',
        avatarUrl: null,
      },
    });
    expect(summary).toEqual({
      id: 'o1',
      priceAmount: 4_850_000,
      currency: 'NGN',
      status: 'PENDING',
      conversationId: 'c1',
      createdAt: '2026-12-28T15:02:00.000Z',
      shopper: { id: 'u1', name: 'Adamu G.', avatarUrl: null },
    });
    expect(JSON.stringify(summary)).not.toContain('Garbinus');
  });
});
