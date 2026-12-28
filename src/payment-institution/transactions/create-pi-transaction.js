import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import { getSandboxUrl, getProductionUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable } from '../../config/env.js';
import { apiErrorResult } from '../../shared/api-errors.js';
import { QR_OPTION_PROPERTIES, BARCODE_OPTION_PROPERTIES, buildQrOptions, buildBarOptions } from '../../shared/media-options.js';
import { CREATES } from '../../shared/tool-annotations.js';
import { PAYER_PSEUDONYM_PROPERTIES, resolvePayerPseudonym, payerPseudonymLine } from '../../shared/payer-pseudonym.js';
import { AMOUNT_TYPE, decimalString } from '../../shared/amount.js';

/**
 * Create a payment institution transaction via payware API
 * Payment institutions must specify role (SRC=payer, DST=payee) and account details
 * @param {Object} params - Transaction parameters
 * @returns {Object} Transaction response
 */
export async function createPITransaction({
  role,
  account,
  friendlyName,
  type = 'PLAIN',
  amount,
  currency = 'EUR',
  reasonL1,
  reasonL2,
  callbackUrl,
  timeToLive = 120,
  partnerId,
  privateKey,
  passbackParams,
  // QR Options
  qrFormat,
  qrBorder,
  qrErrorCorrection,
  qrScale,
  qrVersion,
  // Barcode Options
  barFormat,
  barModuleWidth,
  barBarHeight,
  barFontSize,
  barHumanReadableLocation,
  // The payer's reference (kb FI API, Payer pseudonym): sent as the payer (SRC) only
  payerPseudonym,
  payerReference,
  idempotencyKey,
  useSandbox = true
}) {
  if (!role || !['SRC', 'DST'].includes(role)) {
    throw new Error('role is required and must be either "SRC" (payer) or "DST" (payee)');
  }

  // The server requires an account from the payee (DST) only. The payer (SRC) sends none: payware
  // does not keep the payer's account, and one that is sent is ignored (FIValidationService.accountIsPayees).
  if (role === 'DST' && !account) {
    throw new Error('account is required when creating as the payee (DST): the account the money is paid into');
  }

  if (!friendlyName) {
    throw new Error('friendlyName is required (account holder recognizable name)');
  }

  if (amount !== undefined && (typeof amount !== 'string' && typeof amount !== 'number')) {
    throw new Error('Amount must be a string or number representing currency value (e.g., "25.50" or 25.50)');
  }

  if (amount !== undefined && parseFloat(amount) < 0) {
    throw new Error('Amount must be non-negative');
  }

  if (!['PLAIN', 'QR', 'BARCODE'].includes(type)) {
    throw new Error('Transaction type must be PLAIN, QR, or BARCODE');
  }

  if (!partnerId || !privateKey) {
    throw new Error('Partner ID and private key are required for proper JWT creation');
  }

  // As the payer (SRC) the institution may send its pseudonymous reference for the payer, and the tool does, so
  // that the payment counts as the institution's customer does. As the payee (DST) it is ignored, so none is sent.
  const pseudonym = role === 'SRC'
    ? resolvePayerPseudonym({ payerPseudonym, payerReference, privateKey, partnerId })
    : null;

  const qrOptions = buildQrOptions(type, { qrFormat, qrBorder, qrErrorCorrection, qrScale, qrVersion });

  const barOptions = buildBarOptions(type, { barFormat, barModuleWidth, barBarHeight, barFontSize, barHumanReadableLocation });

  // Build request body according to payment institution API documentation
  const requestBody = {
    role,
    ...(role === 'DST' && account && { account }),
    friendlyName,
    ...(pseudonym && { payerPseudonym: pseudonym.value }),
    ...(callbackUrl && { callbackUrl }),
    ...(passbackParams && {
      passbackParams: typeof passbackParams === 'string' ? passbackParams : JSON.stringify(passbackParams)
    }),
    // trData always, with an amount: the server validates the currency and the amount on every create
    // (FIValidationService.validateGenerateTransactionRequest; a missing amount is ERR_INVALID_AMOUNT,
    // zero is allowed). It was sent only with an amount, so a create without one lost the currency and
    // answered 400; then without the amount, which answered 400 too. 0.00 is the flexible amount, as
    // the merchant tool sends.
    trData: {
      amount: amount !== undefined && amount !== null && amount !== '' ? decimalString(amount) : '0.00',
      currency,
      ...(reasonL1 && { reasonL1 }),
      ...(reasonL2 && { reasonL2 })
    },
    trOptions: {
      type,
      timeToLive
    },
    ...(qrOptions && { qrOptions }),
    ...(barOptions && { barOptions })
  };

  // Convert to deterministic minimized JSON as required by payware API for SHA-256 calculation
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
    // This ensures the server calculates the same SHA-256 hash
    const response = await axios.post(`${baseUrl}/transactions`, minimizedBodyString, {
      headers,
      // Tell axios to send the string as-is, don't serialize it again
      transformRequest: [(data) => data]
    });

    return {
      success: true,
      transaction: response.data,
      payerPseudonym: pseudonym,
      requestId: response.headers['x-correlation-id'],
      replayed: response.headers?.['idempotent-replayed'] === 'true',
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return apiErrorResult(error);
  }
}

/**
 * Create payment institution transaction tool implementation
 */
export const createPITransactionTool = {
  name: "payware_operations_create_transaction",
  annotations: CREATES,
  description: `Create a new payware transaction as a payment institution. Payment institutions must specify their role and account details.

**Payment Institution Features:**
- **Role**: DST (payee/receiver) or SRC (payer/sender)
- **Account**: the account the money is paid into, required as the payee (DST); as the payer (SRC) leave it out, payware does not keep the payer's account
- **FriendlyName**: Required account holder name. As the payer (SRC) it is the name payware shows the merchant, or the person being paid, as the payer: a non-personal value, such as your institution's own name, is accepted
- **payerPseudonym**: as the payer (SRC), your pseudonymous reference for the customer who pays, from which payware counts the merchant's new and returning customers. The same for the same customer whatever the merchant. The tool sends your \`payerPseudonym\`, or derives one from \`payerReference\` (default: one test payer) with HMAC-SHA-256 keyed with your private key. Not sent as the payee (DST)
- **P2P Support**: Cross-payment institution transactions
- **Flexible Amounts**: Support for amount-flexible transactions

**API Request Structure:**
\`\`\`json
{
  "role": "SRC",
  "friendlyName": "Jane Doe",
  "payerPseudonym": "c2f7e1a94b0d3e86a5f1c7d2e9b4a083",
  "callbackUrl": "https://callback.url",
  "passbackParams": "custom data",
  "trData": {
    "amount": "57.60",
    "currency": "EUR",
    "reasonL1": "Payment reason",
    "reasonL2": "Additional details"
  },
  "trOptions": {
    "type": "QR",
    "timeToLive": 300
  },
  "qrOptions": { ... }
}
\`\`\``,
  inputSchema: {
    type: "object",
    properties: {
      idempotencyKey: {
        type: "string",
        description: "Optional. Sent as the Idempotency-Key header. Use one value per payment (a UUID is typical) and the same value on every retry of it: a retry with the same key and body within 24 hours returns the transaction the first call created instead of a new one, and the result reports replayed: true. The same key with a different body is refused (422 ERR_IDEMPOTENCY_KEY_REUSED); a retry while the first call still runs gets 409 ERR_IDEMPOTENCY_KEY_IN_PROGRESS.",
        pattern: "^[\\x21-\\x7E]{1,255}$"
      },
      role: {
        type: "string",
        enum: ["SRC", "DST"],
        description: "Transaction role - SRC (payer/sender) or DST (payee/receiver)"
      },
      account: {
        type: "string",
        description: "The account the money is paid into. Required when role is DST (payee); leave it out for SRC (payer): payware does not keep the payer's account, and the tool does not send one.",
        maxLength: 36
      },
      friendlyName: {
        type: "string",
        description: "Account holder recognizable name (required). As the payer (SRC), the name payware shows the merchant, or the person being paid, as the payer: a non-personal value, such as your institution's own name, is accepted.",
        maxLength: 100
      },
      // Sent as the payer (SRC) only (kb FI API, Payer pseudonym)
      ...PAYER_PSEUDONYM_PROPERTIES,
      type: {
        type: "string",
        enum: ["PLAIN", "QR", "BARCODE"],
        description: "Transaction type",
        default: "PLAIN"
      },
      amount: {
        type: AMOUNT_TYPE,
        description: "Amount as currency value, best as a decimal string (e.g. \"25.50\" for €25.50). Can be 0 for amount-flexible transactions",
        minimum: 0
      },
      currency: {
        type: "string",
        pattern: "^[A-Z]{3}$",
        description: "Transaction currency (ISO 3-character code)",
        default: "EUR"
      },
      reasonL1: {
        type: "string",
        description: "Transaction grounds description",
        maxLength: 100
      },
      reasonL2: {
        type: "string",
        description: "Transaction grounds description continuation",
        maxLength: 100
      },
      timeToLive: {
        type: "number",
        description: "Time allowed for payment initiation in seconds (60-2592000 for PIs)",
        minimum: 60,
        maximum: 2592000,
        default: 120
      },
      callbackUrl: {
        type: "string",
        description: "HTTPS URL to receive transaction status callbacks",
        format: "uri"
      },
      partnerId: {
        type: "string",
        description: "Partner ID from payware dashboard. Uses PAYWARE_PARTNER_ID env var as default.",
        default: getPartnerIdSafe()
      },
      privateKey: {
        type: "string",
        description: "RSA private key for JWT token creation. Uses environment-specific private key as default."
      },
      passbackParams: {
        type: "string",
        description: "Additional parameters passed back in callbacks (max 200 chars)",
        maxLength: 200
      },
      // QR and barcode options: one definition for every create tool (shared/media-options.js)
      ...QR_OPTION_PROPERTIES,
      ...BARCODE_OPTION_PROPERTIES,
      useSandbox: {
        type: "boolean",
        description: "Use sandbox environment for testing",
        default: true
      }
    },
    required: ["role", "friendlyName", "currency"]
  },

  async handler(args) {
    const {
      role,
      account,
      friendlyName,
      type = 'PLAIN',
      amount,
      currency = 'EUR',
      reasonL1,
      reasonL2,
      callbackUrl,
      timeToLive = 120,
      partnerId = getPartnerIdSafe(),
      privateKey = getPrivateKeySafe(args.useSandbox ?? true),
      passbackParams,
      // QR Options
      qrFormat,
      qrBorder,
      qrErrorCorrection,
      qrScale,
      qrVersion,
      // Barcode Options
      barFormat,
      barModuleWidth,
      barBarHeight,
      barFontSize,
      barHumanReadableLocation,
      payerPseudonym,
      payerReference,
      idempotencyKey,
      useSandbox = true
    } = args;

    if (!role) {
      throw new Error("role is required and must be either 'SRC' (payer) or 'DST' (payee)");
    }

    if (role === 'DST' && !account) {
      throw new Error("account is required when creating as the payee (DST): the account the money is paid into");
    }

    if (!friendlyName) {
      throw new Error("friendlyName is required (account holder recognizable name)");
    }

    if (!partnerId) {
      throw new Error("Partner ID is required. Provide via 'partnerId' parameter or set PAYWARE_PARTNER_ID environment variable.");
    }

    if (!privateKey) {
      throw new Error(`Private key is required. Provide via 'privateKey' parameter or set ${privateKeyVariable(args.useSandbox ?? true)}.`);
    }

    const result = await createPITransaction({
      role,
      account,
      friendlyName,
      type,
      amount,
      currency,
      reasonL1,
      reasonL2,
      callbackUrl,
      timeToLive,
      partnerId,
      privateKey,
      passbackParams,
      // QR Options
      qrFormat,
      qrBorder,
      qrErrorCorrection,
      qrScale,
      qrVersion,
      // Barcode Options
      barFormat,
      barModuleWidth,
      barBarHeight,
      barFontSize,
      barHumanReadableLocation,
      payerPseudonym,
      payerReference,
      idempotencyKey,
      useSandbox
    });

    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

    if (result.success) {
      const roleDescription = role === 'SRC' ? 'Payer (Source)' : 'Payee (Destination)';
      const status = result.transaction.status || 'ACTIVE';
      const statusEmoji = '⏳';

      return {
        content: [{
          type: "text",
          text: `🏦 **Payment Institution Transaction Created**

**Transaction Details:**
- ID: ${result.transaction.transactionId || 'N/A'}
- Role: ${roleDescription} (${role})
- Type: ${type}
- Status: ${statusEmoji} ${status}
${account && role === 'DST' ? `- Account: ${account}` : '- Account: not sent (the payer sends none)'}
- Friendly Name: ${friendlyName}
${role === 'SRC' ? payerPseudonymLine(result.payerPseudonym) : '- Payer pseudonym: not sent (the payee sends none)'}
${amount ? `- Amount: ${amount} ${currency}` : '- Amount: Flexible (0.00)'}
${reasonL1 ? `- Description: ${reasonL1}${reasonL2 ? ` (${reasonL2})` : ''}` : ''}
${callbackUrl ? `- Callback URL: ${callbackUrl}` : ''}
- TTL: ${timeToLive} seconds

**API Response:**
\`\`\`json
${JSON.stringify(result.transaction, null, 2)}
\`\`\`

**API Call Details:**
- Endpoint: POST ${baseUrl}/transactions
- Response Status: Success
- Request ID: ${result.requestId || 'N/A'}
- Timestamp: ${result.timestamp}

**Next Steps:**
1. Save the transaction ID: \`${result.transaction.transactionId || 'N/A'}\`
2. ${role === 'SRC' ? 'Share transaction ID with payee for processing' : 'Wait for payer to process this transaction'}
3. Use \`payware_operations_get_transaction_status\` to check status
4. Monitor callback notifications (if callback URL provided)
5. ${role === 'SRC' ? 'Complete payment through payware interface' : 'Handle incoming payment processing'}`
        }]
      };
    } else {
      return {
        content: [{
          type: "text",
          text: `❌ **Payment Institution Transaction Creation Failed**

**Error Details:**
- Message: ${result.error.message}
- Status: ${result.error.status || 'N/A'}
- Code: ${result.error.code || 'N/A'}

**API Call Details:**
- Endpoint: POST ${baseUrl}/transactions
- Headers: Api-Version=1, Content-Type=application/json

**Full Error Response:**
\`\`\`json
${JSON.stringify(result.error.details || result.error, null, 2)}
\`\`\`

**Timestamp:** ${result.timestamp}

**Troubleshooting:**
1. Verify role is either "SRC" or "DST"
2. Ensure friendlyName is provided, and account as the payee (DST)
3. **ERR_INVALID_PAYER_PSEUDONYM**: as the payer (SRC) a payerPseudonym of 16 to 64 characters of A-Z a-z 0-9 . _ : -, never IBAN-shaped or with @; leave it out and the tool derives one
4. Check JWT token is valid and not expired
5. Verify partner ID and API access for payment institutions
6. Validate currency code (ISO 3-character)
7. Check sandbox API status`
        }]
      };
    }
  }
};