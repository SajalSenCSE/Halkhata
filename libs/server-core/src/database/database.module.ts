import { DynamicModule } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { ENV } from '../config/env';

// Drop query filters on fields that aren't in the schema. NoSQL-injection protection comes
// from strict DTO validation (a field typed as string can never arrive as {$gt: ""}).
mongoose.set('strictQuery', true);

/**
 * Connects the service to ITS OWN database. Services never share a database:
 * data owned by another service is fetched through its API or received as events.
 */
export function createDatabaseModule(pickUri: (env: Record<string, unknown>) => string): DynamicModule {
  return MongooseModule.forRootAsync({
    inject: [ENV],
    useFactory: (env: Record<string, unknown>) => ({
      uri: pickUri(env),
      maxPoolSize: 50,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 10_000,
      autoIndex: env.NODE_ENV !== 'production',
    }),
  });
}
