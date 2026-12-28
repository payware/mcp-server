import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import { getSandboxUrl, getProductionUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable } from '../../config/env.js';
import { apiErrorResult } from '../../shared/api-errors.js';
import { COMMITS } from '../../shared/tool-annotations.js';
import { pathSegment } from '../../shared/path-segment.js';
import { checkTerminalFields } from '../../shared/terminal-fields.js';
import { AMOUNT_TYPE, decimalString } from '../../shared/amount.js';

/**
 * Process a transaction via payware API (for merchants accepting payments)
 * @param {Object} params - Transaction processing parameters
 * @returns {Object} Transaction processing response
 */
export async function processTransaction({
  transactionId,
  amount,
  currency,
  reasonL1,
  reasonL2,
  account,
  friendlyName,
  shop,
  callbackUrl,
  passbackParams,
  timeToLive = 120,
  producerPartnerId,
  terminalId,
  terminalManufacturer,
  partnerId,
  privateKey,
  idempotencyKey,
  useSandbox = true
}) {
  if (!transactionId) {
    throw new Error('Transaction ID is required');
  }
  
  if (!amount) {
    throw new Error('Amount is required for processing');
  }
  
  if (typeof amount !== 'string' && typeof amount !== 'number') {
    throw new Error('Amount must be a string or number representing currency value (e.g., "25.50" or 25.50)');
  }
  
  if (parseFloat(amount) <= 0) {
    throw new Error('Amount must be positive for processing');
  }
  
  if (!reasonL1) {
    throw new Error('reasonL1 is required (transaction grounds description)');
  }
  
  if (!partnerId || !privateKey) {
    throw new Error('Partner ID and private key are required for proper JWT creation');
  }
  
  checkTerminalFields({ producerPartnerId, terminalId, terminalManufacturer });

  // Build request body according to documentation
  const requestBody = {
    ...(account && { account }),
    ...(friendlyName && { friendlyName }),
    ...(shop && { shop }),
    ...(callbackUrl && { callbackUrl }),
    ...(passbackParams && { passbackParams }),
    ...(producerPartnerId && { producerPartnerId }),
    ...(terminalId && { terminalId }),
    ...(terminalManufacturer && { terminalManufacturer }),
    trData: {
      amount: decimalString(amount),
      currency,
      reasonL1,
      ...(reasonL2 && { reasonL2 })
    },
    trOptions: {
      timeToLive
    }
  };
  
  // Convert to deterministic minimized JSON for SHA-256 calculation
  const minimizedBodyString = createMinimizedJSON(requestBody);

  // Create JWT token with contentSha256 for the request body (POST requires contentSha256)
  const tokenData = createJWTToken(partnerId, privateKey, minimizedBodyString);

  // Required headers as per payware API documentation
  const headers = {
    'Authorization': `Bearer ${tokenData.token}`,
    'Content-Type': 'application/json',
    'Api-Version': '1', // Required: current API version
    ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey })
  };

  try {
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();
    // Send the exact minimized JSON string that was used for SHA-256 calculation
    const response = await axios.post(`${baseUrl}/transactions/${pathSegment(transactionId, 'transactionId')}`, minimizedBodyString, {
      headers,
      // Tell axios to send the string as-is, don't serialize it again
      transformRequest: [(data) => data]
    });
    
    return {
      success: true,
      transaction: response.data,
      requestId: response.headers['x-correlation-id'],
      replayed: response.headers?.['idempotent-replayed'] === 'true',
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return apiErrorResult(error);
  }
}

/**
 * Process transaction tool implementation
 */
export const processTransactionTool = {
  name: "payware_operations_process_transaction",
  annotations: COMMITS,
  description: `Process a PEER transaction (for merchants accepting payments by scanning customer QR/barcode).

**Use Case:** Merchant scans customer's payware QR code or barcode to accept payment.
**Note:** Only PEER transactions (created by customers) can be processed by merchants.
**Flow:** Customer creates transaction → Merchant scans QR/barcode → Merchant processes transaction

**API Request Structure:**
\`\`\`json
{
  "shop": "...",
  "account": "...", 
  "friendlyName": "...",
  "callbackUrl": "...",
  "passbackParams": "...",
  "trData": {
    "amount": "25.50",    // REQUIRED for processing
    "currency": "EUR",    // REQUIRED for processing
    "reasonL1": "...",    // REQUIRED for processing
    "reasonL2": "..."
  },
  "trOptions": {
    "timeToLive": 300     // Overwrites original transaction TTL
  }
}
\`\`\`

**A POS terminal scanned the code:** \`producerPartnerId\`, \`terminalId\` and \`terminalManufacturer\` (root level, all optional) name the terminal and its producer, which then earns its share of payware's own fee. They follow the same rules as on \`payware_operations_create_transaction\`: an unrecognised \`producerPartnerId\` is refused with 400 \`ERR_INVALID_PRODUCER_ID\`, the merchant is charged the same, and none of the three is returned.`,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      idempotencyKey: {
        type: "string",
        description: "Optional. Sent as the Idempotency-Key header. Use one value per payment (a UUID is typical) and the same value on every retry of it: a retry with the same key and body within 24 hours returns the transaction the first call created instead of a new one, and the result reports replayed: true. The same key with a different body is refused (422 ERR_IDEMPOTENCY_KEY_REUSED); a retry while the first call still runs gets 409 ERR_IDEMPOTENCY_KEY_IN_PROGRESS.",
        pattern: "^[\\x21-\\x7E]{1,255}$"
      },
      transactionId: {
        type: "string",
        description: "Transaction ID to process: 'pw' (standard), 'pr' (product), 'pl' (placement: pays as its product, and the payment is attributed to the placement), 'ps' (soundbite). Up to 32 characters (identifiers may grow beyond today's 10).",
        pattern: "^(pw|pr|pl|ps)[0-9A-Za-z]{8,30}$"
      },
      amount: {
        type: AMOUNT_TYPE,
        description: "Amount as currency value to process, best as a decimal string (e.g. \"25.50\" for €25.50). Must be positive. At most 15 significant and 15 integer digits (400 ERR_INVALID_AMOUNT_LENGTH)",
        exclusiveMinimum: 0
      },
      currency: {
        type: "string",
        pattern: "^[A-Z]{3}$",
        description: "ISO 4217 currency code. When the payer's code carries an amount, the code's own currency (else 400 ERR_SPECIFYING_CURRENCY_NOT_ALLOWED); otherwise a currency you have an account in (else 409 ERR_CURRENCY_NOT_ACCEPTED).",
        default: "EUR"
      },
      reasonL1: {
        type: "string",
        description: "Transaction grounds description (required)",
        maxLength: 100
      },
      reasonL2: {
        type: "string", 
        description: "Transaction grounds description continuation (optional)",
        maxLength: 100
      },
      account: {
        type: "string",
        description: "Account identifier (optional - uses default if not provided)",
        maxLength: 36
      },
      friendlyName: {
        type: "string",
        description: "Account holder recognizable name (optional)",
        maxLength: 100
      },
      shop: {
        type: "string",
        description: "Shop code (optional - uses default if not provided)", 
        maxLength: 10
      },
      callbackUrl: {
        type: "string",
        description: "URL to receive transaction status callbacks",
        format: "uri"
      },
      passbackParams: {
        type: "string",
        description: "Parameters passed back through callback",
        maxLength: 200
      },
      timeToLive: {
        type: "number",
        description: "Time allowed for transaction processing in seconds",
        minimum: 60,
        maximum: 600,
        default: 120
      },
      producerPartnerId: {
        type: "string",
        description: "Optional. partnerId of the POS terminal producer whose terminal scanned the payer's code. Must be a partner registered with payware and flagged as a producer: any other value is refused (400 ERR_INVALID_PRODUCER_ID). Omit it entirely when there is no producer arrangement. Never changes what the merchant is charged. Not returned in any response or callback."
      },
      terminalId: {
        type: "string",
        description: "Optional. The producer's own identifier of the terminal that scanned the code. Recorded for provenance. Not returned in any response or callback.",
        maxLength: 64
      },
      terminalManufacturer: {
        type: "string",
        description: "Optional. The terminal's manufacturer, as it reports it. Recorded for provenance; never blocks the transaction. Not returned in any response or callback.",
        maxLength: 64
      },
      partnerId: {
        type: "string",
        description: "Partner ID from payware dashboard. Can use PAYWARE_PARTNER_ID env var as default.",
        default: getPartnerIdSafe()
      },
      privateKey: {
        type: "string",
        description: "RSA private key for JWT token creation. Can use PAYWARE_PRIVATE_KEY_PATH env var as default."
      },
      useSandbox: {
        type: "boolean",
        description: "Use sandbox environment for testing",
        default: true
      }
    },
    required: ["transactionId", "amount", "currency", "reasonL1"]
  },
  
  async handler(args) {
    const {
      transactionId,
      amount,
      currency = 'EUR',
      reasonL1,
      reasonL2,
      account,
      friendlyName,
      shop,
      callbackUrl,
      passbackParams,
      timeToLive = 120,
      producerPartnerId,
      terminalId,
      terminalManufacturer,
      partnerId = getPartnerIdSafe(),
      privateKey = getPrivateKeySafe(args.useSandbox ?? true),
      idempotencyKey,
      useSandbox = true
    } = args;
    
    if (!transactionId) {
      throw new Error("Transaction ID is required");
    }
    
    if (!amount || amount <= 0) {
      throw new Error("Amount is required and must be positive");
    }
    
    if (!reasonL1) {
      throw new Error("reasonL1 is required (transaction grounds description)");
    }
    
    if (!partnerId) {
      throw new Error("Partner ID is required. Provide via 'partnerId' parameter or set PAYWARE_PARTNER_ID environment variable.");
    }
    
    if (!privateKey) {
      throw new Error(`Private key is required. Provide via 'privateKey' parameter or set ${privateKeyVariable(args.useSandbox ?? true)}.`);
    }
    
    const result = await processTransaction({
      transactionId,
      amount,
      currency,
      reasonL1,
      reasonL2,
      account,
      friendlyName,
      shop,
      callbackUrl,
      passbackParams,
      timeToLive,
      producerPartnerId,
      terminalId,
      terminalManufacturer,
      partnerId,
      privateKey,
      idempotencyKey,
      useSandbox
    });
    
    if (result.success) {
      return {
        content: [{
          type: "text",
          text: `🔄 **Transaction Processing Initiated**

**Transaction ID:** ${transactionId}
**Processing Status:** ✅ Successful

**Transaction Details:**
- Amount: ${amount} ${currency}
- Reason: ${reasonL1}${reasonL2 ? ` (${reasonL2})` : ''}
- Time to Live: ${timeToLive} seconds
${callbackUrl ? `- Callback URL: ${callbackUrl}` : ''}
${passbackParams ? `- Passback Params: ${passbackParams}` : ''}

**API Response:**
\`\`\`json
${JSON.stringify(result.transaction, null, 2)}
\`\`\`

**Request ID:** ${result.requestId || 'N/A'}
**Timestamp:** ${result.timestamp}

**Next Steps:**
1. Transaction control transferred to payer
2. Wait for callback notification (if URL provided)
3. Monitor transaction status for completion
4. Handle CONFIRMED/DECLINED/FAILED states

**⚠️ Important:**
- Only merchants (payees) can process transactions
- Processing transfers control to the paying party
- Transaction will expire if not completed within TTL`
        }]
      };
    } else {
      return {
        content: [{
          type: "text", 
          text: `❌ **Transaction Processing Failed**

**Transaction ID:** ${transactionId}

**Error Details:**
- Message: ${result.error.message}
- Status: ${result.error.status || 'N/A'}
- Code: ${result.error.code || 'N/A'}

**Full Error Response:**
\`\`\`json
${JSON.stringify(result.error.details || result.error, null, 2)}
\`\`\`

**Timestamp:** ${result.timestamp}

**Common Issues:**
1. **ERR_MISSING_TRANSACTION**: Transaction ID not found. **ERR_TRANSACTION_EXPIRED** (also 404): its time to live has run out and it is closed as unpaid
2. **ERR_UNKNOWN_ROLE**: Transaction generated by payee (can't process own transaction)
3. **ERR_ALREADY_PROCESSED**: Transaction already processed
4. **ERR_SPECIFYING_AMOUNT_NOT_ALLOWED**: Amount exceeds transaction limit

**Troubleshooting:**
1. Verify transaction ID is correct: up to 32 characters, starts with 'pw' (standard), 'pr' (product), 'pl' (placement) or 'ps' (soundbite)
2. Ensure you're not the transaction creator (merchants process peer transactions)
3. Check transaction hasn't already been processed
4. Verify amount doesn't exceed original transaction amount`
        }]
      };
    }
  }
};