import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import {
  getApiUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable,
  getIntroductionsPrivateKey, introductionsKeyId, introductionsKeyVariable
} from '../../config/env.js';
import { apiErrorResult } from '../../shared/api-errors.js';

/**
 * One call to the institution introductions API (/api/introductions/**, server
 * InstitutionIntroductionApiController; kb tech/financial-institution/merchant-introductions-api).
 *
 * Two keys. Most calls are signed with the institution's main key, as every other institution call is.
 * A confirmation, and an introduction that carries accounts, a representative or an instruction
 * (pre-confirmed), must be signed with the separate introductions key: the token then carries
 * "scope": "introductions" and the introductions key's own kid, never the main key's. payware refuses
 * such a call signed with the main key (403 ERR_INTRODUCTIONS_KEY_REQUIRED) and accepts a scope token
 * nowhere but /api/introductions/**. The introductions key is optional configuration
 * (PAYWARE_{SANDBOX,PRODUCTION}_INTRODUCTIONS_PRIVATE_KEY_PATH, and _KEY_ID for its kid), so an
 * installation that never confirms runs as before; a call that needs it and does not have it is refused
 * here, before anything is sent.
 *
 * The body is serialized once and that exact string is hashed and sent. The result carries the
 * token's contentSha256 and iat, because payware's callback check asks the institution's own endpoint
 * about exactly those two values before a key-signed call takes effect.
 *
 * Never throws for an HTTP error: it returns apiErrorResult.
 *
 * @param {Object} params
 * @param {string} params.method            HTTP verb
 * @param {string} params.path              path under /api, ids already encoded
 * @param {Array<[string, *]>} [params.query] query pairs; a repeated name is sent repeated (status=A&status=B)
 * @param {*} [params.body]                 request body, serialized deterministically
 * @param {boolean} [params.introductionsKey] sign with the introductions key and scope
 * @param {string} [params.idempotencyKey]  sent as the Idempotency-Key header
 * @param {boolean} [params.useSandbox]
 */
export async function introductionsRequest({ method, path, query, body, introductionsKey = false, idempotencyKey, useSandbox = true }) {
  const partnerId = getPartnerIdSafe();
  if (!partnerId) {
    throw new Error('Partner ID is not configured: set PAYWARE_PARTNER_ID.');
  }
  const minimizedBody = body === undefined ? undefined : createMinimizedJSON(body);

  let tokenData;
  if (introductionsKey) {
    const key = getIntroductionsPrivateKey(useSandbox);
    if (!key) {
      throw new Error(`This call must be signed with the institution's introductions key, which is not configured: set ${introductionsKeyVariable(useSandbox)} to the introductions private key registered in the payware portal under Business Settings > Merchant invitations (and ${useSandbox ? 'PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID' : 'PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID'} to its kid). Nothing was sent.`);
    }
    tokenData = createJWTToken(partnerId, key, minimizedBody ?? null, introductionsKeyId(useSandbox) ?? null, { scope: 'introductions' });
  } else {
    const key = getPrivateKeySafe(useSandbox);
    if (!key) {
      throw new Error(`Private key is not configured: set ${privateKeyVariable(useSandbox)}.`);
    }
    tokenData = createJWTToken(partnerId, key, minimizedBody ?? null);
  }

  const search = new URLSearchParams();
  for (const [name, value] of query ?? []) {
    if (value !== undefined && value !== null && value !== '') search.append(name, String(value));
  }
  const queryString = search.toString();

  try {
    const response = await axios({
      method,
      url: `${getApiUrl(useSandbox)}${path}${queryString ? `?${queryString}` : ''}`,
      headers: {
        'Authorization': `Bearer ${tokenData.token}`,
        'Content-Type': 'application/json',
        'Api-Version': '1',
        ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey })
      },
      ...(minimizedBody !== undefined && { data: minimizedBody, transformRequest: [(data) => data] })
    });
    return {
      success: true,
      status: response.status,
      data: response.data,
      replayed: response.headers['idempotent-replayed'] === 'true',
      requestId: response.headers['x-correlation-id'],
      signedWith: introductionsKey ? 'introductions' : 'main',
      contentSha256: tokenData.contentSha256,
      iat: tokenData.iat
    };
  } catch (error) {
    return { ...apiErrorResult(error), signedWith: introductionsKey ? 'introductions' : 'main' };
  }
}

/** Whether a create request is pre-confirmed, as the server decides it (CreateIntroductionRequest.isPreConfirmed). */
export function isPreConfirmed(introduction) {
  return (Array.isArray(introduction?.accounts) && introduction.accounts.length > 0)
    || (introduction?.representative !== undefined && introduction?.representative !== null)
    || (introduction?.instruction !== undefined && introduction?.instruction !== null);
}
