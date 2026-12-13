import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';

import { withEnv } from './helpers/fake-payware.js';
import { startPayware, IDS } from './helpers/payware-model.js';

/**
 * Merchant introductions for an institution (server InstitutionIntroductionApiController; kb
 * tech/financial-institution/merchant-introductions-api).
 *
 * The part that is easy to get wrong is the second key. A confirmation and a pre-confirmed introduction
 * are signed with the institution's introductions key, with "scope": "introductions" and the
 * introductions key's own kid; everything else with the main key, without the scope. payware verifies a
 * scope token against the introductions key only and accepts it only on /api/introductions/**. The
 * first block checks that the model enforces exactly that; the second that the tools sign accordingly.
 */

let payware;
const as = (role, fn, extra = {}) => withEnv({ ...payware.env(role), ...extra }, fn);

before(async () => {
  payware = await startPayware();
});
after(async () => {
  await payware.stop();
});
beforeEach(() => payware.reset());

const { getPaymentInstitutionTools } = await import('../src/payment-institution/index.js');
const tool = name => getPaymentInstitutionTools().find(t => t.name === name);
const text = result => result.content.map(c => c.text ?? '').join('\n');
const recentInstruction = () => ({ capturedAt: new Date(Date.now() - 3600000).toISOString().slice(0, 19), channel: 'MOBILE_APP' });
const PRE_CONFIRMED = () => ({
  email: 'owner@shop.example',
  companyName: 'Shop Ltd',
  accounts: [{ iban: 'LT121000011101001000', holderName: 'Shop Ltd', currencyCode: 'EUR' }],
  representative: { firstName: 'Iris', lastName: 'Tester' },
  instruction: recentInstruction()
});

/** A raw request, signed here rather than by the tools. */
async function send(host, { method = 'GET', path, body, iss = 'TESTBANK', key, scope } = {}) {
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const header = { alg: 'RS256', typ: 'JWT', ...(raw !== undefined && { contentSha256: createHash('sha256').update(raw).digest('base64') }) };
  const token = jwt.sign({ iss, aud: 'https://payware.eu', ...(scope && { scope }), iat: Math.floor(Date.now() / 1000) }, key, { algorithm: 'RS256', header });
  const response = await fetch(`${host.url}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Api-Version': '1', ...(raw !== undefined && { 'Content-Type': 'application/json' }) },
    body: raw
  });
  const textBody = await response.text();
  let json = null;
  try { json = JSON.parse(textBody); } catch { /* not JSON */ }
  return { status: response.status, json };
}

describe('the model of the introductions key', () => {
  const main = () => payware.privateKeys.sandbox;
  const second = () => payware.introductionsPrivateKeys.sandbox;

  test('a scope token signed with the introductions key is accepted on /api/introductions', async () => {
    const r = await send(payware.sandbox, { path: '/api/introductions', key: second(), scope: 'introductions' });
    assert.equal(r.status, 200);
  });

  test('a scope token is refused anywhere else, before its signature is looked at', async () => {
    const r = await send(payware.sandbox, { path: `/api/transactions/${IDS.TX}`, key: second(), scope: 'introductions' });
    assert.deepEqual([r.status, r.json.errorCode], [401, 'ERR_INTRODUCTIONS_KEY_REQUIRED']);
  });

  test('the scope with the main key, or the introductions key without the scope, does not verify', async () => {
    const withMain = await send(payware.sandbox, { path: '/api/introductions', key: main(), scope: 'introductions' });
    const withoutScope = await send(payware.sandbox, { path: '/api/introductions', key: second() });
    assert.deepEqual([withMain.status, withMain.json.errorCode], [401, 'ERR_INVALID_SIGNATURE']);
    assert.deepEqual([withoutScope.status, withoutScope.json.errorCode], [401, 'ERR_INVALID_SIGNATURE']);
  });

  test('a confirmation or a pre-confirmed introduction signed with the main key is 403 ERR_INTRODUCTIONS_KEY_REQUIRED', async () => {
    const confirm = await send(payware.sandbox, {
      method: 'POST', path: `/api/introductions/${IDS.INTRODUCTION}/representative-confirmation`, key: main(),
      body: { firstName: 'Iris', lastName: 'Tester', instruction: recentInstruction() }
    });
    const create = await send(payware.sandbox, { method: 'POST', path: '/api/introductions', key: main(), body: PRE_CONFIRMED() });
    const invitation = await send(payware.sandbox, { method: 'POST', path: '/api/introductions', key: main(), body: { email: 'owner@shop.example' } });
    assert.deepEqual([confirm.status, confirm.json.errorCode], [403, 'ERR_INTRODUCTIONS_KEY_REQUIRED']);
    assert.deepEqual([create.status, create.json.errorCode], [403, 'ERR_INTRODUCTIONS_KEY_REQUIRED']);
    assert.equal(invitation.status, 201);
  });

  test('a pre-confirmed introduction needs all three parts, and a recent instruction', async () => {
    const { representative, ...incomplete } = PRE_CONFIRMED();
    const old = { ...PRE_CONFIRMED(), instruction: { capturedAt: '2026-01-01T00:00:00', channel: 'BRANCH' } };
    const r1 = await send(payware.sandbox, { method: 'POST', path: '/api/introductions', key: second(), scope: 'introductions', body: incomplete });
    const r2 = await send(payware.sandbox, { method: 'POST', path: '/api/introductions', key: second(), scope: 'introductions', body: old });
    assert.deepEqual([r1.status, r1.json.errorCode], [400, 'ERR_INTRODUCTION_PRECONFIRMED_INCOMPLETE']);
    assert.deepEqual([r2.status, r2.json.errorCode], [400, 'ERR_CONFIRMATION_INSTRUCTION_INVALID']);
  });

  test('only institutions call it, and the simulator is sandbox only', async () => {
    const merchant = await send(payware.sandbox, { path: '/api/introductions', iss: 'TESTMRCH', key: main() });
    const production = await send(payware.production, {
      method: 'POST', path: `/api/introductions/${IDS.INTRODUCTION}/sandbox-registration`, key: payware.privateKeys.production
    });
    assert.deepEqual([merchant.status, merchant.json.errorCode], [403, 'ERR_UNAUTHORIZED_OPERATION']);
    assert.equal(production.status, 404);
  });
});

describe('the introductions tools sign with the right key', () => {
  test('an invitation is signed with the main key and its kid, without the scope, and shows the link once', async () => {
    const result = await as('payment_institution', () => tool('payware_introductions_create').handler({ email: 'owner@shop.example' }),
      { PAYWARE_SANDBOX_KEY_ID: 'main-kid', PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID: 'intro-kid' });
    assert.notEqual(result.isError, true, text(result));
    const req = payware.sandbox.lastRequest;
    assert.equal(req.jwt.payload.scope, undefined);
    assert.equal(req.jwt.header.kid, 'main-kid');
    assert.deepEqual(req.json, { email: 'owner@shop.example' });
    assert.match(text(result), /Send this link to the customer/);
    assert.match(text(result), /https:\/\/my\.payware\.eu\/introduction\?token=/);
  });

  test('a pre-confirmed introduction is signed with the introductions key, its scope and its own kid, never the main kid', async () => {
    const result = await as('payment_institution', () => tool('payware_introductions_create').handler(PRE_CONFIRMED()),
      { PAYWARE_SANDBOX_KEY_ID: 'main-kid', PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID: 'intro-kid' });
    assert.notEqual(result.isError, true, text(result));
    const req = payware.sandbox.lastRequest;
    assert.equal(req.response.status, 201);
    assert.equal(req.jwt.payload.scope, 'introductions');
    assert.equal(req.jwt.header.kid, 'intro-kid');
    assert.equal(req.jwt.signatureValid, true);
    assert.equal(req.contentHashMatches, true);
    // The values payware's callback check asks the institution about.
    assert.ok(text(result).includes(`requestSha256 ${req.jwt.header.contentSha256}, iat ${req.jwt.payload.iat}`), text(result));
  });

  test('without an introductions kid the scope token carries no kid at all', async () => {
    await as('payment_institution', () => tool('payware_introductions_confirm_representative').handler({
      introductionId: IDS.INTRODUCTION, firstName: 'Iris', lastName: 'Tester', instruction: recentInstruction()
    }), { PAYWARE_SANDBOX_KEY_ID: 'main-kid' });
    const req = payware.sandbox.lastRequest;
    assert.equal(req.jwt.payload.scope, 'introductions');
    assert.equal(req.jwt.header.kid, undefined);
    assert.equal(req.response.status, 200);
  });

  test('a confirmation without a configured introductions key is refused before anything is sent, and says what to set', async () => {
    const result = await as('payment_institution', () => tool('payware_introductions_confirm_account').handler({
      introductionId: IDS.INTRODUCTION, iban: 'LT121000011101001000', holderName: 'Shop Ltd', instruction: recentInstruction()
    }), { PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH: undefined });
    assert.equal(result.isError, true);
    assert.deepEqual(payware.requests(), []);
    assert.match(text(result), /PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH/);
    assert.match(text(result), /Nothing was sent/);
  });

  test('an invitation still works without an introductions key', async () => {
    const result = await as('payment_institution', () => tool('payware_introductions_create').handler({ email: 'owner@shop.example' }),
      { PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH: undefined });
    assert.notEqual(result.isError, true, text(result));
    assert.equal(payware.sandbox.lastRequest.response.status, 201);
  });

  test('production signs with the production introductions key', async () => {
    const result = await as('payment_institution', () => tool('payware_introductions_confirm_account').handler({
      introductionId: IDS.INTRODUCTION, iban: 'LT121000011101001000', holderName: 'Shop Ltd', instruction: recentInstruction(), useSandbox: false
    }));
    assert.notEqual(result.isError, true, text(result));
    assert.deepEqual(payware.requests().map(r => `${r.host} ${r.method} ${r.path} ${r.response.status}`),
      [`production POST /api/introductions/${IDS.INTRODUCTION}/account-confirmations 200`]);
  });

  test('a batch with one pre-confirmed row is signed with the introductions key; a failed row is reported', async () => {
    payware.sandbox.respondWith(200, [
      { position: 0, status: 'CREATED', introduction: { introductionId: 1024, email: 'a@shop.example', link: 'https://my.payware.eu/introduction?token=x' } },
      { position: 1, status: 'FAILED', error: 'ERR_INTRODUCTION_EXISTS' }
    ]);
    const result = await as('payment_institution', () => tool('payware_introductions_create_batch').handler({
      introductions: [{ email: 'a@shop.example' }, PRE_CONFIRMED()]
    }));
    assert.equal(payware.sandbox.lastRequest.jwt.payload.scope, 'introductions');
    assert.match(text(result), /1 created, 1 failed/);
    assert.match(text(result), /#1 FAILED: ERR_INTRODUCTION_EXISTS/);
  });

  test('an invitation-only batch is signed with the main key', async () => {
    await as('payment_institution', () => tool('payware_introductions_create_batch').handler({ introductions: [{ email: 'a@shop.example' }] }));
    assert.equal(payware.sandbox.lastRequest.jwt.payload.scope, undefined);
    assert.equal(payware.sandbox.lastRequest.response.status, 200);
  });
});

describe('the introductions tools send what the server reads', () => {
  test('the Idempotency-Key header is sent, and a replay is reported', async () => {
    payware.sandbox.respondWith(200, { introductionId: 1024, kind: 'INVITATION', status: 'PENDING', email: 'owner@shop.example', link: 'https://my.payware.eu/introduction?token=y' },
      { 'Idempotent-Replayed': 'true' });
    const result = await as('payment_institution', () => tool('payware_introductions_create').handler({ email: 'owner@shop.example', idempotencyKey: 'order-42' }));
    assert.equal(payware.sandbox.lastRequest.headers['idempotency-key'], 'order-42');
    assert.match(text(result), /Replayed: yes/);
  });

  test('status filters repeat as Spring binds a list', async () => {
    await as('payment_institution', () => tool('payware_introductions_list').handler({ status: ['PENDING', 'COMPLETED'], page: 1, size: 20 }));
    await as('payment_institution', () => tool('payware_introductions_list_confirmations').handler({ status: ['REQUESTED', 'DISPUTED'], limit: 500 }));
    const [list, confirmations] = payware.sandbox.requests;
    assert.deepEqual(list.queryAll, [['status', 'PENDING'], ['status', 'COMPLETED'], ['page', '1'], ['size', '20']]);
    assert.deepEqual(confirmations.queryAll, [['status', 'REQUESTED'], ['status', 'DISPUTED'], ['limit', '500']]);
  });

  test('decline and withdraw follow the subject, and withdraw sends a reason only when given', async () => {
    const C = IDS.CONFIRMATION;
    await as('payment_institution', async () => {
      await tool('payware_introductions_decline').handler({ subject: 'REPRESENTATIVE', confirmationId: C });
      await tool('payware_introductions_withdraw').handler({ subject: 'REPRESENTATIVE', confirmationId: C, reason: 'Customer revoked the instruction' });
      await tool('payware_introductions_withdraw').handler({ subject: 'ACCOUNT', confirmationId: C });
    });
    const reqs = payware.sandbox.requests;
    assert.deepEqual(reqs.map(r => `${r.method} ${r.path} ${r.response.status}`), [
      `POST /api/introductions/representative-confirmations/${C}/decline 200`,
      `POST /api/introductions/representative-confirmations/${C}/withdraw 200`,
      `POST /api/introductions/account-confirmations/${C}/withdraw 200`
    ]);
    assert.deepEqual(reqs[1].json, { reason: 'Customer revoked the instruction' });
    assert.equal(reqs[1].contentHashMatches, true);
    assert.equal(reqs[2].rawBody, '');
    assert.ok(reqs.every(r => r.jwt.payload.scope === undefined), 'decline and withdraw take the main key');
  });

  test('the sandbox simulator offers no environment and always calls the sandbox', async () => {
    const t = tool('payware_introductions_sandbox_registration');
    assert.ok(!('useSandbox' in t.inputSchema.properties));
    const result = await as('payment_institution', () => t.handler({ introductionId: IDS.INTRODUCTION, useSandbox: false }));
    assert.notEqual(result.isError, true, text(result));
    assert.deepEqual(payware.requests().map(r => `${r.host} ${r.method} ${r.path}`), [`sandbox POST /api/introductions/${IDS.INTRODUCTION}/sandbox-registration`]);
  });

  test('a payware refusal comes back as an error with its code', async () => {
    payware.sandbox.respondWith(503, { errorCode: 'ERR_INTRODUCTIONS_CALLBACK_CHECK_FAILED', message: 'Not confirmed.', correlationId: 'c-1' });
    const result = await as('payment_institution', () => tool('payware_introductions_confirm_representative').handler({
      introductionId: IDS.INTRODUCTION, firstName: 'Iris', lastName: 'Tester', instruction: recentInstruction()
    }));
    assert.equal(result.isError, true);
    assert.match(text(result), /ERR_INTRODUCTIONS_CALLBACK_CHECK_FAILED/);
    assert.match(text(result), /Signed with: the introductions key/);
  });
});
