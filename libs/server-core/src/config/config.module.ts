import { DynamicModule, Global, Module } from '@nestjs/common';
import { ENV } from './env';

/** Makes the service's validated environment injectable everywhere as @Inject(ENV). */
@Global()
@Module({})
export class CoreConfigModule {
  static forRoot<T>(load: () => T): DynamicModule {
    return {
      module: CoreConfigModule,
      providers: [{ provide: ENV, useFactory: load }],
      exports: [ENV],
    };
  }
}
