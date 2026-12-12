import { Provider } from '@nestjs/common';
import { ENV, Env } from '../config/env';
import { FieldCipher } from './crypto';

export const FieldCipherProvider: Provider = {
  provide: FieldCipher,
  inject: [ENV],
  useFactory: (env: Env) => new FieldCipher(env.FIELD_ENCRYPTION_KEY),
};
