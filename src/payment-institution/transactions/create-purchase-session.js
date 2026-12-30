import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import { getSandboxUrl, getProductionUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable } from '../../config/env.js';
import { apiErrorResult, productsAtFault } from '../../shared/api-errors.js';
import { CREATES } from '../../shared/tool-annotations.js';

const MAX_LINES = 20;

/** A code a basket line takes. Longer than today's 10 characters is left to the server, as on the other tools. */
const LINE_ID = /^(pr|pl|ps)[0-9A-Za-z]{8,30}$/;

/**
 * The basket's lines as they go on the wire, checked before the call against the server's limits (400
 * ERR_SESSION_INVALID_LINES). The same product twice is not checked here: payware merges such lines, and only it
 * knows that a placement and a soundbite belong to one product.
 * @returns {Array<{id: string, quantity: number}>}
 */
export function basketLines(lines) {
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > MAX_LINES) {
    throw new Error(`lines must hold 1 to ${MAX_LINES} products (payware refuses anything else with 400 ERR_SESSION_INVALID_LINES)`);
  }
  return lines.map((line, index) => {
    const { id, quantity } = line ?? {};
    if (typeof id !== 'string' || !LINE_ID.test(id)) {
      throw new Error(`line ${index + 1}: id must be a product (pr), placement (pl) or soundbite (ps) id. A payment (pw), a point of interaction (pi) or a session (pa) cannot go in a basket`);
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new Error(`line ${index + 1} (${id}): quantity must be a whole number from 1 to 99`);
    }
    return { id, quantity };
  });
}

/**
 * Create a purchase session from the products a customer collected in the institution's app
 * (POST /api/purchase-sessions, institutions only). Nothing is paid by it.
 */
export async function createPurchaseSession({ lines, deliveryCountry, partnerId, privateKey, useSandbox = true }) {
  const requestBody = {
    ...(deliveryCountry && { deliveryCountry }),
    lines: basketLines(lines)
  };
  if (!partnerId || !privateKey) {
    throw new Error('Partner ID and private key are required for proper JWT creation');
  }

  const minimizedBodyString = createMinimizedJSON(requestBody);
  const tokenData = createJWTToken(partnerId, privateKey, minimizedBodyString);
  const headers = {
    'Authorization': `Bearer ${tokenData.token}`,
    'Content-Type': 'application/json',
    'Api-Version': '1'
  };

  try {
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();
    const response = await axios.post(`${baseUrl}/purchase-sessions`, minimizedBodyString, {
      headers,
      // The exact string that was hashed
      transformRequest: [(data) => data]
    });
    return {
      success: true,
      session: response.data,
      requestId: response.headers['x-correlation-id'],
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return apiErrorResult(error);
  }
}

export const createPurchaseSessionTool = {
  name: 'payware_fi_create_purchase_session',
  annotations: CREATES,
  description: `Create a purchase session (a \`pa\` id) from the products a customer collected in your app, as a financial institution: several products of one shop, paid with one transaction. Nothing is paid by this call.

**Endpoint:** POST /purchase-sessions  (institutions only)

**Which products go together.** Every product read (\`payware_operations_get_transaction_status\` on a \`pr\`, \`pl\` or \`ps\` id) and every soundbite answer carries \`product.basketKey\` when the product can go in a basket. **Products with the same \`basketKey\` can share a basket; a product without one cannot go in any** and is paid alone. The key is opaque: compare it, never parse it.

**Lines.** 1 to 20, each the \`id\` the customer scanned or heard (\`pr\`, \`pl\` or \`ps\`, never a \`pw\`, \`pi\` or \`pa\`) with a \`quantity\` from 1 to 99. Send the id as scanned: it is what counts the sale for the placement or the soundbite it came from. Lines of the same product are merged into one and their quantities added (at most 99 together); the first id counts.

**Delivery.** \`deliveryCountry\` (optional, ISO 3166-1 alpha-2) prices the delivery. A country the shop does not serve is not refused here: the answer has \`delivery.countryServed: false\` and no delivery line, and processing for it is 409 \`ERR_DELIVERY_COUNTRY_NOT_SERVED\`. No address is sent here: a shippable basket takes \`deliveryAddress\` when you process it. **payware's page does not open a session an institution created, so an app without an address screen cannot use this call for shippable products**: pay each of those from its own offer.

**Returns** 201 with what reading the \`pa\` returns: \`transactionId\` (the pa), \`items\`, \`total\`, \`delivery\`, \`tipsAllowed\`. The session lives 24 hours and is paid at most once. Prices are read again whenever it is read or paid. Only your institution can read, quote or pay it: any other caller gets 404 \`ERR_SESSION_NOT_FOUND\`.

**Refusals.** Nothing is created. The error names the products it concerns in \`products\` (\`id\` as you sent it, \`productId\` and \`name\` when known), so that the app can offer to remove them:
- 400 \`ERR_SESSION_INVALID_LINES\`, \`ERR_INVALID_DELIVERY_COUNTRY\`, \`ERR_SESSION_MIXED_SHOPS\`, \`ERR_SESSION_MIXED_CURRENCIES\`, \`ERR_SESSION_AMOUNT_SET_BY_PAYER\` (a product priced 0.00), \`ERR_INVALID_QUANTITY\` (not a whole number), \`ERR_INVALID_AMOUNT_LENGTH\` (a total of more than 15 significant digits)
- 403 \`ERR_METHOD_NOT_ALLOWED_FOR_CURRENT_USER_PLAN\` (a shippable product whose merchant's plan has no delivery), \`ERR_UNAUTHORIZED_OPERATION\` (the caller is not an institution)
- 404 \`ERR_MISSING_PRODUCT\` (unknown, switched off or out of schedule), \`ERR_RESOURCE_NOT_FOUND\` (baskets are not switched on)
- 409 \`ERR_PAYEE_UNAVAILABLE\` (the merchant cannot accept payments)

**A repeat makes another session**: there is no Idempotency-Key on this call. It creates no payment, and one that is not paid expires. While the basket is unchanged, reuse the \`pa\` you have instead of creating a new one.

Next: show the lines and the total, then process the \`pa\` with \`payware_operations_process_transaction\` (\`amount\` = \`total\`, plus \`tip\`); re-price for another country with \`payware_fi_quote\`.`,
  inputSchema: {
    type: 'object',
    properties: {
      lines: {
        type: 'array',
        description: 'The products of the basket, all with the same basketKey, in the order the customer added them',
        minItems: 1,
        maxItems: MAX_LINES,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: {
              type: 'string',
              description: "The id as scanned or heard: 'pr' (product), 'pl' (placement) or 'ps' (soundbite)",
              pattern: '^(pr|pl|ps)[0-9A-Za-z]{8,30}$'
            },
            quantity: { type: 'integer', description: 'How many units, 1-99', minimum: 1, maximum: 99 }
          },
          required: ['id', 'quantity']
        }
      },
      deliveryCountry: {
        type: 'string',
        description: 'ISO 3166-1 alpha-2 code, e.g. BG, of the country the delivery is priced for. Else 400 ERR_INVALID_DELIVERY_COUNTRY',
        pattern: '^[A-Za-z]{2}$'
      },
      partnerId: {
        type: 'string',
        description: 'Partner ID from payware dashboard. Uses PAYWARE_PARTNER_ID env var as default.',
        default: getPartnerIdSafe()
      },
      privateKey: {
        type: 'string',
        description: 'RSA private key for JWT token creation. Uses environment-specific private key as default.'
      },
      useSandbox: {
        type: 'boolean',
        description: 'Use sandbox environment for testing',
        default: true
      }
    },
    required: ['lines']
  },

  async handler(args) {
    const {
      lines,
      deliveryCountry,
      partnerId = getPartnerIdSafe(),
      privateKey = getPrivateKeySafe(args.useSandbox ?? true),
      useSandbox = true
    } = args;

    if (!partnerId) {
      throw new Error("Partner ID is required. Provide via 'partnerId' parameter or set PAYWARE_PARTNER_ID environment variable.");
    }
    if (!privateKey) {
      throw new Error(`Private key is required. Provide via 'privateKey' parameter or set ${privateKeyVariable(args.useSandbox ?? true)}.`);
    }

    const result = await createPurchaseSession({ lines, deliveryCountry, partnerId, privateKey, useSandbox });

    if (!result.success) {
      return {
        content: [{
          type: 'text',
          text: `❌ **Purchase Session Not Created**

- Message: ${result.error.message}
- Status: ${result.error.status || 'N/A'}
- Code: ${result.error.errorCode || 'N/A'}
${productsAtFault(result.error)}- Correlation ID: ${result.error.correlationId || 'N/A'}

Nothing was created. Where products are named, offer to remove them and create the session again.

**Timestamp:** ${result.timestamp}`
        }]
      };
    }

    const s = result.session;
    const currency = s.currency || '';
    const items = Array.isArray(s.items)
      ? s.items.map(i => `- ${i.type} ${i.name}${i.country ? ` (${i.country})` : ''}${i.quantity ? ` x${i.quantity}` : ''}: ${i.amount} ${currency}`).join('\n')
      : '';
    return {
      content: [{
        type: 'text',
        text: `🧺 **Purchase session ${s.transactionId} created**

${items}
**Total: ${s.total} ${currency}**
${s.delivery?.countryServed === false ? `\n⚠️ The shop does not deliver this basket to ${s.delivery.country || deliveryCountry}: processing for that country is refused with ERR_DELIVERY_COUNTRY_NOT_SERVED. Offer another country (delivery.countries) and re-price with \`payware_fi_quote\`.\n` : ''}
\`\`\`json
${JSON.stringify(s, null, 2)}
\`\`\`

**Next steps:**
1. Show the lines, the delivery and the total; nothing is paid yet
2. Process \`${s.transactionId}\` with \`payware_operations_process_transaction\`, \`amount\` = \`total\`${s.transactionType === 'SHIPPABLE' ? ', with the customer\'s `deliveryAddress`' : ''}

**Request ID:** ${result.requestId || 'N/A'}
**Timestamp:** ${result.timestamp}`
      }]
    };
  }
};
