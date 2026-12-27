import { phoneSchema, toE164 } from './phone.js';

describe('toE164', () => {
  it.each([
    ['08031234567'],
    ['803 123 4567'],
    ['2348031234567'],
    ['+234 803 123 4567'],
    ['  +2348031234567  '],
  ])('reads %j as +2348031234567', (input) => {
    expect(toE164(input)).toBe('+2348031234567');
  });

  it.each([['0803123456'], ['12345'], ['not a number'], ['']])(
    'rejects %j',
    (input) => {
      expect(toE164(input)).toBeNull();
    },
  );

  it('rejects a valid number from another country', () => {
    expect(toE164('+447911123456')).toBeNull();
  });
});

describe('phoneSchema', () => {
  it('outputs E.164', () => {
    expect(phoneSchema.parse(' 0803 123 4567 ')).toBe('+2348031234567');
  });

  it('explains a bad number in plain words', () => {
    const result = phoneSchema.safeParse('0803');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'Enter a valid Nigerian phone number.',
    );
  });
});
