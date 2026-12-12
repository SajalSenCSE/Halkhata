import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { ENV, Env } from '../config/env';

// Drop query filters on fields that aren't in the schema. NoSQL-injection protection comes
// from strict DTO validation (a field typed as string can never arrive as {$gt: ""}).
mongoose.set('strictQuery', true);

@Module({
  imports: [
    MongooseModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        uri: env.MONGO_URI,
        maxPoolSize: 50,
        minPoolSize: 2,
        serverSelectionTimeoutMS: 10_000,
        // Indexes are declared in the schemas. Building them automatically is fine in
        // development; in production they are created by a deploy step instead.
        autoIndex: env.NODE_ENV !== 'production',
      }),
    }),
  ],
})
export class DatabaseModule {}
