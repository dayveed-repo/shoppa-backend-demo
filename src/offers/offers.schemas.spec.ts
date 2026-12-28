import { createOfferSchema } from './offers.schemas.js';

const messages = (body: unknown) => {
  const result = createOfferSchema.safeParse(body);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe('createOfferSchema', () => {
  it('accepts a price and trims the message', () => {
    expect(
      createOfferSchema.parse({ price: 48_500, message: '  I can go today. ' }),
    ).toEqual({ price: 48_500, message: 'I can go today.' });
  });

  it('accepts ₦1 and ₦10,000,000', () => {
    expect(messages({ price: 1, message: 'Hi' })).toEqual([]);
    expect(messages({ price: 10_000_000, message: 'Hi' })).toEqual([]);
  });

  it('refuses a missing, partial, too small or too large price', () => {
    expect(messages({ message: 'Hi' })).toEqual(['Enter your price.']);
    expect(messages({ price: 10.5, message: 'Hi' })).toEqual([
      'Enter your price in whole naira.',
    ]);
    expect(messages({ price: 0, message: 'Hi' })).toEqual([
      'Enter a price of at least ₦1.',
    ]);
    expect(messages({ price: 10_000_001, message: 'Hi' })).toEqual([
      'Your price can be at most ₦10,000,000.',
    ]);
  });

  it('refuses a price sent as text', () => {
    expect(messages({ price: '48500', message: 'Hi' })).toEqual([
      'Enter your price.',
    ]);
  });

  it('refuses an empty or blank message', () => {
    expect(messages({ price: 100 })).toEqual(['Write a message to the buyer.']);
    expect(messages({ price: 100, message: '   ' })).toEqual([
      'Write a message to the buyer.',
    ]);
  });

  it('allows 500 characters and refuses 501', () => {
    expect(messages({ price: 100, message: 'a'.repeat(500) })).toEqual([]);
    expect(messages({ price: 100, message: 'a'.repeat(501) })).toEqual([
      'Your message can be at most 500 characters.',
    ]);
  });
});
