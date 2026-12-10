import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decimalDifference, feeLines } from '../src/shared/confirmed-amounts.js';

test('the fee is the payer amount minus the net amount, exactly', () => {
  assert.equal(decimalDifference('25.00', '24.70'), '0.30');
  assert.equal(decimalDifference('1000', '997'), '3');
  assert.equal(decimalDifference('10.000', '9.5'), '0.500');
  assert.equal(decimalDifference('0.1', '0.3'), '-0.2');
  assert.equal(decimalDifference('abc', '1'), null);
});

test('a CONFIRMED payment shows what the payer paid and the fee', () => {
  const text = feeLines({ status: 'CONFIRMED', amount: '24.70', currency: 'EUR', payerAmount: '25.00', payerCurrencyCode: 'EUR' });
  assert.match(text, /Payer paid: 25\.00 EUR/);
  assert.match(text, /payware fee \(Fee Leg, VAT included\): 0\.30 EUR/);
});

test('no fee is derived across currencies or for another status', () => {
  const cross = feeLines({ status: 'CONFIRMED', amount: '24.70', currency: 'EUR', payerAmount: '49.00', payerCurrencyCode: 'BGN' });
  assert.match(cross, /Payer paid: 49\.00 BGN/);
  assert.doesNotMatch(cross, /payware fee/);
  assert.equal(feeLines({ status: 'EXPIRED', amount: '25.00', currency: 'EUR', payerAmount: '25.00' }), '');
});
