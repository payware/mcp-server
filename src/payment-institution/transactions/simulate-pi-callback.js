/**
 * Simulate payment institution callback scenarios for testing
 * Payment institutions receive TRANSACTION_PROCESSED and TRANSACTION_FINALIZED callbacks. The
 * EXECUTING finalize (the execution lock, server docs/execution-lock.md) sends no callback of its
 * own: TRANSACTION_FINALIZED follows the CONFIRMED or FAILED that completes it.
 */

/**
 * Generate mock payment institution callback payload
 * @param {string} transactionId - Transaction ID
 * @param {string} callbackType - Callback type (TRANSACTION_PROCESSED, TRANSACTION_FINALIZED)
 * @param {Object} options - Additional options
 * @returns {Object} Mock callback payload
 */
import { LOCAL } from '../../shared/tool-annotations.js';
import { feeVatFor } from '../../merchant/transactions/simulate-callback.js';

export function generateMockPICallback(transactionId, callbackType = 'TRANSACTION_PROCESSED', options = {}) {
  const {
    amount = '57.00',
    currency = 'EUR',
    payerAmount = null,
    payeeAmount = null,
    payeeBIC = 'SBBICID1',
    payeeAccount = 'M-1W-1account2',
    payeeFriendlyName = 'payware',
    // The payee's identity, for Verification of Payee (server V107, 2026-11-03): the registered name with its legal
    // form, and for a company its registration and VAT numbers. The server sends them when a merchant is the payee and
    // omits them when a bank's customer is; the two numbers are also omitted for a person.
    payeeRegisteredName = null,
    payeeRegisteredId = null,
    payeeVatId = null,
    payerBIC = 'SBBICID1',
    payerFriendlyName = 'Demo Financial Institution',
    reasonL1 = '57',
    reasonL2 = null,
    timeToLive = 120,
    initiatedBy = 'PEER',
    transactionType = 'DEFAULT',
    paymentMethod = null,
    status = 'CONFIRMED',
    statusMessage = null,
    passbackParams = null,
    // The POI the payer scanned, on both payloads of a POI sale only (server S8, 2026-09-28).
    poiId = null,
    // The fee breakdown. Present on BOTH payloads whenever the transaction has a fee configuration -
    // FINALIZED gained them on 2026-08-21, having previously carried the total without the two
    // numbers that produced it. Both are INFORMATIONAL: recomputing the fee from them and submitting
    // that at finalize is rejected with ERR_FEE_MISMATCH. Echo `fee` back unchanged instead.
    feeFixed = '0.1000',
    feeRate = '0.0150',
    // Pass fee: null to model the anomaly the server reports by OMITTING the property - a
    // transaction with no recorded fee. Deliberately distinguishable from a genuine '0.00'.
    fee: feeOverride = undefined,
    // The VAT inside fee (split fee model): present exactly when fee is, zero when none applies.
    feeVat: feeVatOverride = undefined
  } = options;

  // Calculate fee like the server: |payerAmount - amount| or |payeeAmount - amount|.
  const transactionAmount = parseFloat(amount);
  let fee = '0.60'; // Default fee
  if (payerAmount !== null) {
    fee = Math.abs(parseFloat(payerAmount) - transactionAmount).toFixed(2);
  } else if (payeeAmount !== null) {
    fee = Math.abs(parseFloat(payeeAmount) - transactionAmount).toFixed(2);
  }
  if (feeOverride !== undefined) {
    fee = feeOverride;
  }

  // The server's payloads are @JsonInclude(NON_NULL): a property with no value is ABSENT from the
  // JSON rather than sent as null. Emitting "passbackParams": null here taught integrators to expect
  // a shape the server never sends.
  const feeFields = {
    ...(fee !== null && fee !== undefined && { fee, feeVat: feeVatFor(fee, feeVatOverride) }),
    ...(feeFixed !== null && feeFixed !== undefined && { feeFixed }),
    ...(feeRate !== null && feeRate !== undefined && { feeRate })
  };

  // Build payload based on callback type (matching Java implementation exactly)
  if (callbackType === 'TRANSACTION_PROCESSED') {
    return {
      callbackType,
      transactionId,
      ...(poiId && { poiId }),
      ...(passbackParams !== null && passbackParams !== undefined && { passbackParams }),
      amount,
      ...feeFields,
      currency,
      payeeBIC,
      payeeAccount,
      payeeFriendlyName,
      ...(payeeRegisteredName && { payeeRegisteredName }),
      ...(payeeRegisteredId && { payeeRegisteredId }),
      ...(payeeVatId && { payeeVatId }),
      payerBIC,
      payerFriendlyName,
      reasonL1,
      ...(reasonL2 && { reasonL2 }),
      timeToLive,
      transactionType,
      initiatedBy,
      ...(paymentMethod && { paymentMethod })
    };
  } else {
    // TRANSACTION_FINALIZED.
    //
    // transactionType and initiatedBy are deliberately NOT here: the server's finalized builder
    // never sets them, so @JsonInclude(NON_NULL) drops them. An institution that needs either for a
    // finalized transaction reads it from GET /transactions-history/{transactionId}.
    return {
      callbackType,
      transactionId,
      ...(poiId && { poiId }),
      ...(passbackParams !== null && passbackParams !== undefined && { passbackParams }),
      amount,
      ...feeFields,
      currency,
      status,
      ...(statusMessage && { statusMessage }),
      ...(paymentMethod && { paymentMethod }),
      created: Date.now() - 300000, // Created 5 minutes ago (milliseconds)
      // Absent on EXPIRED: the expiry sweep transitions status in bulk and sets no finalized moment.
      ...(status !== 'EXPIRED' && { finalized: Date.now() })
    };
  }
}

/**
 * Simulate callback delivery for payment institutions
 * @param {string} callbackUrl - URL to send callback to
 * @param {Object} payload - Callback payload
 * @returns {Object} Simulation result
 */
export async function simulatePICallbackDelivery(callbackUrl, payload) {
  if (!callbackUrl || !callbackUrl.startsWith('http')) {
    return {
      success: false,
      error: 'Invalid callback URL provided'
    };
  }

  // In a real implementation, this would actually send HTTP POST
  // For simulation, we just return what would be sent
  return {
    success: true,
    url: callbackUrl,
    payload,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer mock-jwt-token-' + Date.now()
    },
    simulatedAt: new Date().toISOString(),
    note: 'This is a simulation - no actual HTTP request was made. Real payware callbacks use JWT tokens in Authorization header.'
  };
}

/**
 * Payment Institution callback simulation tool implementation
 */
export const simulatePICallbackTool = {
  name: "payware_operations_simulate_callback",
  annotations: LOCAL,
  description: "Simulate payment institution callback scenarios for testing callback handling. An institution receives TRANSACTION_PROCESSED when a merchant or the payee's institution processes a code it created as the payer (SRC). TRANSACTION_FINALIZED goes to the payee's institution: for every final status of a request it created (DST) or a payer's code it processed. The payer's institution receives it for EXPIRED and CANCELLED, and for DECLINED by the payee's institution of a code it created; it reports CONFIRMED and FAILED itself and gets no callback for them. For the other cases read the transaction: payware_operations_get_transaction_status while it is pending, then payware_operations_get_transaction_history. EXECUTING itself sends no callback, so there is none to simulate; while locked, the transaction is EXECUTING to the payer's institution and ACTIVE to the merchant.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      transactionId: {
        type: "string",
        description: "Transaction ID to simulate callback for"
      },
      callbackType: {
        type: "string",
        enum: ["TRANSACTION_PROCESSED", "TRANSACTION_FINALIZED"],
        description: "Type of callback to simulate",
        default: "TRANSACTION_PROCESSED"
      },
      callbackUrl: {
        type: "string",
        description: "URL where callback would be sent (for simulation only)",
        format: "uri"
      },
      amount: {
        type: "string",
        description: "Transaction amount (e.g., '57.00')",
        default: "57.00"
      },
      currency: {
        type: "string",
        enum: ["EUR", "USD", "GBP"],
        description: "Transaction currency",
        default: "EUR"
      },
      fee: {
        type: "string",
        description: "The Fee Leg: payware's fee plus VAT where it applies, at the currency's smallest payable unit (e.g. '0.60'). You transfer it to payware's feeAccount beside the merchant's net amount, and echo it unchanged at finalize. Pass null to model a transaction with no recorded fee, where the server omits the property.",
        default: "0.60"
      },
      feeVat: {
        type: "string",
        description: "The VAT included in fee (fee minus feeVat is payware's fee excluding VAT), at the same scale; zero when no VAT applies (reverse charge, or a merchant outside the EU). Present exactly when fee is (server TransactionCallbackPayload). Defaults to zero."
      },
      feeFixed: {
        type: "string",
        description: "Fixed fee component of the applicable fee configuration, in the transaction currency. Informational, for reconciliation - do not recompute the fee from it. Present on both callback types since 2026-08-21. Pass null to model a transaction with no fee configuration, where it is omitted.",
        default: "0.1000"
      },
      feeRate: {
        type: "string",
        description: "Variable rate of the applicable fee configuration, e.g. '0.0150' = 1.5%. Informational, same as feeFixed.",
        default: "0.0150"
      },
      payeeBIC: {
        type: "string",
        description: "Payee's BIC code",
        default: "SBBICID1"
      },
      payeeAccount: {
        type: "string",
        description: "Payee account identifier",
        default: "M-1W-1account2"
      },
      payeeFriendlyName: {
        type: "string",
        description: "Payee friendly name",
        default: "payware"
      },
      payeeRegisteredName: {
        type: "string",
        description: "Payee's registered name with its legal form, to verify the payee with payeeAccount (Verification of Payee). Set it to model a merchant payee; leave it out to model a bank's customer as the payee, for whom the server sends none"
      },
      payeeRegisteredId: {
        type: "string",
        description: "Payee company's registration number, for verifying a legal person by an identifier instead of its name. Sent for a company only"
      },
      payeeVatId: {
        type: "string",
        description: "Payee company's VAT number, for verifying a legal person by an identifier instead of its name. Sent for a company that has one"
      },
      payerBIC: {
        type: "string",
        description: "Payer's BIC code",
        default: "SBBICID1"
      },
      payerFriendlyName: {
        type: "string",
        description: "Payer friendly name",
        default: "Demo Financial Institution"
      },
      reasonL1: {
        type: "string",
        description: "Transaction reason line 1",
        default: "57"
      },
      reasonL2: {
        type: "string",
        description: "Transaction reason line 2 (optional)"
      },
      timeToLive: {
        type: "number",
        description: "Seconds left to send EXECUTING at the moment the callback is sent (only for TRANSACTION_PROCESSED callbacks)",
        default: 120
      },
      status: {
        type: "string",
        enum: ["CONFIRMED", "DECLINED", "FAILED", "CANCELLED", "EXPIRED"],
        description: "Final transaction status (only for TRANSACTION_FINALIZED callbacks). EXECUTING is never a callback status: the lock sends no callback",
        default: "CONFIRMED"
      },
      statusMessage: {
        type: "string",
        description: "Status message (only for TRANSACTION_FINALIZED callbacks)"
      },
      paymentMethod: {
        type: "string",
        enum: ["A2A", "CARD_FUNDED", "BNPL", "INSTANT_CREDIT"],
        description: "Payment method chosen by customer. A2A = direct transfer. CARD_FUNDED = card-linked account. BNPL = buy now pay later. INSTANT_CREDIT = credit line."
      },
      poiId: {
        type: "string",
        description: "Set to simulate a POI sale: both payloads then carry the poiId the payer scanned"
      }
    },
    required: ["transactionId"]
  },

  async handler(args) {
    const {
      transactionId,
      callbackType = 'TRANSACTION_PROCESSED',
      callbackUrl,
      amount = '57.00',
      currency = 'EUR',
      fee,
      feeVat,
      feeFixed = '0.1000',
      feeRate = '0.0150',
      payeeBIC = 'SBBICID1',
      payeeAccount = 'M-1W-1account2',
      payeeFriendlyName = 'payware',
      payeeRegisteredName,
      payeeRegisteredId,
      payeeVatId,
      payerBIC = 'SBBICID1',
      payerFriendlyName = 'Demo Financial Institution',
      reasonL1 = '57',
      reasonL2,
      timeToLive = 120,
      status = 'CONFIRMED',
      statusMessage,
      paymentMethod,
      poiId
    } = args;

    if (!transactionId) {
      throw new Error("Transaction ID is required");
    }

    // Generate mock callback payload
    const payload = generateMockPICallback(transactionId, callbackType, {
      amount,
      currency,
      fee,
      feeVat,
      feeFixed,
      feeRate,
      payeeBIC,
      payeeAccount,
      payeeFriendlyName,
      payeeRegisteredName,
      payeeRegisteredId,
      payeeVatId,
      payerBIC,
      payerFriendlyName,
      reasonL1,
      reasonL2,
      timeToLive,
      initiatedBy: 'PEER',
      transactionType: 'DEFAULT',
      paymentMethod,
      status,
      statusMessage,
      poiId
    });

    // Simulate callback delivery if URL provided
    let deliveryResult = null;
    if (callbackUrl) {
      deliveryResult = await simulatePICallbackDelivery(callbackUrl, payload);
    }

    const callbackEmojis = {
      'TRANSACTION_PROCESSED': '🔄',
      'TRANSACTION_FINALIZED': '✅'
    };

    const statusEmojis = {
      'CONFIRMED': '✅',
      'DECLINED': '❌',
      'FAILED': '💥',
      'CANCELLED': '🚫',
      'EXPIRED': '⏰'
    };

    const callbackEmoji = callbackEmojis[callbackType] || '📨';
    const statusEmoji = statusEmojis[status] || '❓';

    return {
      content: [{
        type: "text",
        text: `${callbackEmoji} **Payment Institution Callback Simulation Complete**

**Transaction:** ${transactionId}
**Callback Type:** ${callbackType}
${callbackType === 'TRANSACTION_FINALIZED' ? `**Status:** ${statusEmoji} ${status}` : ''}

**Mock Callback Payload:**
\`\`\`json
${JSON.stringify(payload, null, 2)}
\`\`\`

${deliveryResult ? `
**Callback Delivery Simulation:**
${deliveryResult.success ? '✅ Callback would be delivered successfully' : '❌ Callback delivery would fail'}

**Delivery Details:**
- URL: ${deliveryResult.url || 'N/A'}
- Headers: ${JSON.stringify(deliveryResult.headers || {}, null, 2)}
- Simulated At: ${deliveryResult.simulatedAt || 'N/A'}

**Note:** ${deliveryResult.note || 'No actual HTTP request was made'}
` : '**No callback URL provided** - only payload generated'}

**Payment Institution Callback Types:**
- 🔄 **TRANSACTION_PROCESSED**: A merchant or the payee's institution has processed the code you created as the payer (ready for EXECUTING)
- ✅ **TRANSACTION_FINALIZED**: Transaction completed with final status

**Transaction Flow:**
1. Payment Institution creates transaction as SRC (payer) or DST (payee)
2. Transaction can be processed by merchant OR payment institution → **TRANSACTION_PROCESSED** callback, only to the institution that created the code as SRC
3. The payer's institution sends EXECUTING immediately before money moves (the lock) → no callback; the transaction stays ACTIVE to the merchant
4. It sends CONFIRMED once the Merchant Leg has completed, or FAILED if it was rejected → **TRANSACTION_FINALIZED** callback to the payee's side
5. Transaction can be cancelled ONLY by its issuer (creator), and only before the lock

**Integration Testing:**
1. Use this payload to test your payment institution callback handler
2. Verify handling of both TRANSACTION_PROCESSED and TRANSACTION_FINALIZED
3. Test different status scenarios for finalized transactions
4. Ensure proper BIC and account information processing

**Next Steps:**
1. Implement callback endpoint to receive this payload structure
2. Test with both callback types
3. Add signature verification in production
4. Set up proper error handling and retry logic`
      }]
    };
  }
};