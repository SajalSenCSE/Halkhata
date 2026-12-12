import { loadDotEnv } from '@halkhata/server-core';

// Same local services as development, but a throw-away database.
loadDotEnv();
process.env.NODE_ENV = 'test';
process.env.SHOP_MONGO_URI = (process.env.SHOP_MONGO_URI ?? '').replace(/\/[^/?]+(\?|$)/, '/Halkhata_shop_e2e$1');
