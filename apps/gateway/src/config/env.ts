import { z } from 'zod';
import { baseEnvShape, fieldEncryptionKey, mongoUri, parseEnvWith, port, serviceUrl } from '@halkhata/server-core';

const GatewayEnvSchema = z
  .object({
    ...baseEnvShape,
    GATEWAY_PORT: port.default(3000),
    GATEWAY_MONGO_URI: mongoUri,
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
    FIELD_ENCRYPTION_KEY: fieldEncryptionKey,
    OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    // Where the gateway forwards requests.
    SHOP_SERVICE_URL: serviceUrl.default('http://localhost:3001'),
    CUSTOMER_SERVICE_URL: serviceUrl.default('http://localhost:3002'),
    ADMIN_SERVICE_URL: serviceUrl.default('http://localhost:3003'),
  })
  .transform((e) => ({ ...e, PORT: e.GATEWAY_PORT, MONGO_URI: e.GATEWAY_MONGO_URI }));

export type GatewayEnv = z.infer<typeof GatewayEnvSchema>;
export const loadGatewayEnv = (): GatewayEnv => parseEnvWith(GatewayEnvSchema);
