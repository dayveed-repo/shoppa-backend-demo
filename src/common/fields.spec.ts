import {
  emailSchema,
  firstNameSchema,
  lastNameSchema,
  passwordSchema,
} from './fields.js';

const firstMessage = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message;

describe('names', () => {
  it('trims', () => {
    expect(firstNameSchema.parse('  Ada  ')).toBe('Ada');
    expect(lastNameSchema.parse(' Obi ')).toBe('Obi');
  });

  it('refuses blank after trimming', () => {
    expect(firstMessage(firstNameSchema.safeParse('   '))).toBe(
      'Enter your first name.',
    );
    expect(firstMessage(lastNameSchema.safeParse(''))).toBe(
      'Enter your last name.',
    );
  });

  it('refuses more than 50 characters', () => {
    expect(firstNameSchema.safeParse('a'.repeat(51)).success).toBe(false);
  });
});

describe('emailSchema', () => {
  it('trims and lowercases', () => {
    expect(emailSchema.parse(' Ada@Mail.COM ')).toBe('ada@mail.com');
  });

  it('refuses an invalid address', () => {
    expect(firstMessage(emailSchema.safeParse('ada@'))).toBe(
      'Enter a valid email address.',
    );
  });
});

describe('passwordSchema', () => {
  it('accepts 8+ characters with an uppercase letter and a number', () => {
    expect(passwordSchema.parse('Password1')).toBe('Password1');
  });

  it('trims', () => {
    expect(passwordSchema.parse(' Password1 ')).toBe('Password1');
  });

  it.each([
    ['Pass1', 'Your password needs at least 8 characters.'],
    ['password1', 'Your password needs at least 1 uppercase letter.'],
    ['Password', 'Your password needs at least 1 number.'],
    ['   Pa1   ', 'Your password needs at least 8 characters.'],
  ])('refuses %j: %s', (input, message) => {
    expect(firstMessage(passwordSchema.safeParse(input))).toBe(message);
  });

  it('refuses more than 128 characters', () => {
    expect(passwordSchema.safeParse(`A1${'a'.repeat(127)}`).success).toBe(
      false,
    );
  });
});
