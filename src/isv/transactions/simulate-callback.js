import { getPartnerIdSafe } from '../../config/env.js';
import { generateMockCallback, simulateCallbackDelivery, CALLBACK_ITEMS_PROPERTY, CALLBACK_TIP_PROPERTY, CALLBACK_TIP_ENTERED_BY_PROPERTY } from '../../merchant/transactions/simulate-callback.js';
import { LOCAL } from '../../shared/tool-annotations.js';

/**
 * Simulate the callback a merchant's endpoint receives, for an ISV building that handler.
 *
 * **This used to POST `/transactions/{id}/simulate-callback` with `{action: "CONFIRMED"}`.** There is
 * no such endpoint - a whole-tree search of the server finds no `simulate-callback` route in any
 * controller, in any profile - so every call 404'd, and the `action` field it sent is not a field on
 * any payware request. payware has no "trigger a callback for me" API at all.
 *
 * Simulation is therefore local, exactly as the merchant tool has always done it: build the payload
 * payware would send and hand it back, so a handler can be written and tested against the real
 * shape without a live transaction. The generator is imported from the merchant tool rather than
 * copied - one definition of the payload, so a contract change cannot fix one role and miss the
 * other, which is how the two drifted apart in the first place.
 */
export const simulateCallbackTool = {
  name: 'payware_operations_simulate_callback',
  annotations: LOCAL,
  description: `Simulate the callback payload payware sends to a merchant's callbackUrl, for building and testing a callback handler as an ISV.

**Local only - this makes no API call.** payware has no endpoint that triggers a callback on demand,
so nothing here reaches the network. What you get back is the exact payload shape a real
TRANSACTION_FINALIZED callback carries, which is what a handler needs in order to be written. The figures are an
example built from what you pass and the tool's defaults, never a merchant's real payment: pass a real
payment's amount and fee (from the transaction history) to see its callback.

**Where the callback goes.** A transaction you create on a merchant's behalf calls back to the
\`callbackUrl\` you give when creating it; a POI sale calls back to the POI's \`callbackUrl\`. Both are
signed with payware's signing key for you, named by the JWT header's kid, so verify them with that key from the payware keys in your portal settings or your key set address. Give no callbackUrl
and that transaction sends no callbacks at all - the merchant's default URL is not used. Without a backend, follow the
transaction with \`payware_operations_get_transaction_status\` while it is ACTIVE and then
\`payware_operations_get_transaction_history\` once, or a POI sale with \`payware_poi_get_status\`.

Four properties of the real payload that are easy to get wrong:

**1. Absent means absent, not zero.** Properties with no value are omitted, not sent as \`null\` or
\`0\`. A missing \`fee\` means the fee is *unknown* for that transaction - not that it was free.

**2. \`finalized\` is absent on EXPIRED** - the expiry sweep sets no finalization moment.

**3. \`EXPIRED\` is a non-payment, not a failure.** The payer never paid within \`timeToLive\`. Release
the order or the stock; do not treat it as an error to retry.

**4. Deduplicate on \`(transactionId, callbackType)\`.** payware makes up to 15 attempts, with
pauses that double from 2 seconds to at most 5 minutes, until the endpoint answers any 2xx. That
pair is stable across retries and is the key payware guarantees.

A POI sale's callback also carries \`poiId\`, the POI that created the transaction.

A payment from a product, a placement, a purchase session, or one created with lines also carries (absent otherwise) \`productId\`, \`placementId\` (Premium only), \`sessionId\` (the pa id of a session a buyer's agent prepared) and \`items\` with their \`total\` (type, productId, name, quantity, unitPrice, amount, country on a delivery line payware priced, and placementId on a line of a basket that came from a placement, Premium only; no images). A basket the payer filled in their bank app carries no \`sessionId\`, and \`placementId\` beside \`productId\` only when it has one product: its placements are on its lines. \`total\` is the sum of the lines, what was sold. A tip is never a line: the payload carries it as \`tip\` (absent without one), the merchant's own or the payer's, added in their bank where the shop allows tips; the payer paid \`total\` + \`tip\` and the fee applies to the whole of it. On CONFIRMED \`amount\` is net of the fee, so \`amount\` + \`fee\` = \`total\` + \`tip\`; on any other status \`amount\` equals \`total\` + \`tip\`. With \`items\`, leave \`amount\` out: it is worked out, and an \`amount\` the server would never send with those lines is refused.

**Not on this payload:** \`deliveryAddress\` (removed 2026-08-07 - fetch it from
\`payware_operations_get_transaction_history\`), \`producerPartnerId\`, \`transactionType\` and
\`initiatedBy\`.`,

  inputSchema: {
    type: 'object',
    required: ['transactionId'],
    properties: {
      transactionId: {
        type: 'string',
        description: 'Transaction ID to build the callback payload for'
      },
      status: {
        type: 'string',
        enum: ['CONFIRMED', 'DECLINED', 'FAILED', 'EXPIRED', 'CANCELLED'],
        description: 'Final status to simulate',
        default: 'CONFIRMED'
      },
      callbackUrl: {
        type: 'string',
        description: 'URL the callback would be delivered to. Recorded in the output for reference; no request is sent.',
        format: 'uri'
      },
      amount: {
        type: 'string',
        description: "Transaction amount as a decimal string at the currency's own scale (e.g. '57.60'; that is the default without items). With items leave it out: on CONFIRMED it is total minus fee, on any other status the total; a different value is refused"
      },
      currency: {
        type: 'string',
        enum: ['EUR', 'USD', 'GBP'],
        description: 'Transaction currency',
        default: 'EUR'
      },
      fee: {
        type: 'string',
        description: "payware's fee plus VAT where it applies, at the currency's smallest payable unit (e.g. '0.29'). The payer's institution transfers it to payware alongside the merchant's payment, and amount is net of it. Pass null to model the anomaly case where a transaction has no recorded fee and the server OMITS the property - deliberately distinguishable from a genuine '0.00'."
      },
      feeVat: {
        type: "string",
        description: "The VAT included in fee (fee minus feeVat is payware's fee excluding VAT), at the same scale; zero when no VAT applies (reverse charge, or a merchant outside the EU). Present exactly when fee is (server TransactionCallbackPayload). Defaults to zero."
      },
      feeFixed: {
        type: 'string',
        description: 'Fixed fee component of the applicable fee configuration. Informational, for reconciliation. Present on FINALIZED callbacks since 2026-08-21.',
        default: '0.1000'
      },
      feeRate: {
        type: 'string',
        description: "Variable rate of the applicable fee configuration, e.g. '0.0150' = 1.5%. Informational, same as feeFixed.",
        default: '0.0150'
      },
      statusMessage: {
        type: 'string',
        description: 'Custom status message. DECLINED, FAILED and CANCELLED transactions always carry one.'
      },
      paymentMethod: {
        type: 'string',
        enum: ['A2A', 'CARD_FUNDED', 'BNPL', 'INSTANT_CREDIT'],
        description: 'Payment method chosen by the customer. A2A = direct transfer. CARD_FUNDED = card-linked account. BNPL = buy now pay later. INSTANT_CREDIT = credit line.'
      },
      poiId: {
        type: 'string',
        description: 'Set to simulate a POI sale: the callback then carries the poiId of the POI that created the transaction'
      },
      productId: {
        type: 'string',
        description: 'Set to simulate a payment that came from a product: the callback then carries the productId (from the product snapshot)'
      },
      placementId: {
        type: 'string',
        description: 'Set to simulate a payment attributed to a placement (Premium merchants): the callback then carries the placementId'
      },
      sessionId: {
        type: 'string',
        description: "Set to simulate a payment that came from an agent purchase session: the callback then carries the session's pa id"
      },
      items: CALLBACK_ITEMS_PROPERTY,
      tip: CALLBACK_TIP_PROPERTY,
      tipEnteredBy: CALLBACK_TIP_ENTERED_BY_PROPERTY,
      merchantPartnerId: {
        type: 'string',
        description: 'Partner ID of the merchant whose callback this simulates. Used for labelling only - no call is made on their behalf.'
      },
      useSandbox: {
        type: 'boolean',
        description: 'Retained for consistency with the other tools; simulation is local and ignores it.',
        default: true
      }
    }
  },

  async handler(args) {
    const {
      transactionId,
      status = 'CONFIRMED',
      callbackUrl,
      // No default: with items it is worked out from them, else 57.60 (generateMockCallback).
      amount,
      currency = 'EUR',
      fee,
      feeVat,
      feeFixed = '0.1000',
      feeRate = '0.0150',
      statusMessage,
      paymentMethod,
      poiId,
      productId,
      placementId,
      sessionId,
      items,
      tip,
      tipEnteredBy,
      merchantPartnerId
    } = args;

    if (!transactionId) {
      throw new Error('Transaction ID is required');
    }

    let payload;
    try {
      payload = generateMockCallback(transactionId, status, {
        amount, currency, fee, feeVat, feeFixed, feeRate, statusMessage, paymentMethod, poiId,
        productId, placementId, sessionId, items, tip, tipEnteredBy
      });
    } catch (error) {
      return { content: [{ type: 'text', text: `❌ **Callback Simulation Refused**\n\n${error.message}` }], isError: true };
    }

    const delivery = callbackUrl ? await simulateCallbackDelivery(callbackUrl, payload) : null;

    return {
      content: [{
        type: 'text',
        text: `🔔 **Simulated Callback Payload**${merchantPartnerId ? ` (ISV ${getPartnerIdSafe()} -> Merchant ${merchantPartnerId})` : ''}

This is the shape payware would POST to the transaction's (or POI's) \`callbackUrl\`. No request was made.

**Example figures, not read from payware:** amount, fee and the rest are what you passed and the tool's defaults. To see a real payment's figures, read it with \`payware_operations_get_transaction_history\` (or \`payware_operations_get_transaction_status\` while it is pending) and pass its amount and fee here.

\`\`\`json
${JSON.stringify(payload, null, 2)}
\`\`\`
${delivery ? `
**Would be delivered to:** ${delivery.url}
**Headers:** ${JSON.stringify(delivery.headers, null, 2)}
${delivery.note}
` : '**No callbackUrl given** - payload only.'}

**Building the handler:**
1. Answer any **2xx** or payware retries - up to 15 attempts, with pauses that double from 2 seconds to at most 5 minutes.
2. Deduplicate on \`(transactionId, callbackType)\`; retries repeat the same pair.
3. Read properties defensively: absent means absent, never zero.
4. Treat \`EXPIRED\` as a non-payment, not an error to retry.
5. Need the delivery address for a SHIPPABLE order? It is not here - call
   \`payware_operations_get_transaction_history\`.`
      }]
    };
  }
};
