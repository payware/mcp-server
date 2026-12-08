import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jwt from 'jsonwebtoken';

import { withEnv } from './helpers/fake-payware.js';
import { generateTestKeyPair } from './helpers/keys.js';
import { keyIdForPrivateKey } from '../src/config/env.js';
import { createJWTToken } from '../src/core/auth/jwt-token.js';

/**
 * The key ID (kid) in the JWT header.
 *
 * payware refuses a token without kid once the partner holds more than one active key, and refuses
 * a kid that names none of its keys. So the kid must be the one configured for the key that signs:
 * the sandbox key's kid on a sandbox call, the production key's on a production call, and none when
 * nothing is configured (a partner with one key needs none).
 */
describe('kid in the JWT header', () => {
  let dir;
  let sandbox;
  let production;
  let env;

  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'payware-kid-'));
    sandbox = generateTestKeyPair();
    production = generateTestKeyPair();
    writeFileSync(join(dir, 'sandbox.pem'), sandbox.privateKey);
    writeFileSync(join(dir, 'production.pem'), production.privateKey);
    env = {
      PAYWARE_SANDBOX_PRIVATE_KEY_PATH: join(dir, 'sandbox.pem'),
      PAYWARE_PRODUCTION_PRIVATE_KEY_PATH: join(dir, 'production.pem'),
      PAYWARE_SANDBOX_KEY_ID: 'sb-key-2',
      PAYWARE_PRODUCTION_KEY_ID: 'prod-key-2'
    };
  });

  after(() => rmSync(dir, { recursive: true, force: true }));

  test('each key carries its own environment kid', () => withEnv(env, () => {
    assert.equal(keyIdForPrivateKey(sandbox.privateKey), 'sb-key-2');
    assert.equal(keyIdForPrivateKey(production.privateKey), 'prod-key-2');
    // Line endings and wrapping do not change which key it is.
    assert.equal(keyIdForPrivateKey(sandbox.privateKey.replace(/\n/g, '\r\n')), 'sb-key-2');
  }));

  test('a key that is neither configured file gets no kid', () => withEnv(env, () => {
    assert.equal(keyIdForPrivateKey(generateTestKeyPair().privateKey), undefined);
  }));

  test('no kid configured, no kid sent', () => withEnv({ ...env, PAYWARE_SANDBOX_KEY_ID: undefined }, () => {
    const { token } = createJWTToken('PARTNER1', sandbox.privateKey);
    assert.equal(jwt.decode(token, { complete: true }).header.kid, undefined);
  }));

  test('the signed header names the key that signed, and verifies with it', () => withEnv(env, () => {
    const { token } = createJWTToken('PARTNER1', production.privateKey, '{"a":1}');
    const decoded = jwt.verify(token, production.publicKey, { algorithms: ['RS256'], complete: true });
    assert.equal(decoded.header.kid, 'prod-key-2');
    assert.equal(decoded.header.alg, 'RS256');
    assert.ok(decoded.header.contentSha256);
  }));
});
