// Short labels that sum up a tournament's divisions on cards and headers.

/** 10000 → "$100"; cents show only when there are some. */
export const formatFee = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** "$100-$400", or one amount when every fee is the same. Null when no division has a fee yet. */
export function feeRangeLabel(fees: (number | null)[]): string | null {
  const known = fees.filter((f) => f !== null);
  if (!known.length) return null;
  const [min, max] = [Math.min(...known), Math.max(...known)];
  return min === max ? formatFee(min) : `${formatFee(min)}-${formatFee(max)}`;
}

/** "7U-15U" for three or more ages in a row; anything with a gap is listed so no missing age is implied. */
export function ageRangeLabel(labels: string[]): string {
  const ages = labels.map((l) => Number(/^(\d+)U$/i.exec(l)?.[1] ?? NaN)).sort((a, b) => a - b);
  const consecutive = ages.length > 2 && ages.every((a, i) => i === 0 || a === ages[i - 1]! + 1);
  return consecutive ? `${ages[0]}U-${ages.at(-1)}U` : labels.join(' · ');
}
