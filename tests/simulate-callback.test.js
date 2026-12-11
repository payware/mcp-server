import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { withEnv } from './helpers/fake-payware.js';
import { startPayware, IDS } from './helpers/payware-model.js';

/**
 * The callback simulator builds a real payment's callback when it can read the payment, and an example,
 * labelled as one, when it cannot (2.8.2). Found 2026-12-11: a real sandbox payment of 42.90 with a fee of
 * 0.52 came back as 57.60 with a fee of 0.00, beside a fee configuration of 0.10 + 1.5% that would have
 * charged 0.96.
 */

let payware;
const as = (role, fn) => withEnv(payware.env(role), fn);

before(async () => {
  payware = await startPayware();
});
after(async () => {
  await payware.stop();
});

const { getMerchantTools } = await import('../src/merchant/index.js');
const { getISVTools } = await import('../src/isv/index.js');
const { generateMockCallback, readPaymentForCallback, callbackOptionsFromPayment } = await import('../src/merchant/transactions/simulate-callback.js');

const simulator = tools => tools.find(t => t.name === 'payware_operations_simulate_callback');
const text = result => result.content.map(c => c.text ?? '').join('\n');
const payloadOf = result => JSON.parse(text(result).match(/```json\n([\s\S]*?)\n```/)[1]);

describe('the merchant simulator reads the payment it is given', () => {
  test('only an id, with keys: one GET of the payment, and the output says it is the payment', async () => {
    payware.reset();
    const result = await as('merchant', () => simulator(getMerchantTools()).handler({ transactionId: IDS.TX }));
    assert.notEqual(result.isError, true, text(result));
    assert.deepEqual(payware.requests().map(r => `${r.method} ${r.path}`), [`GET /api/transactions/${IDS.TX}`]);
    assert.match(text(result), /Built from payment pw12345678 as payware holds it/);
    assert.doesNotMatch(text(result), /57\.60/);
    const payload = payloadOf(result);
    assert.equal(payload.amount, '10.00');
    // The model's payment is not processed yet: no fee is known, so none is shown.
    assert.ok(!('fee' in payload), 'an unprocessed payment has no fee yet');
    assert.match(text(result), /has not processed this payment yet/);
  });

  test('figures given: an example, labelled, and nothing is read', async () => {
    payware.reset();
    const result = await as('merchant', () => simulator(getMerchantTools()).handler({ transactionId: IDS.TX, amount: '20.00', fee: '0.40' }));
    assert.deepEqual(payware.requests(), []);
    assert.match(text(result), /Example figures, not read from payware/);
    assert.deepEqual([payloadOf(result).amount, payloadOf(result).fee], ['20.00', '0.40']);
  });

  test('no keys: an example, labelled, saying why', async () => {
    const result = await withEnv({ PAYWARE_PARTNER_ID: '', PAYWARE_SANDBOX_PRIVATE_KEY_PATH: '', PAYWARE_PRODUCTION_PRIVATE_KEY_PATH: '' },
      () => simulator(getMerchantTools()).handler({ transactionId: IDS.TX }));
    assert.match(text(result), /No keys are configured to read the payment/);
  });

  test('a refusal reads as an error, not as an example', async () => {
    payware.reset();
    for (const host of payware.all()) {
      host.respondWith(400, { errorCode: 'ERR_TEST_REFUSAL', message: 'Refused by the test.', correlationId: 'c' });
    }
    const result = await as('merchant', () => simulator(getMerchantTools()).handler({ transactionId: IDS.TX }));
    assert.equal(result.isError, true);
    assert.match(text(result), /Could not read payment[\s\S]*ERR_TEST_REFUSAL/);
  });
});

describe('reading: pending first, history once the payment is final', () => {
  const ok = transaction => async () => ({ success: true, transaction });
  const missing = async () => ({ success: false, error: { status: 404, errorCode: 'ERR_TRANSACTION_NOT_FOUND' } });

  test('a final payment is read from the history after the pending read answers 404', async () => {
    const read = await readPaymentForCallback({ transactionId: 'pwX', status: missing, history: ok({ status: 'CONFIRMED' }) });
    assert.equal(read.source, 'history');
  });

  test('unknown in both: not found', async () => {
    const read = await readPaymentForCallback({ transactionId: 'pwX', status: missing, history: missing });
    assert.equal(read.notFound, true);
  });

  test('another refusal of the pending read stops there', async () => {
    let historyRead = false;
    const read = await readPaymentForCallback({
      transactionId: 'pwX',
      status: async () => ({ success: false, error: { status: 401 } }),
      history: async () => { historyRead = true; return { success: true, transaction: {} }; }
    });
    assert.equal(read.error.error.status, 401);
    assert.equal(historyRead, false);
  });
});

describe('the callback of a real payment', () => {
  test('a confirmed payment: its own status, its net amount, and the fee the payer paid on top', () => {
    const history = { status: 'CONFIRMED', currency: 'EUR', amount: '42.38', payerAmount: '42.90', payerCurrencyCode: 'EUR', created: 1, finalized: 2 };
    const built = callbackOptionsFromPayment('history', history, undefined);
    const payload = generateMockCallback('pwX', built.status, built.options);
    assert.deepEqual([payload.status, payload.amount, payload.fee, payload.created, payload.finalized], ['CONFIRMED', '42.38', '0.52', 1, 2]);
    assert.ok(!('feeFixed' in payload) && !('feeRate' in payload), 'the history does not report them, so they are not invented');
    assert.equal(built.dropFeeVat, true);
    assert.equal(built.statusMessage, null, 'a payment without a status message sends none; the handler drops the example\'s');
  });

  test('a final payment keeps its own status even when another is asked for', () => {
    const built = callbackOptionsFromPayment('history', { status: 'FAILED', currency: 'EUR', amount: '15.00' }, 'CONFIRMED');
    assert.equal(built.status, 'FAILED');
    assert.match(built.notes.join(' '), /already FAILED/);
    assert.ok(!('fee' in generateMockCallback('pwX', built.status, built.options)), 'nothing was paid, no fee');
  });

  test('a processed pending payment, as it would confirm: amount net of its fee, its fee configuration', () => {
    const pending = { status: 'ACTIVE', currency: 'EUR', amount: '42.90', fee: '0.52', feeVat: '0.09', feeFixed: '0.10000000', feeRate: '0.010000' };
    const built = callbackOptionsFromPayment('pending', pending, undefined);
    const payload = generateMockCallback('pwX', built.status, built.options);
    assert.deepEqual([payload.status, payload.amount, payload.fee, payload.feeVat, payload.feeFixed, payload.feeRate],
      ['CONFIRMED', '42.38', '0.52', '0.09', '0.10000000', '0.010000']);
  });
});

describe('examples agree with themselves', () => {
  test('with no fee given, the example charges what its own fixed fee and rate come to', () => {
    const payload = generateMockCallback('pwX', 'CONFIRMED', {});
    assert.deepEqual([payload.amount, payload.fee, payload.feeFixed, payload.feeRate], ['57.60', '0.96', '0.1000', '0.0150']);
  });

  test('the ISV simulator says its figures are an example', async () => {
    const result = await as('isv', () => simulator(getISVTools()).handler({ transactionId: IDS.TX }));
    assert.match(text(result), /Example figures, not read from payware/);
  });
});

describe('the report tools explain that reports run in production only', () => {
  test('with only a sandbox key, the refusal says why and names the plugin setting', async () => {
    const tool = getMerchantTools().find(t => t.name === 'payware_data_list_reports');
    const env = { ...payware.env('merchant'), PAYWARE_PRODUCTION_PRIVATE_KEY_PATH: '' };
    let message;
    try {
      const result = await withEnv(env, () => tool.handler({}));
      message = text(result);
    } catch (error) {
      message = error.message;
    }
    assert.match(message, /Reports run in production only; payware's sandbox has none/);
    assert.match(message, /Production private key file/);
  });
});
