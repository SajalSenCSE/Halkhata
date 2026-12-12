/**
 * Money and quantity helpers.
 *
 * Rules (see docs/ARCHITECTURE.md §6):
 * - Money is an integer number of poisha (1 BDT = 100 poisha). Never a float.
 * - Quantity is an integer number of milli-units (1 kg = 1000, 0.25 kg = 250),
 *   so fractional quantities stay exact without Decimal types.
 * - A line total is rounded half-up to the nearest whole poisha.
 */

/** Integer amount in poisha. */
export type Poisha = number;
/** Integer quantity in thousandths of a unit. */
export type QtyMilli = number;

export const POISHA_PER_TAKA = 100;
export const MILLI_PER_UNIT = 1000;

/** Upper bound for a single amount: 1 billion BDT. Guards against typos and overflow. */
export const MAX_AMOUNT_POISHA: Poisha = 1_000_000_000 * POISHA_PER_TAKA;
/** Upper bound for a single line quantity: 1 million units. */
export const MAX_QTY_MILLI: QtyMilli = 1_000_000 * MILLI_PER_UNIT;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function isPoisha(value: unknown): value is Poisha {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= MAX_AMOUNT_POISHA
  );
}

export function assertPoisha(value: unknown, field = 'amount'): asserts value is Poisha {
  if (!isPoisha(value)) {
    throw new MoneyError(`${field} must be an integer number of poisha within limits`);
  }
}

/** Parses a fixed-point decimal string with at most `scale` fraction digits into an integer. */
function parseFixed(input: string, scale: number, field: string): number {
  const text = input.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new MoneyError(`${field} "${input}" is not a valid number`);
  }
  const [, sign, whole, fraction = ''] = match;
  if (fraction.length > scale) {
    throw new MoneyError(`${field} "${input}" has more than ${scale} decimal places`);
  }
  const digits = whole + fraction.padEnd(scale, '0');
  const value = Number(digits);
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${field} "${input}" is too large`);
  }
  return sign ? -value : value;
}

/** "760" → 76000, "12.5" → 1250. Rejects more than 2 decimal places. */
export function takaToPoisha(taka: string | number): Poisha {
  const value = parseFixed(String(taka), 2, 'amount');
  assertPoisha(value);
  return value;
}

/** 1250 → "12.50", -76000 → "-760.00". */
export function poishaToTakaString(poisha: Poisha): string {
  assertPoisha(poisha);
  const sign = poisha < 0 ? '-' : '';
  const abs = Math.abs(poisha);
  const whole = Math.floor(abs / POISHA_PER_TAKA);
  const fraction = String(abs % POISHA_PER_TAKA).padStart(2, '0');
  return `${sign}${whole}.${fraction}`;
}

/** "5" → 5000, "0.25" → 250. Quantity must be positive, at most 3 decimal places. */
export function parseQty(qty: string | number): QtyMilli {
  const value = parseFixed(String(qty), 3, 'quantity');
  if (value <= 0 || value > MAX_QTY_MILLI) {
    throw new MoneyError(`quantity "${qty}" must be greater than 0 and within limits`);
  }
  return value;
}

/** 250 → "0.25", 5000 → "5". Trailing zeros are dropped. */
export function formatQty(qtyMilli: QtyMilli): string {
  const whole = Math.floor(qtyMilli / MILLI_PER_UNIT);
  const fraction = String(qtyMilli % MILLI_PER_UNIT)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/**
 * unitPrice × qty, rounded half-up to whole poisha.
 * Uses BigInt for the intermediate product so large values stay exact.
 * Example: 110.00 BDT/kg × 0.255 kg = 28.05 BDT → lineTotal(11000, 255) = 2805.
 */
export function lineTotal(unitPrice: Poisha, qtyMilli: QtyMilli): Poisha {
  assertPoisha(unitPrice, 'unitPrice');
  if (unitPrice < 0) throw new MoneyError('unitPrice must not be negative');
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) {
    throw new MoneyError('quantity must be a positive integer number of milli-units');
  }
  const product = BigInt(unitPrice) * BigInt(qtyMilli);
  const divisor = BigInt(MILLI_PER_UNIT);
  const rounded = (product * 2n + divisor) / (divisor * 2n); // half-up for non-negative values
  const result = Number(rounded);
  assertPoisha(result, 'lineTotal');
  return result;
}

/** Sums poisha amounts, failing loudly instead of silently losing precision. */
export function sumPoisha(amounts: readonly Poisha[]): Poisha {
  let total = 0;
  for (const amount of amounts) {
    assertPoisha(amount);
    total += amount;
  }
  assertPoisha(total, 'total');
  return total;
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

/**
 * Display format with thousands separators in the South Asian style (1,23,456.00).
 * Pass locale 'bn' for Bangla digits. Example: formatBdt(176000) → "৳1,760.00".
 */
export function formatBdt(poisha: Poisha, locale: 'en' | 'bn' = 'en'): string {
  const [whole, fraction] = poishaToTakaString(Math.abs(poisha)).split('.');
  const lastThree = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  let text = `${poisha < 0 ? '-' : ''}৳${grouped}.${fraction}`;
  if (locale === 'bn') {
    text = text.replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)]);
  }
  return text;
}
