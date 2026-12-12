import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv as parseDotEnv } from 'node:util';
import { z } from 'zod';

/**
 * Configuration comes from environment variables, validated once at startup.
 * A missing or invalid value stops the service immediately with a clear message.
 *
 * `baseEnvShape` holds settings every service needs; each service extends it with its
 * own (port, database, URLs of the services it calls).
 */
export const baseEnvShape = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  REDIS_URL: z.string().startsWith('redis'),
  RABBITMQ_URL: z.string().startsWith('amqp'),
  /** Verifies access tokens issued by the gateway. */
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  /** Shared secret for service-to-service calls on /internal routes. */
  INTERNAL_SERVICE_TOKEN: z.string().min(32, 'INTERNAL_SERVICE_TOKEN must be at least 32 characters'),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
};

export const fieldEncryptionKey = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64');

export const mongoUri = z.string().startsWith('mongodb');
export const port = z.coerce.number().int().positive();
export const serviceUrl = z.string().url();

/** Injection token for the validated environment of the running service. */
export const ENV = Symbol('ENV');

export type BaseEnv = {
  NODE_ENV: 'development' | 'test' | 'production';
  REDIS_URL: string;
  RABBITMQ_URL: string;
  JWT_ACCESS_SECRET: string;
  INTERNAL_SERVICE_TOKEN: string;
  CORS_ORIGINS: string[];
};

/**
 * Loads the nearest .env file (walking up from the working directory), if one exists.
 * Variables already set in the real environment win over the file.
 */
export function loadDotEnv(startDir = process.cwd()): string | null {
  let dir = resolve(startDir);
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      const values = parseDotEnv(readFileSync(candidate, 'utf8'));
      for (const [key, value] of Object.entries(values)) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function parseEnvWith<S extends z.ZodTypeAny>(
  schema: S,
  source: NodeJS.ProcessEnv = process.env,
): z.infer<S> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((i: z.ZodIssue) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
