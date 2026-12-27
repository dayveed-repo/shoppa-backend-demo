import { z } from 'zod';

/**
 * Every environment value the API reads. The app refuses to start when one is
 * missing or malformed, so a bad deploy fails at boot, not on the first request.
 * Add a value here in the same step that first reads it, and to `.env.example`.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string()
    .trim()
    .regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// connection string'),
});

export type Env = z.infer<typeof envSchema>;

/** `ConfigModule.forRoot({ validate })` hook. Names only the bad keys, never their values. */
export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  return result.data;
}
