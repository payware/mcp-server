/**
 * An amount as payware reads it: a plain decimal string. The transaction tools take a string, which goes as it was
 * given, or a JSON number for callers that already send one. JavaScript writes a small number with an exponent
 * (0.0000001 becomes "1e-7"), which payware refuses, so such a number is written out.
 */

/** The type of an amount in a tool's input. No maximum: payware's limit is 15 digits, not a value. */
export const AMOUNT_TYPE = ['string', 'number'];

/**
 * @param {string|number} value
 * @returns {string}
 */
export function decimalString(value) {
  const text = String(value).trim();
  const parts = typeof value === 'number' ? /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(text) : null;
  if (!parts) return text;
  const [, sign, whole, fraction = '', exponent] = parts;
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits.padEnd(point, '0');
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}
