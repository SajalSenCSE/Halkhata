import { z } from 'zod';
import { baseEnvShape, mongoUri, parseEnvWith, port, serviceUrl } from '@halkhata/server-core';

const CustomerEnvSchema = z
  .object({
    ...baseEnvShape,
    CUSTOMER_SERVICE_PORT: port.default(3002),
    CUSTOMER_MONGO_URI: mongoUri,
    SHOP_SERVICE_URL: serviceUrl.default('http://localhost:3001'),
  })
  .transform((e) => ({ ...e, PORT: e.CUSTOMER_SERVICE_PORT, MONGO_URI: e.CUSTOMER_MONGO_URI }));

export type CustomerEnv = z.infer<typeof CustomerEnvSchema>;
export const loadCustomerEnv = (): CustomerEnv => parseEnvWith(CustomerEnvSchema);
