import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { createValidationPipe } from './validation.pipe.js';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter your first name.'),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
});

const pipe = createValidationPipe();
const run = (value: unknown) =>
  pipe.transform(value, { type: 'body', schema } as never);

describe('validation pipe', () => {
  it('returns the parsed value, so trims and lowercasing apply', async () => {
    await expect(
      run({ name: '  Ada ', email: ' Ada@Mail.COM ', extra: 'x' }),
    ).resolves.toEqual({ name: 'Ada', email: 'ada@mail.com' });
  });

  it('answers 400 with plain messages and one message per field', async () => {
    const error = await run({ name: '   ', email: 'nope' }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: ['Enter your first name.', 'Enter a valid email address.'],
      fields: {
        name: 'Enter your first name.',
        email: 'Enter a valid email address.',
      },
    });
  });

  it('skips parameters without a schema', async () => {
    await expect(
      pipe.transform('raw', { type: 'body' } as never),
    ).resolves.toBe('raw');
  });
});
