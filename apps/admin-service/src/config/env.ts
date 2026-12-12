import { z } from 'zod';
import { baseEnvShape, mongoUri, parseEnvWith, port, serviceUrl } from '@halkhata/server-core';

const AdminEnvSchema = z
  .object({
    ...baseEnvShape,
    ADMIN_SERVICE_PORT: port.default(3003),
    ADMIN_MONGO_URI: mongoUri,
    GATEWAY_URL: serviceUrl.default('http://localhost:3000'),
    SHOP_SERVICE_URL: serviceUrl.default('http://localhost:3001'),
  })
  .transform((e) => ({ ...e, PORT: e.ADMIN_SERVICE_PORT, MONGO_URI: e.ADMIN_MONGO_URI }));

export type AdminEnv = z.infer<typeof AdminEnvSchema>;
export const loadAdminEnv = (): AdminEnv => parseEnvWith(AdminEnvSchema);
