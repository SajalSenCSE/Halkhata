import { Provider } from '@nestjs/common';
import { ENV } from './config/env';
import { FieldCipher } from './crypto';

/** Provides FieldCipher using the service's FIELD_ENCRYPTION_KEY. */
export const FieldCipherProvider: Provider = {
  provide: FieldCipher,
  inject: [ENV],
  useFactory: (env: { FIELD_ENCRYPTION_KEY: string }) => new FieldCipher(env.FIELD_ENCRYPTION_KEY),
};
