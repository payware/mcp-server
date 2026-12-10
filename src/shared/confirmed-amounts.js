/**
 * The payer's amount and payware's fee on a CONFIRMED payment, whose amount is net of the fee
 * (server TransactionService.completeExecution: amount = payerAmount - fee, fee with VAT). History
 * returns no fee field, so it is derived when both amounts are in the same currency. Exact decimal
 * arithmetic on the strings, at the larger of the two scales.
 */
export function feeLines(t) {
  if (t.status !== 'CONFIRMED' || !t.payerAmount) {
    return '';
  }
  let lines = `- Payer paid: ${t.payerAmount} ${t.payerCurrencyCode || t.currency || ''}\n`;
  if (t.amount && (!t.payerCurrencyCode || t.payerCurrencyCode === t.currency)) {
    const fee = decimalDifference(t.payerAmount, t.amount);
    if (fee !== null) {
      lines += `- payware fee (Fee Leg, VAT included): ${fee} ${t.currency}\n`;
    }
  }
  return lines;
}

export function decimalDifference(a, b) {
  const re = /^-?\d+(\.\d+)?$/;
  if (typeof a !== 'string' || typeof b !== 'string' || !re.test(a) || !re.test(b)) {
    return null;
  }
  const scale = Math.max((a.split('.')[1] || '').length, (b.split('.')[1] || '').length);
  const toUnits = (v) => {
    const [i, f = ''] = v.split('.');
    return BigInt(i + f.padEnd(scale, '0'));
  };
  let d = toUnits(a) - toUnits(b);
  const neg = d < 0n;
  if (neg) d = -d;
  const digits = d.toString().padStart(scale + 1, '0');
  const out = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  return (neg ? '-' : '') + out;
}
