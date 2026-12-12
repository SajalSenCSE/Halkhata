import { loadDotEnv } from '../src/config/env';

// Same services as development, but a throw-away database.
loadDotEnv();
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = (process.env.MONGO_URI ?? '').replace(/\/[^/?]+(\?|$)/, '/Halkhata_e2e$1');
