import { z } from 'zod';
import { baseEnvShape, fieldEncryptionKey, mongoUri, parseEnvWith, port, serviceUrl } from '@halkhata/server-core';

const ShopEnvSchema = z
  .object({
    ...baseEnvShape,
    SHOP_SERVICE_PORT: port.default(3001),
    SHOP_MONGO_URI: mongoUri,
    FIELD_ENCRYPTION_KEY: fieldEncryptionKey,
    GATEWAY_URL: serviceUrl.default('http://localhost:3000'),
  })
  .transform((e) => ({ ...e, PORT: e.SHOP_SERVICE_PORT, MONGO_URI: e.SHOP_MONGO_URI }));

export type ShopEnv = z.infer<typeof ShopEnvSchema>;
export const loadShopEnv = (): ShopEnv => parseEnvWith(ShopEnvSchema);
