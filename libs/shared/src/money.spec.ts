import {
  formatBdt,
  formatQty,
  lineTotal,
  MoneyError,
  parseQty,
  poishaToTakaString,
  sumPoisha,
  takaToPoisha,
} from './money';

describe('money', () => {
  it('converts taka strings to integer poisha', () => {
    expect(takaToPoisha('760')).toBe(76000);
    expect(takaToPoisha('12.5')).toBe(1250);
    expect(takaToPoisha('0.05')).toBe(5);
    expect(takaToPoisha(210)).toBe(21000);
  });

  it('rejects invalid or over-precise amounts', () => {
    expect(() => takaToPoisha('1.234')).toThrow(MoneyError);
    expect(() => takaToPoisha('abc')).toThrow(MoneyError);
    expect(() => takaToPoisha('1e5')).toThrow(MoneyError);
  });

  it('formats poisha back to taka', () => {
    expect(poishaToTakaString(1250)).toBe('12.50');
    expect(poishaToTakaString(-76000)).toBe('-760.00');
    expect(poishaToTakaString(5)).toBe('0.05');
  });

  it('parses and formats quantities in milli-units', () => {
    expect(parseQty('5')).toBe(5000);
    expect(parseQty('0.25')).toBe(250);
    expect(formatQty(250)).toBe('0.25');
    expect(formatQty(5000)).toBe('5');
    expect(() => parseQty('0')).toThrow(MoneyError);
    expect(() => parseQty('1.2345')).toThrow(MoneyError);
  });

  it('computes line totals exactly with half-up rounding', () => {
    // The example invoice from the requirements.
    expect(lineTotal(takaToPoisha('100'), parseQty('5'))).toBe(50000); // Rice 5 kg
    expect(lineTotal(takaToPoisha('210'), parseQty('1'))).toBe(21000); // Master oil 1 L
    expect(lineTotal(takaToPoisha('50'), parseQty('1'))).toBe(5000); // Soap 1 piece
    // 110 BDT/kg × 0.255 kg = 28.05 BDT
    expect(lineTotal(11000, 255)).toBe(2805);
    // 33.33 × 0.5 = 16.665 → 16.67 (half-up)
    expect(lineTotal(3333, 500)).toBe(1667);
  });

  it('sums the example invoice to 760 BDT', () => {
    expect(sumPoisha([50000, 21000, 5000])).toBe(76000);
  });

  it('formats BDT with South Asian grouping and optional Bangla digits', () => {
    expect(formatBdt(176000)).toBe('৳1,760.00');
    expect(formatBdt(12345678900)).toBe('৳12,34,56,789.00');
    expect(formatBdt(176000, 'bn')).toBe('৳১,৭৬০.০০');
  });
});
