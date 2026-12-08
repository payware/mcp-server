import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { withEnv } from './helpers/fake-payware.js';
import { startPayware } from './helpers/payware-model.js';
import { pathSegment } from '../src/shared/path-segment.js';

const { getMerchantTools } = await import('../src/merchant/index.js');

/**
 * Caller-supplied ids in URL paths.
 *
 * An id often comes from text an agent read. Interpolated as is, `../../shops/x` sent the signed request to
 * another endpoint on the same host with the same method (a DELETE on a product could become a DELETE
 * elsewhere). Every id is now one encoded path segment, and `.`, `..` and an empty id are refused.
 */
describe('ids in URL paths', () => {
  test('pathSegment encodes separators and refuses dot segments and empty ids', () => {
    assert.equal(pathSegment('pr12345678'), 'pr12345678');
    assert.equal(pathSegment('../../shops/x'), '..%2F..%2Fshops%2Fx');
    assert.equal(pathSegment('a?b#c'), 'a%3Fb%23c');
    assert.equal(pathSegment(42), '42');
    for (const bad of ['', '.', '..', undefined, null]) {
      assert.throws(() => pathSegment(bad, 'productId'), /productId is not a valid id/);
    }
  });

  let payware;
  before(async () => { payware = await startPayware(); });
  after(async () => { await payware.stop(); });

  const call = (name, args) => withEnv(payware.env('merchant'),
    () => getMerchantTools().find(t => t.name === name).handler(args));

  test('a traversal product id stays inside /products/ on the wire', async () => {
    await call('payware_products_delete_product', { productId: '../../shops/SHOP01', useSandbox: true });
    const req = payware.sandbox.lastRequest;
    assert.equal(req.method, 'DELETE');
    assert.ok(req.rawPath === undefined || !req.rawPath.includes('/shops/'), 'the path must not leave /products/');
    assert.match(req.path, /^\/api\/products\/[^/]+$/);
  });

  test('a traversal transaction id stays inside /transactions/ on the wire', async () => {
    await call('payware_operations_get_transaction_status', { transactionId: '../products', useSandbox: true });
    const req = payware.sandbox.lastRequest;
    assert.equal(req.method, 'GET');
    assert.match(req.path, /^\/api\/transactions\/[^/]+$/);
  });

  test('a dot-dot id is refused before any request', async () => {
    const before = payware.sandbox.requests.length;
    const result = await call('payware_products_delete_product', { productId: '..', useSandbox: true }).catch(e => e);
    assert.equal(payware.sandbox.requests.length, before, 'no request may be sent');
    assert.match(JSON.stringify(result?.content ?? result?.message ?? result), /not a valid id/);
  });
});
