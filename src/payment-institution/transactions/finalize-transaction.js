import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import { getSandboxUrl, getProductionUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable } from '../../config/env.js';
import { apiErrorResult } from '../../shared/api-errors.js';
import { COMMITS } from '../../shared/tool-annotations.js';
import { pathSegment } from '../../shared/path-segment.js';
import { AMOUNT_TYPE, decimalString } from '../../shared/amount.js';

export const FINALIZE_STATUSES = ['EXECUTING', 'CONFIRMED', 'CANCELLED', 'DECLINED', 'FAILED'];
export const TRANSFER_TYPES = ['INSTANT', 'INTERNAL', 'DEFERRED'];
// Only NOT_EXECUTED: no Fee Leg is executed before CONFIRMED, whatever the transfer type (server 2026-11-13), so none
// can have been returned. RETURNED is refused here before the server would refuse it (ERR_INVALID_FEE_LEG_OUTCOME).
export const FEE_LEG_OUTCOMES = ['NOT_EXECUTED'];

const isBlank = value => value === undefined || value === null || value === '';

/**
 * authorisedAt (EXECUTING only, optional): when the payer's strong customer authentication for both transfers
 * succeeded, an ISO 8601 date-time with an offset or Z. The server refuses it with 400 ERR_INVALID_AUTHORISED_AT
 * when it cannot read it, when it is more than 5 seconds after the call reaches payware, or when it is before the
 * processing call; payware measures the time from it to CONFIRMED. The shape is checked here as the server reads it
 * (FIValidationService.parseAuthorisedAt: java.time DateTimeFormatter.ISO_OFFSET_DATE_TIME, after trimming; checked
 * against Java 17 on 2026-11-22): seconds and their fraction (0 to 9 digits) are optional, T and Z in either case, and the offset is Z or +HH, +HH:MM or +HH:MM:SS with
 * colons. The times, which need payware's clock and the processing call, are the server's.
 */
export const AUTHORISED_AT_PATTERN = '^\\s*\\d{4}-\\d{2}-\\d{2}[Tt]\\d{2}:\\d{2}(:\\d{2}(\\.\\d{0,9})?)?([Zz]|[+-]\\d{2}(:\\d{2}(:\\d{2})?)?)\\s*$';
const AUTHORISED_AT = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{0,9}))?)?(?:([Zz])|([+-])(\d{2})(?::(\d{2})(?::(\d{2}))?)?)$/;

/** authorisedAt as epoch milliseconds, or NaN where the server could not read it (strict calendar, offset within 18 hours). */
export function parseAuthorisedAt(value) {
  const m = AUTHORISED_AT.exec(String(value).trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, sec = '0', frac = '', zulu, sign, oh, om = '0', os = '0'] = m;
  const n = Number;
  const daysInMonth = new Date(Date.UTC(n(y), n(mo), 0)).getUTCDate();
  if (n(mo) < 1 || n(mo) > 12 || n(d) < 1 || n(d) > daysInMonth || n(h) > 23 || n(mi) > 59 || n(sec) > 59) return NaN;
  let offsetSeconds = 0;
  if (!zulu) {
    if (n(om) > 59 || n(os) > 59) return NaN;
    offsetSeconds = (n(oh) * 3600 + n(om) * 60 + n(os)) * (sign === '-' ? -1 : 1);
    if (Math.abs(offsetSeconds) > 18 * 3600) return NaN;
  }
  const millis = n((frac + '000').slice(0, 3));
  return Date.UTC(n(y), n(mo) - 1, n(d), n(h), n(mi), n(sec), millis) - offsetSeconds * 1000;
}

export function checkAuthorisedAt(value) {
  const text = String(value);
  if (Number.isNaN(parseAuthorisedAt(text))) {
    throw new Error('authorisedAt must be an ISO 8601 date-time with an offset or Z, e.g. "2026-11-22T10:15:30.120Z" or "2026-11-22T12:15+02:00" (payware refuses one it cannot read with 400 ERR_INVALID_AUTHORISED_AT)');
  }
  return text;
}

/**
 * Refuse a finalize the server would refuse for its shape, before anything is signed or sent.
 *
 * The execution lock (server docs/execution-lock.md, 2026-11-10) splits finalizing in two:
 * EXECUTING immediately before money moves, carrying everything payware checks, then CONFIRMED or
 * FAILED once the Merchant Leg has completed or been rejected. So the amount, fee, currency and
 * transfer type are required at EXECUTING and optional at CONFIRMED, where they must equal the lock.
 * What depends on the lock itself (DEFERRED needs the merchant's opt-in) is the server's to decide:
 * this tool cannot see the lock.
 */
export function checkFinalizeArgs({ transactionId, status, statusMessage, amount, fee, currency, transferType, feeLegOutcome, authorisedAt }) {
  if (!transactionId) {
    throw new Error('Transaction ID is required');
  }

  if (!status || !FINALIZE_STATUSES.includes(status)) {
    throw new Error(`status is required and must be one of: ${FINALIZE_STATUSES.join(', ')}`);
  }

  if (['CANCELLED', 'DECLINED', 'FAILED'].includes(status) && !statusMessage) {
    throw new Error(`statusMessage is required for status: ${status}`);
  }

  if (status === 'EXECUTING') {
    if (isBlank(amount)) {
      throw new Error('amount is required for EXECUTING');
    }
    if (!currency) {
      throw new Error('currency is required for EXECUTING');
    }
    if (isBlank(fee)) {
      throw new Error('fee is required for EXECUTING (use 0 for no fee)');
    }
    if (!transferType) {
      throw new Error('transferType is required for EXECUTING (ERR_MISSING_TRANSFER_TYPE): one of INSTANT, INTERNAL, DEFERRED');
    }
  }

  if (!isBlank(transferType)) {
    if (!TRANSFER_TYPES.includes(transferType)) {
      throw new Error(`transferType must be one of: ${TRANSFER_TYPES.join(', ')} (ERR_INVALID_TRANSFER_TYPE)`);
    }
    if (!['EXECUTING', 'CONFIRMED'].includes(status)) {
      // Stricter than the server, which parses the field on every status and ignores it where it means
      // nothing: a transfer type on a decline is a sign the call is not the one meant.
      throw new Error('transferType is sent with EXECUTING, and optionally repeated with CONFIRMED; not with ' + status + ' (the server would ignore it there)');
    }
  }

  if (!isBlank(feeLegOutcome)) {
    if (!FEE_LEG_OUTCOMES.includes(feeLegOutcome)) {
      throw new Error(`feeLegOutcome must be one of: ${FEE_LEG_OUTCOMES.join(', ')} (ERR_INVALID_FEE_LEG_OUTCOME)`);
    }
    if (status !== 'FAILED') {
      // Stricter than the server, which ignores it on other statuses (FIValidationService parses it on
      // every status): a fee leg outcome on CONFIRMED is a sign the call is not the one meant.
      throw new Error('feeLegOutcome is sent with FAILED only (the server would ignore it on ' + status + ')');
    }
  }

  if (!isBlank(authorisedAt)) {
    if (status !== 'EXECUTING') {
      throw new Error('authorisedAt is sent with EXECUTING only: the moment the payer\'s authentication succeeded, before the lock');
    }
    checkAuthorisedAt(authorisedAt);
  }
}

/**
 * The request body for each status. EXECUTING carries the amount, fee, currency and transfer type;
 * CONFIRMED carries whichever of them the caller repeats (none is needed after the lock); FAILED
 * carries its fee leg outcome when given. CANCELLED and DECLINED carry the status message only. EXECUTING also
 * carries authorisedAt when given.
 */
export function finalizeRequestBody({ status, statusMessage, amount, fee, currency, transferType, feeLegOutcome, authorisedAt }) {
  const carriesExecution = status === 'EXECUTING' || status === 'CONFIRMED';
  return {
    status,
    ...(statusMessage && { statusMessage }),
    ...(carriesExecution && !isBlank(amount) && { amount: decimalString(amount) }),
    ...(carriesExecution && !isBlank(fee) && { fee: decimalString(fee) }),
    ...(carriesExecution && currency && { currency }),
    ...(carriesExecution && transferType && { transferType }),
    ...(status === 'FAILED' && feeLegOutcome && { feeLegOutcome }),
    ...(status === 'EXECUTING' && !isBlank(authorisedAt) && { authorisedAt: String(authorisedAt) })
  };
}

/**
 * Finalize a transaction as a payment institution via payware API: EXECUTING immediately before
 * money moves, then CONFIRMED once the Merchant Leg has completed, or FAILED if it was rejected
 * @param {Object} params - Transaction finalization parameters
 * @returns {Object} Transaction finalization response
 */
export async function finalizeTransaction({
  transactionId,
  status,
  statusMessage,
  amount,
  fee,
  currency,
  transferType,
  feeLegOutcome,
  authorisedAt,
  partnerId,
  privateKey,
  useSandbox = true
}) {
  checkFinalizeArgs({ transactionId, status, statusMessage, amount, fee, currency, transferType, feeLegOutcome, authorisedAt });

  if (!partnerId || !privateKey) {
    throw new Error('Partner ID and private key are required for proper JWT creation');
  }

  const requestBody = finalizeRequestBody({ status, statusMessage, amount, fee, currency, transferType, feeLegOutcome, authorisedAt });

  // Convert to deterministic minimized JSON for SHA-256 calculation
  const minimizedBodyString = createMinimizedJSON(requestBody);

  // Create JWT token with contentSha256 for the request body (PATCH requires contentSha256)
  const tokenData = createJWTToken(partnerId, privateKey, minimizedBodyString);

  // Required headers as per payware API documentation
  const headers = {
    'Authorization': `Bearer ${tokenData.token}`,
    'Content-Type': 'application/json',
    'Api-Version': '1'  // Required: current API version
  };

  try {
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();
    // Send the exact minimized JSON string that was used for SHA-256 calculation
    const response = await axios.patch(`${baseUrl}/transactions/${pathSegment(transactionId, 'transactionId')}`, minimizedBodyString, {
      headers,
      // Tell axios to send the string as-is, don't serialize it again
      transformRequest: [(data) => data]
    });

    return {
      success: true,
      transaction: response.data,
      requestId: response.headers['x-correlation-id'],
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    return apiErrorResult(error);
  }
}

/**
 * What a failed EXECUTING means for the money. A refusal (400, 404, 503) means nothing may move. A
 * 409 means the transaction is already locked or final, so the state has to be read, not assumed.
 * No answer at all means the lock may or may not be in place; the identical EXECUTING is a safe replay.
 */
function lockRefusalNote(error) {
  const httpStatus = error.status;
  // Only payware's own answer is a refusal: a body with an errorCode, or a 4xx. A 502 or 504 from a proxy,
  // or no answer at all, says nothing about the lock, which may have been committed behind it.
  const paywareAnswered = Boolean(error.errorCode) || (httpStatus >= 400 && httpStatus < 500);
  if (!paywareAnswered) {
    return 'No answer from payware itself (no response, or a gateway error without an errorCode), so the lock may or may not be in place. Move no money: repeat the identical EXECUTING, which payware answers without side effects if it was already applied.';
  }
  if (httpStatus === 409) {
    return 'The transaction is already locked with a different body, or already final. Check it with payware_operations_get_transaction_status (pending) or payware_operations_get_transaction_history (final) before moving any money.';
  }
  return 'payware refused the lock, so no money may move: release the reservation.';
}

/** What to do after each accepted status, for the success text. */
function nextStepsFor(status, transferType, statusMessage) {
  switch (status) {
    case 'EXECUTING':
      return `1. 🔒 payware has locked the transaction: it has left the expiry clock and payware will not refuse its CONFIRMED or FAILED for reasons of its own
2. Execute the Merchant Leg now: the \`amount\` of this response, already net of the fee (\`payerAmount\` is the gross), to the payee, the transaction ID as remittance information${transferType === 'DEFERRED' ? `
3. DEFERRED: keep the Fee Amount (\`fee\`) reserved on the payer's account until CONFIRMED, so the payer cannot spend it during the wait` : ''}
${transferType === 'DEFERRED' ? '4' : '3'}. Send CONFIRMED (the status alone is enough) only once the Merchant Leg has completed${transferType === 'INSTANT' ? ' - for INSTANT, on the receiving bank\'s confirmation' : transferType === 'INTERNAL' ? ' - for INTERNAL, once credited' : transferType === 'DEFERRED' ? ' - for DEFERRED, once settled to the merchant\'s account, which can take days' : ''}
${transferType === 'DEFERRED' ? '5' : '4'}. If the Merchant Leg is rejected, send FAILED with a statusMessage and do not execute the Fee Leg${transferType === 'DEFERRED' ? '; release the reserved Fee Amount' : ''}`;
    case 'CONFIRMED':
      return `1. ✅ The Merchant Leg has completed and the transaction is final
2. Execute the Fee Leg now, where \`fee\` is greater than zero (\`fee\`, to \`feeAccount\`, the transaction ID as remittance information)${transferType === 'DEFERRED' ? ', from the Fee Amount you kept reserved' : ''}
3. A later return (recall, PSD2 Article 73/89 refund) is a reversal: tell payware the transaction ID
4. Use \`payware_operations_get_transaction_history\` to retrieve details later`;
    default:
      return `1. ⚠️ Payment not completed due to: ${statusMessage || status}
2. Transaction marked as ${status} in payware system
3. payware calls the callback URL of the payee's side where it has one; your own institution gets no callback for a status it reported`;
  }
}

/**
 * Finalize transaction tool implementation
 */
export const finalizeTransactionTool = {
  name: "payware_operations_finalize_transaction",
  annotations: COMMITS,
  description: `Finalize a transaction as a payment institution. It takes two calls around the money movement: **EXECUTING** immediately before money moves, then **CONFIRMED** once the Merchant Leg has completed, or **FAILED** if it was rejected.

**Order of operations (mandatory):**
1. Process the transaction (\`payware_operations_process_transaction\`), run your checks, take the payer's single approval (SCA) of both transfers and reserve the amount.
2. Immediately before money moves, send **EXECUTING** with \`amount\` (exactly the amount you processed, tip included: any other is 400 ERR_SPECIFYING_AMOUNT_NOT_ALLOWED), \`fee\`, \`currency\` and \`transferType\`. payware checks everything (processed, sent by the payer's institution, currency, amount, the fee echo, fee configuration and exchange rate, the time to live) and, if it accepts, locks the transaction: it leaves the expiry clock, and payware will not refuse it afterwards for reasons of its own. **A refusal means nothing moves**: release the reservation. **No answer means nothing moves either** (a timeout, a broken connection, a 5xx without a refusal code): do not pay, and do not send EXECUTING again in order to pay. Once payware can be reached, send DECLINED with a statusMessage (CANCELLED for a code your institution created); 404 ERR_TRANSACTION_EXPIRED means it is already closed as unpaid, and 409 ERR_ALREADY_PROCESSED means the lock had been accepted: send FAILED with a statusMessage. A 429 was refused before it was read: wait for Retry-After and send EXECUTING again.
3. Execute the Merchant Leg to the payee: the payer amount minus \`fee\`, which is the \`amount\` the EXECUTING response returns (already net; \`payerAmount\` there is the gross).
4. Send **CONFIRMED** only once the Merchant Leg has completed (INSTANT: the receiving bank's confirmation under Article 5a(4)(c) of Regulation (EU) No 260/2012; INTERNAL: credited; DEFERRED: settled to the merchant's account), or **FAILED** if it was rejected. CONFIRMED after EXECUTING may be sent with just the status; an \`amount\`, \`fee\`, \`currency\` or \`transferType\` you repeat must equal the locked value (409 ERR_EXECUTION_MISMATCH).
5. Fee Leg (\`fee\`, to payware's fee account \`feeAccount\` from the process response): after payware has accepted CONFIRMED, for every transfer type. For DEFERRED, keep the Fee Amount reserved on the payer's account from EXECUTING until then; if the Merchant Leg is rejected, release it and send FAILED.

Each transfer goes in full, with the transaction ID as remittance information; nothing is deducted from either. CONFIRMED or FAILED from ACTIVE (no EXECUTING first) is refused with 409 ERR_NOT_EXECUTING.

**Timing:** send EXECUTING within 5 seconds of the payer's approval; a payer waiting at a till should not wait more than 15 seconds for CONFIRMED.

**A lock is a promise to report.** payware never closes a locked transaction itself, because money may have moved. One left in EXECUTING is flagged to payware support after 60 seconds for INSTANT and INTERNAL, and after two TARGET2 business days for DEFERRED, and payware then asks your institution for its outcome.

**Statuses:**
- **EXECUTING**: the lock, sent by the payer's institution after processing (requires amount, fee, currency, transferType). An expired transaction is refused with 404 ERR_TRANSACTION_EXPIRED. Repeating the identical EXECUTING returns 200 with no side effects; that 200 only says the transaction is locked and is not a reason to pay when the first call got no answer. A different one is 409 ERR_EXECUTION_MISMATCH.
- **CONFIRMED**: the Merchant Leg has completed. Accepted at any time after EXECUTING, with no time-to-live check. Send it again until payware accepts it.
- **FAILED**: the Merchant Leg was rejected (requires statusMessage). The Fee Leg is never executed. No fee is earned.
- **DECLINED**: the payer declined, before the lock (requires statusMessage).
- **CANCELLED**: only for a transaction your institution initiated, before the lock (requires statusMessage).
After EXECUTING, DECLINED and CANCELLED are refused with 409 ERR_ALREADY_PROCESSED.

**authorisedAt** (optional, EXECUTING only): when the payer's strong customer authentication for both transfers succeeded, an ISO 8601 date-time with an offset or Z (e.g. 2026-11-22T10:15:30.120Z). payware refuses it with 400 ERR_INVALID_AUTHORISED_AT when it cannot read it, when it is more than 5 seconds after payware receives the call, or when it is more than 5 seconds before the processing call (nothing is locked: send EXECUTING again with a correct one, or without it). payware uses it to measure the time from the payer's authorisation to CONFIRMED.

**transferType:** INSTANT (an instant credit transfer), INTERNAL (the payee's account is with your institution) or DEFERRED (a credit transfer that settles later, which can take days). DEFERRED only for a transaction whose process response carries \`deferredAllowed: true\`; otherwise 400 ERR_DEFERRED_TRANSFER_NOT_ALLOWED.

**fee**: the amount of the Fee Leg, payware's fee plus VAT where it applies (\`feeVat\` in the process response shows the VAT part). payware calculates it, the institution transfers it in full to payware's fee account. Echo the \`fee\` from the process response verbatim - do not recompute it from \`feeFixed\`/\`feeRate\` and do not re-round it, or the call is rejected with ERR_FEE_MISMATCH. Currency must match the processing currency of the transaction.

**API Request Structure:**
\`\`\`json
{
  "status": "EXECUTING",
  "amount": "112.00",
  "currency": "EUR",
  "fee": "1.34",
  "transferType": "INSTANT",
  "authorisedAt": "2026-11-22T10:15:30.120Z"
}
\`\`\`
then, once the Merchant Leg has completed:
\`\`\`json
{
  "status": "CONFIRMED"
}
\`\`\``,
  inputSchema: {
    type: "object",
    properties: {
      transactionId: {
        type: "string",
        description: "The pw transaction id. After processing a product, placement, soundbite or POI id, it is the transactionId of the process response: payware looks the id up as given, so a pr, pl, ps or pi id is not found. Up to 32 characters.",
        pattern: "^pw[0-9A-Za-z]{8,30}$"
      },
      status: {
        type: "string",
        enum: FINALIZE_STATUSES,
        description: "EXECUTING immediately before money moves (payware checks everything and locks; a refusal means nothing moves). CONFIRMED only once the Merchant Leg has completed, or FAILED if it was rejected - both only after EXECUTING, otherwise 409 ERR_NOT_EXECUTING. DECLINED (the payer declined) or CANCELLED (a transaction your institution initiated) before the lock."
      },
      statusMessage: {
        type: "string",
        description: "Transaction failure/cancellation reason (required for CANCELLED, DECLINED, FAILED)",
        maxLength: 100
      },
      amount: {
        type: AMOUNT_TYPE,
        description: "The payer amount, exactly the value sent at the process step (tip included): EXECUTING with any other amount is refused with 400 ERR_SPECIFYING_AMOUNT_NOT_ALLOWED, so the payer pays what they approved and a payment's lines and tip add up to it. Required for EXECUTING. Optional for CONFIRMED, where it must equal the locked value (409 ERR_EXECUTION_MISMATCH).",
        exclusiveMinimum: 0
      },
      fee: {
        type: AMOUNT_TYPE,
        description: "The amount of the Fee Leg: payware's fee plus VAT where it applies. Echo back the `fee` value from the process/get response EXACTLY - payware calculates it and the institution transfers it in full to payware's fee account. Do not recompute it from feeFixed/feeRate and do not re-round it; it already carries the currency's smallest payable unit (2 decimals for EUR/USD, 0 for JPY, 3 for KWD). A recomputed value is rejected with ERR_FEE_MISMATCH. Required for EXECUTING; use 0 when no fee applies. Optional for CONFIRMED, where it must equal the locked value.",
        minimum: 0
      },
      currency: {
        type: "string",
        pattern: "^[A-Z]{3}$",
        description: "Transaction currency, which must match the processing currency. Required for EXECUTING; optional for CONFIRMED, where it must equal the locked value."
      },
      transferType: {
        type: "string",
        enum: TRANSFER_TYPES,
        description: "How the Merchant Leg moves. Required with EXECUTING (400 ERR_MISSING_TRANSFER_TYPE). INSTANT: an instant credit transfer, complete on the receiving bank's confirmation. INTERNAL: the payee's account is with your institution, complete when credited. DEFERRED: a credit transfer that settles later, which can take days; allowed only when the process response carries deferredAllowed: true, otherwise 400 ERR_DEFERRED_TRANSFER_NOT_ALLOWED. The Fee Leg goes after CONFIRMED for every transfer type; with DEFERRED keep the Fee Amount reserved on the payer's account from EXECUTING until then. Optional with CONFIRMED, where it must equal the locked value."
      },
      feeLegOutcome: {
        type: "string",
        enum: FEE_LEG_OUTCOMES,
        description: "With FAILED only, and optional: NOT_EXECUTED, the only value accepted, because no Fee Leg is executed before CONFIRMED whatever the transfer type. Anything else is 400 ERR_INVALID_FEE_LEG_OUTCOME."
      },
      authorisedAt: {
        type: "string",
        description: "With EXECUTING only, and optional: when the payer's strong customer authentication for both transfers succeeded, an ISO 8601 date-time with seconds and an offset or Z, e.g. 2026-11-22T10:15:30.120Z. payware refuses it with 400 ERR_INVALID_AUTHORISED_AT when it cannot read it, when it is more than 5 seconds after payware receives the call, or when it is more than 5 seconds before the processing call; nothing is locked then. payware uses it to measure the time from the payer's authorisation to CONFIRMED.",
        pattern: AUTHORISED_AT_PATTERN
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
      useSandbox: {
        type: "boolean",
        description: "Use sandbox environment for testing",
        default: true
      }
    },
    required: ["transactionId", "status"]
  },

  async handler(args) {
    const {
      transactionId,
      status,
      statusMessage,
      amount,
      fee,
      currency,
      transferType,
      feeLegOutcome,
      authorisedAt,
      partnerId = getPartnerIdSafe(),
      privateKey = getPrivateKeySafe(args.useSandbox ?? true),
      useSandbox = true
    } = args;

    // The same checks finalizeTransaction runs, here so that a bad status fails before the
    // credential checks below.
    checkFinalizeArgs({ transactionId, status, statusMessage, amount, fee, currency, transferType, feeLegOutcome, authorisedAt });

    if (!partnerId) {
      throw new Error("Partner ID is required. Provide via 'partnerId' parameter or set PAYWARE_PARTNER_ID environment variable.");
    }

    if (!privateKey) {
      throw new Error(`Private key is required. Provide via 'privateKey' parameter or set ${privateKeyVariable(args.useSandbox ?? true)}.`);
    }

    const result = await finalizeTransaction({
      transactionId,
      status,
      statusMessage,
      amount,
      fee,
      currency,
      transferType,
      feeLegOutcome,
      authorisedAt,
      partnerId,
      privateKey,
      useSandbox
    });
    // The success text quotes the endpoint. The helper above keeps its own baseUrl, so it needs one here.
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

    if (result.success) {
      const statusEmojis = {
        EXECUTING: '🔒',
        CONFIRMED: '✅',
        CANCELLED: '🚫',
        DECLINED: '❌',
        FAILED: '💥'
      };

      const statusEmoji = statusEmojis[status] || '📄';
      // The response names the locked transfer type; a CONFIRMED sent with the status alone does not.
      const lockedTransferType = result.transaction?.transferType || transferType;
      const shownFee = result.transaction?.fee ?? fee;
      const shownCurrency = result.transaction?.currency ?? currency ?? '';

      return {
        content: [{
          type: "text",
          text: `${statusEmoji} **${status === 'EXECUTING' ? 'Transaction Locked for Execution' : 'Transaction Finalized Successfully'}**

**Transaction ID:** ${transactionId}
**Status:** ${status}

**Details:**
${statusMessage ? `- Status Message: ${statusMessage}` : ''}
${amount ? `- Amount: ${amount} ${currency || ''}` : ''}
${shownFee !== undefined && shownFee !== null ? `- Fee Leg: ${shownFee} ${shownCurrency}${result.transaction?.feeVat !== undefined ? ` (VAT included: ${result.transaction.feeVat})` : ''}` : ''}
${lockedTransferType ? `- Transfer Type: ${lockedTransferType}` : ''}
${feeLegOutcome ? `- Fee Leg Outcome: ${feeLegOutcome}` : ''}
${authorisedAt && status === 'EXECUTING' ? `- Authorised At: ${authorisedAt}` : ''}
${result.transaction?.paymentMethod ? `- Payment Method: ${result.transaction.paymentMethod}` : ''}

**Transaction Response:**
\`\`\`json
${JSON.stringify(result.transaction, null, 2)}
\`\`\`

**API Call Details:**
- Endpoint: PATCH ${baseUrl}/transactions/${transactionId}
- Request ID: ${result.requestId || 'N/A'}
- Timestamp: ${result.timestamp}

**Callbacks:**
${status === 'EXECUTING'
  ? '- None: EXECUTING sends no callback. The merchant still sees the transaction as ACTIVE'
  : `- **TRANSACTION_FINALIZED** callback sent to all parties
- Transaction moved to historical records
- Final status permanently recorded`}

**Next Steps:**
${nextStepsFor(status, lockedTransferType, statusMessage)}

**⚠️ Important:**
${status === 'EXECUTING'
  ? `- The lock is not final: send CONFIRMED once the Merchant Leg has completed, or FAILED if it was rejected
- payware never closes a lock itself. Still EXECUTING after 60 seconds (INSTANT, INTERNAL) or two TARGET2 business days (DEFERRED), it is flagged to payware support, who will ask you for the outcome
- DECLINED and CANCELLED are no longer accepted (409 ERR_ALREADY_PROCESSED)`
  : `- Transaction finalization is **permanent** and cannot be reversed
- This transaction is now complete in the payware system`}`
        }]
      };
    } else {
      return {
        content: [{
          type: "text",
          text: `❌ **Transaction Finalization Failed**

**Transaction ID:** ${transactionId}
**Attempted Status:** ${status}
${status === 'EXECUTING' ? `\n**${lockRefusalNote(result.error)}**\n` : ''}
**Error Details:**
- Message: ${result.error.message}
- Status: ${result.error.status || 'N/A'}
- Code: ${result.error.code || 'N/A'}

**Full Error Response:**
\`\`\`json
${JSON.stringify(result.error.details || result.error, null, 2)}
\`\`\`

**Timestamp:** ${result.timestamp}

**Common Finalization Issues:**
1. **ERR_MISSING_TRANSACTION**: Transaction ID not found. **ERR_TRANSACTION_EXPIRED** (also 404): the time to live ran out before EXECUTING arrived, and the transaction is closed as unpaid
2. **ERR_TRANSACTION_NOT_PROCESSED**: Transaction hasn't been processed yet
3. **ERR_NOT_EXECUTING** (409): CONFIRMED or FAILED sent while the transaction is still ACTIVE - send EXECUTING first, before any money moves
4. **ERR_EXECUTION_MISMATCH** (409): a repeated EXECUTING with a different body, or a CONFIRMED whose amount, fee, currency or transferType differs from the lock. **ERR_SPECIFYING_AMOUNT_NOT_ALLOWED** (400): EXECUTING with another amount than the one processed (send exactly the processed amount)
5. **ERR_ALREADY_PROCESSED** (409): already final, or DECLINED/CANCELLED after EXECUTING. **ERR_PAYEE_UNAVAILABLE** (409): EXECUTING refused because the merchant being paid, or its account, can no longer accept payments; nothing is locked and no money may move
6. **ERR_MISSING_TRANSFER_TYPE** / **ERR_INVALID_TRANSFER_TYPE**: EXECUTING needs transferType INSTANT, INTERNAL or DEFERRED
7. **ERR_DEFERRED_TRANSFER_NOT_ALLOWED**: DEFERRED on a transaction without deferredAllowed: true
8. **ERR_INVALID_FEE_LEG_OUTCOME**: a feeLegOutcome other than NOT_EXECUTED (no Fee Leg is executed before CONFIRMED, so none can have been returned). **ERR_INVALID_AUTHORISED_AT**: authorisedAt unreadable, more than 5 seconds after payware received the call, or more than 5 seconds before the processing call; nothing is locked, so send EXECUTING again with a correct authorisedAt or without one
9. **ERR_FEE_MISMATCH**: the fee was recomputed or re-rounded instead of echoed from the process response
10. **ERR_FEE_CONFIGURATION_UNAVAILABLE** (503): payware could not check the fee; nothing is locked and no money may move, and EXECUTING may be sent again later
11. **ERR_INVALID_STATUS**, **ERR_MISSING_STATUS_MESSAGE**, **ERR_SPECIFYING_CURRENCY_NOT_ALLOWED**, **ERR_INVALID_AMOUNT**, **ERR_INVALID_AMOUNT_FEE**, **ERR_UNAUTHORIZED_OPERATION**
12. **ERR_DISABLED_ACCOUNT** (401): the institution is switched off and EXECUTING is refused; CONFIRMED and FAILED for a payment already locked are still accepted
13. **ERR_CONCURRENT_MODIFICATION** (409): another call changed the transaction at the same moment; read it and send EXECUTING again if it is still open

**Troubleshooting:**
1. Verify transaction ID is correct: the pw id (up to 32 characters); this endpoint looks the id up as given, so a pr, pl, ps or pi id is not found: use the transactionId of the process response
2. Ensure transaction has been processed first
3. Send EXECUTING (amount, fee, currency, transferType) before any money moves, then CONFIRMED or FAILED
4. Provide statusMessage for CANCELLED, DECLINED and FAILED
5. Verify you are authorized to finalize this transaction: after a lock only the payer's institution may complete it
6. Ensure currency matches the original transaction currency`
        }]
      };
    }
  }
};
