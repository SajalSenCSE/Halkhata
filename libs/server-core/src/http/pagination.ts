import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Types } from 'mongoose';
import { DomainError } from './errors';

/**
 * Keyset ("cursor") pagination. Never `skip`: skipping N documents costs O(N) on
 * large collections. The cursor is an opaque base64 of the last item's sort value + _id.
 */
export class PageQueryDto {
  @ApiPropertyOptional({ description: 'page.nextCursor from the previous page' })
  @IsOptional() @IsString() @MaxLength(500) cursor?: string;
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export interface Page<T> {
  data: T[];
  page: { nextCursor: string | null; limit: number };
}

type SortValue = Date | number | string;
interface CursorPayload {
  v: string | number;
  t: 'd' | 'n' | 's';
  id: string;
}

export const DEFAULT_LIMIT = 20;

export function encodeCursor(value: SortValue, id: Types.ObjectId | string): string {
  const payload: CursorPayload =
    value instanceof Date
      ? { v: value.getTime(), t: 'd', id: String(id) }
      : { v: value, t: typeof value === 'number' ? 'n' : 's', id: String(id) };
  return Buffer.from(JSON.stringify(payload)).toString('base64url');
}

function decodeCursor(cursor: string): { value: SortValue; id: Types.ObjectId } {
  try {
    const p = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as CursorPayload;
    const value = p.t === 'd' ? new Date(Number(p.v)) : p.t === 'n' ? Number(p.v) : String(p.v);
    return { value, id: new Types.ObjectId(p.id) };
  } catch {
    throw new DomainError('INVALID_CURSOR', 'The page cursor is invalid', 400);
  }
}

/**
 * Builds the filter + sort for "sorted by `field` then _id". Pass `field: '_id'` for
 * newest/oldest-first lists. Requires an index on { shopId, field, _id }.
 */
export function keyset(field: string, direction: 1 | -1, cursor?: string) {
  const sort: Record<string, 1 | -1> =
    field === '_id' ? { _id: direction } : { [field]: direction, _id: direction };
  if (!cursor) return { filter: {}, sort };
  const { value, id } = decodeCursor(cursor);
  const op = direction === 1 ? '$gt' : '$lt';
  const filter =
    field === '_id'
      ? { _id: { [op]: id } }
      : { $or: [{ [field]: { [op]: value } }, { [field]: value, _id: { [op]: id } }] };
  return { filter, sort };
}

/** Turns limit+1 fetched rows into a page (the extra row only tells us a next page exists). */
export function toPage<D extends { _id: Types.ObjectId }, V>(
  rows: D[],
  limit: number,
  field: string,
  view: (row: D) => V,
): Page<V> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          field === '_id' ? last._id.toString() : ((last as Record<string, unknown>)[field] as SortValue),
          last._id,
        )
      : null;
  return { data: items.map(view), page: { nextCursor, limit } };
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
