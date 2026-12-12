import { Injectable, PipeTransform } from '@nestjs/common';
import { isValidObjectId, Types } from 'mongoose';
import { NotFoundError } from './errors';

/** Validates a route id. A malformed id is treated as "not found", like a missing record. */
@Injectable()
export class ObjectIdPipe implements PipeTransform<string, Types.ObjectId> {
  transform(value: string): Types.ObjectId {
    if (typeof value !== 'string' || !isValidObjectId(value) || value.length !== 24) {
      throw new NotFoundError('Record');
    }
    return new Types.ObjectId(value);
  }
}
