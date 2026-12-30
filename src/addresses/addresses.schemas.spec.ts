import {
  ADDRESS_MESSAGES,
  addressKey,
  createAddressSchema,
  tidyAddress,
} from './addresses.schemas.js';

const parse = (address: unknown) => createAddressSchema.safeParse({ address });
const firstError = (address: unknown) => {
  const result = parse(address);
  return result.success ? undefined : result.error.issues[0].message;
};

describe('address rules', () => {
  it('trims and turns runs of spaces and line breaks into one space', () => {
    expect(tidyAddress('  12  Allen\n Avenue,\tIkeja ')).toBe(
      '12 Allen Avenue, Ikeja',
    );
    expect(parse('  12  Allen\n Avenue ').data).toEqual({
      address: '12 Allen Avenue',
    });
  });

  it('makes the same key whatever the case or spacing', () => {
    expect(addressKey(' 12 ALLEN  avenue ')).toBe('12 allen avenue');
    expect(addressKey('12 Allen Avenue')).toBe(addressKey('12  allen AVENUE'));
  });

  it('asks for the address when missing or only spaces', () => {
    expect(firstError(undefined)).toBe(ADDRESS_MESSAGES.empty);
    expect(firstError('   ')).toBe(ADDRESS_MESSAGES.empty);
  });

  it('needs 5 to 200 characters after tidying', () => {
    expect(firstError('Ikej')).toBe(ADDRESS_MESSAGES.tooShort);
    expect(firstError('Ikeja')).toBeUndefined();
    expect(firstError('a'.repeat(200))).toBeUndefined();
    expect(firstError('a'.repeat(201))).toBe(ADDRESS_MESSAGES.tooLong);
    // Spaces removed by tidying don't count towards the limit.
    expect(
      firstError(`${'a'.repeat(100)}     ${'b'.repeat(99)}`),
    ).toBeUndefined();
  });
});
