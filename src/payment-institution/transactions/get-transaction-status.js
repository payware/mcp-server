import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { getSandboxUrl, getProductionUrl, getPartnerIdSafe, getPrivateKeySafe, privateKeyVariable } from '../../config/env.js';
import { apiErrorResult, productsAtFault } from '../../shared/api-errors.js';
import { READS } from '../../shared/tool-annotations.js';
import { pathSegment } from '../../shared/path-segment.js';

/**
 * Get transaction status via payware API (active transactions)
 * @param {Object} params - Transaction status parameters
 * @returns {Object} Transaction status response
 */
export async function getPITransactionStatus({
  transactionId,
  deliveryCountry,
  quantity,
  partnerId,
  privateKey,
  useSandbox = true
}) {
  if (!transactionId) {
    throw new Error('Transaction ID is required');
  }

  if (!partnerId || !privateKey) {
    throw new Error('Partner ID and private key are required for proper JWT creation');
  }

  // Create JWT token for GET request (no contentSha256 needed for GET)
  const tokenData = createJWTToken(partnerId, privateKey, null);

  // Required headers as per payware API documentation
  const headers = {
    'Authorization': `Bearer ${tokenData.token}`,
    'Content-Type': 'application/json',
    'Api-Version': '1'  // Required: current API version
  };

  try {
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();
    const response = await axios.get(`${baseUrl}/transactions/${pathSegment(transactionId, 'transactionId')}`, {
      headers,
      // Offer reads only (pr, pl, ps): the country the delivery is priced for and the quantity of the
      // lines. Left out when not given, so a plain read is the request it always was.
      ...((deliveryCountry || quantity !== undefined) && {
        params: {
          ...(deliveryCountry && { deliveryCountry }),
          ...(quantity !== undefined && { quantity })
        }
      })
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
 * Get payment institution transaction status tool implementation
 */
export const getPITransactionStatusTool = {
  name: "payware_operations_get_transaction_status",
  annotations: READS,
  description: `Get the current status of a pending payware transaction as a financial institution: ACTIVE, or EXECUTING once your institution has locked it.

**Use Cases:**
- Check transaction status and details
- Monitor transaction progress
- Get participant information (payee account, friendly names, BICs)
- Check remaining time to live
- Fetch what to display to the payer for a product-originated transaction
- Read a purchase session (a \`pa\` id, prepared by a buyer's agent or created by your institution): its lines, delivery and total

**Response includes:**
- Transaction ID and type
- Payee account, friendly names and BICs (payware does not keep the payer's account)
- Transaction amount and currency
- Reason lines and creation timestamp
- Remaining time to live
- Current transaction state: ACTIVE, or EXECUTING after your institution's EXECUTING finalize
- \`deferredAllowed: true\` when the merchant opted this transaction in to a deferred Merchant Leg (absent otherwise); only then may EXECUTING carry \`transferType: DEFERRED\`
- \`product\` - payer-facing presentation, for product-originated transactions only (see below)

🔒 **EXECUTING.** Only the payer's institution sees this status, between its EXECUTING finalize (the lock, sent immediately before money moves) and its CONFIRMED or FAILED. A locked transaction has left the expiry clock: it does not expire, and payware accepts its CONFIRMED (once the Merchant Leg has completed) or FAILED at any time. A merchant or ISV reading it sees ACTIVE, and no callback is sent until it is final.

🛍️ **The nested \`product\` object.** Since 2026-07-22 the presentation fields are grouped under
\`product\` rather than sitting flat on the response - the old top-level \`imageUrl\` is gone.
Discriminate a product-originated transaction by the **presence of the object**, not by probing
individual fields. It carries: \`productId\`, \`type\`, \`name\`, \`shortDescription\`, \`longDescription\`,
\`imageUrl\`, \`imageDigest\`, \`imageContentType\`, \`imageBytes\`, \`termsUrl\`, \`termsText\`,
\`regularPrice\`, \`shippable\`, \`quickPay\`, \`shopName\`, \`sku\`, \`upc\` (the merchant's own
references, present only when the merchant filled them in), \`basketKey\`. Absent properties are omitted.

🧺 **\`product.basketKey\`: which products can be paid together** (pr, pl and ps reads, and the soundbite answer). Products with the same key can share a basket, that is one purchase session your institution creates with \`payware_fi_create_purchase_session\`. **A product without a key cannot go in any basket**: pay it alone. The key is opaque: compare it, never parse it.

Four rules a payer-facing app must follow:

1. **Verify \`imageDigest\` before rendering.** It is the SHA-256 payware pinned for the image at
   \`imageUrl\`. Fetch the image, check its bytes against this digest, and fall back to a neutral
   placeholder on mismatch. Rendering an unverified image to a payer is how a compromised merchant
   image host puts arbitrary content on a payment confirmation screen. \`imageContentType\` and
   \`imageBytes\` are what payware observed on fetch - use them to reject a surprise.
2. **\`amount\` and \`currency\` at the top level are authoritative** - they are what the payer pays.
   The \`product\` object does not repeat them. \`regularPrice\` is the pre-discount list price and is
   present **only when it is higher than \`amount\`**, i.e. when there is a genuine saving to show; it
   is omitted otherwise, precisely so no misleading comparison can be displayed.
3. **\`quickPay\` is advisory.** When true, the app may skip the product detail screen and go straight
   to payment confirmation - but only if it still shows the payee name, amount and currency, and
   still gives the payer access to the terms in full before they authorise.
4. **A missing field is usually a plan boundary, not an error.** \`imageUrl\` and \`termsUrl\` are
   Standard and above; \`termsText\` and the descriptions are universal.

🧾 **Lines, total and delivery (\`items\`, \`total\`, \`delivery\`).** When the payment has lines (a product read with a quantity, a purchase session, a merchant payment created with \`items\`) the response also carries:
- \`items\`: each line has \`type\` (ITEM, SHIPPING, DISCOUNT, TAX or SURCHARGE), \`name\`, \`amount\` (negative only on a DISCOUNT) and, as they apply, \`productId\`, \`quantity\` (1-99), \`unitPrice\`, \`country\` (SHIPPING) and, for catalogue lines of a product read, the image and terms fields and \`shippable\`. A delivery payware priced is the SHIPPING line named "Delivery" with \`country\` set; the amount may be 0.00. **Translate lines by \`type\`, never by \`name\`.**
- \`total\`: the sum of the lines, which is what the payer pays before any tip of theirs. For a \`pr\`, \`pl\` or \`ps\` read, \`amount\` stays the unit sale price: **show and send \`total\`**.

💁 **Tips: one rule for every payment (\`tipsAllowed\`, \`tip\`).** Every payment that asks an amount, with lines or without, is paid **exactly** the amount it asks (\`amount\` on a \`pw\` or a \`pi\`, which on a \`pw\` with lines equals \`total\` plus the merchant's own \`tip\` when it carries one; \`total\` on an offer or a \`pa\`): more without a tip is 409 \`ERR_AMOUNT_NOT_TOTAL\`, less 400 \`ERR_INVALID_AMOUNT\`. There is no paying more without a tip.
- \`tipsAllowed: true\` (absent otherwise): the payer may add a tip, because the merchant allows tips for the shop, the payment asks a fixed amount above 0, carries no tip yet and nobody has processed it. On a \`pw\` with or without lines, on an offer read (\`pr\`, \`pl\`, \`ps\`, with or without \`quantity\`), on a \`pa\` and on a \`pi\`. Offer a tip row, send it as \`tip\` (\`trData.tip\`, at most the amount asked) with \`amount\` = the amount asked + tip. Never on P2P or a payer-set amount (a 0.00 product).
- \`tip\` (absent otherwise): a tip already on the payment, recorded on it and never a line. Before processing it is the **merchant's own** (a till that asked the payer first): it is inside \`amount\`, so show it as a fixed tip row, pay exactly \`amount\` and offer no second tip (a tip of yours is 409 \`ERR_TIPS_NOT_ALLOWED\`). After processing it may be your payer's. \`tipEnteredBy\` comes with it: \`MERCHANT\` or \`PAYER\`. \`items\` and \`total\` stay what was sold either way.
- \`delivery\`, for shippable products: \`country\` and \`countryServed\` (present when a country is known), and \`countries\`, every country the shop serves with its delivery amount for these lines (absent when the shop has no table: any country, no delivery charge). \`countryServed: false\` means processing for that country is refused with 409 \`ERR_DELIVERY_COUNTRY_NOT_SERVED\`.
- A product priced 0.00 (the payer sets the amount) carries no \`items\` or \`total\`. When it is shippable, \`delivery.countries\` lists the countries served **without amounts** (payware adds no delivery amount to it), with \`countryServed\` for the \`deliveryCountry\` you sent: an unserved country is 409 \`ERR_DELIVERY_COUNTRY_NOT_SERVED\` at processing, so check it before the payer types the amount.
- \`deliveryDetails: true\` (pr, pl and ps reads; absent otherwise): payware's page at the product's link can take the payer's quantity and delivery address (shippable on a paid plan, priced above 0.00, sessions switched on), the same flag the public lookup carries. **A bank that cannot capture an address opens \`https://{link host}/{id}?delivery\` only when this is true**; without it the page has no such form and the payer would come back with nothing.
- \`priceValidUntil\` (pr, pl and ps reads; Unix time in milliseconds): when the product's price may next change by schedule. Read the offer again at that moment: processing with the earlier amount is then refused with 409 \`ERR_AMOUNT_NOT_TOTAL\`. Absent when no change is planned; the merchant can still edit the price at any time.
- Lines are stored with the payment only when you process with \`quantity\` (or pay a \`pa\`, or a merchant created the payment with lines); such a payment is paid exactly its \`total\`, or \`total\` + tip where \`tipsAllowed\` is true. Processed without \`quantity\`, no lines are stored and the payment is paid exactly the sale price, or the price + tip where \`tipsAllowed\` is true.

**Optional \`deliveryCountry\` and \`quantity\`** (pr, pl and ps reads; \`deliveryCountry\` also for a pa): the ISO alpha-2 country the delivery is priced for (else 400 \`ERR_INVALID_DELIVERY_COUNTRY\`) and the quantity, 1-99, default 1 (else 400 \`ERR_INVALID_QUANTITY\`). A read with them records the product view once, as any first read does; to **re-read the price** after the payer picks a country or a quantity, use \`payware_fi_quote\`, which has no side effects.

🤖 **\`pa\`: a purchase session.** A basket: an AI agent builds one on a payware link and hands the payer a link with a \`pa\` id, or your institution creates one from products collected in its app (\`payware_fi_create_purchase_session\`). Read it here like any other id. **A session an institution created is read, quoted and paid by that institution only**: for anyone else it does not exist (404 \`ERR_SESSION_NOT_FOUND\`). It holds no address, and payware's page does not open it: send \`deliveryAddress\` when you process a shippable one. \`transactionId\` is the \`pa\`, \`transactionType\` is SHIPPABLE when any line is, \`amount\` equals \`total\`, \`reasonL1\` is "company - shop", \`reasonL2\` a summary such as "Vase (+1)" (once the payer has confirmed their own address on payware's page it ends with the destination, such as "Vase (+1) - to 1000 Sofia, BG": show it before the payer approves), and \`timeToLive\` the smallest of its products'. There is no \`product\` block; the lines carry what to show. \`delivery.address\` is present when the session holds one (the agent's, or one the payer entered on payware's page), and only authenticated institutions ever read it: never a merchant before payment, never the public. **A session that holds an address is priced for that address's country**, whatever \`deliveryCountry\` says; \`deliveryCountry\` prices a session without one. If your payer delivers elsewhere, re-price with \`payware_fi_quote\` for that country and pay that total: a different country is re-priced, never refused for its price, whoever entered the session's address (only a country the shop does not serve is refused). \`delivery.addressVersion\` comes with \`delivery.address\`: when you process without your own address, send it back as \`deliveryAddressVersion\` (a missing or older one is 409 \`ERR_SESSION_ADDRESS_CHANGED\`: the address was changed on payware's page after your read). \`delivery.addressConfirmed: true\` means the payer confirmed the address on payware's page, where they may also replace an agent's address with their own; only an address the payer entered there stands in for yours when you process without one, an agent's address never does. A bank that cannot capture addresses opens \`https://{link host}/{pa}?delivery\` for an agent's shippable session without a confirmed address: the payer enters and confirms their own there and returns with the same \`pa\`. **Routing rule:** a \`product\` object, or \`items\` whose lines carry a \`productId\`, means a product review screen. Errors: 404 \`ERR_SESSION_NOT_FOUND\` or \`ERR_SESSION_EXPIRED\`, 409 \`ERR_SESSION_COMPLETED\` (already paid) or \`ERR_SESSION_ITEM_UNAVAILABLE\` (a product went off sale; for a session your institution created, also when a product moved to another shop or currency, became payer-priced (0.00), or is shippable on a plan without delivery, and \`products\` in the error names it). Process it with \`payware_operations_process_transaction\` (amount = \`total\`).

For a \`pr\`, \`pl\` or \`ps\` identifier the values are resolved live (product -> shop -> merchant fallback, then
plan gating); for the resulting \`pw\` transaction they are the snapshot frozen at creation, so what
you get always reflects what the payer could have been shown at scan time.

💰 **Amounts follow the currency.** \`amount\`, \`fee\`, \`feeVat\`, \`payerAmount\` and \`payeeAmount\` are
decimal strings at the smallest unit their own currency can be paid in - not always two decimals. \`fee\` is
the Fee Leg: payware's fee plus VAT where it applies (\`feeVat\` states the VAT). The payer approves one
payment with two payees, the merchant's net amount and the Fee Leg to \`feeAccount\` (payware's account with
your institution, \`account\` in your institution's format). \`fee\` is **the value to echo back unchanged at
finalize**; \`feeFixed\` and \`feeRate\` are informational, and recomputing the fee from them is rejected
with ERR_FEE_MISMATCH.

**Note:** This endpoint only returns pending transactions (ACTIVE or EXECUTING); once final it answers 404 ERR_MISSING_TRANSACTION. Use \`payware_operations_get_transaction_history\` for completed/expired transactions.`,
  inputSchema: {
    type: "object",
    properties: {
      transactionId: {
        type: "string",
        description: "The id to look up: 'pw' (a transaction), 'pr' (product), 'pl' (placement: pays as its product, and the payment is attributed to the placement), 'ps' (soundbite), 'pi' (a POI: its pending price as transaction data) or 'pa' (a purchase session, an agent's or your own: its lines and total). Up to 32 characters (identifiers may grow beyond today's 10).",
        pattern: "^(pw|pr|pl|ps|pi|pa)[0-9A-Za-z]{8,30}$"
      },
      deliveryCountry: {
        type: "string",
        description: "pr, pl and ps reads, and a pa without an address: ISO 3166-1 alpha-2 code, e.g. BG, of the country the delivery is priced for (a pa that holds an address is priced for that address's country; use payware_fi_quote for another). Adds the SHIPPING line to items when the product is shippable and the country is served; the delivery block says whether it is served. Else 400 ERR_INVALID_DELIVERY_COUNTRY.",
        pattern: "^[A-Za-z]{2}$"
      },
      quantity: {
        type: "integer",
        description: "pr, pl and ps reads only: how many units the lines are built for, 1-99, default 1. items and total follow it; amount stays the unit price. Else 400 ERR_INVALID_QUANTITY.",
        minimum: 1,
        maximum: 99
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
    required: ["transactionId"]
  },

  async handler(args) {
    const {
      transactionId,
      deliveryCountry,
      quantity,
      partnerId = getPartnerIdSafe(),
      privateKey = getPrivateKeySafe(args.useSandbox ?? true),
      useSandbox = true
    } = args;

    if (!transactionId) {
      throw new Error("Transaction ID is required");
    }

    if (!partnerId) {
      throw new Error("Partner ID is required. Provide via 'partnerId' parameter or set PAYWARE_PARTNER_ID environment variable.");
    }

    if (!privateKey) {
      throw new Error(`Private key is required. Provide via 'privateKey' parameter or set ${privateKeyVariable(args.useSandbox ?? true)}.`);
    }

    const result = await getPITransactionStatus({
      transactionId,
      deliveryCountry,
      quantity,
      partnerId,
      privateKey,
      useSandbox
    });
    // The success text quotes the endpoint. The helper above keeps its own baseUrl, so it needs one here.
    const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

    if (result.success) {
      const tx = result.transaction;
      const createdDate = tx.created ? new Date(tx.created).toISOString() : 'N/A';
      // EXECUTING reaches only the payer's institution; everything else pending reads ACTIVE.
      const locked = tx.status === 'EXECUTING';

      // Transaction type display
      const typeDisplay = tx.transactionType || 'DEFAULT';
      const initiatorDisplay = tx.initiatedBy || 'UNKNOWN';

      return {
        content: [{
          type: "text",
          text: `📊 **Payment Institution Transaction Status**

**Transaction Information:**
- ID: ${tx.transactionId || transactionId}
- Type: ${typeDisplay}
- Initiated By: ${initiatorDisplay}
- Status: ${locked ? '🔒 EXECUTING' : '⏳ ACTIVE'}
- Created: ${createdDate}
- Remaining TTL: ${locked ? 'not running (locked)' : `${tx.timeToLive || 'N/A'} seconds`}
${tx.transferType ? `- Transfer Type: ${tx.transferType}\n` : ''}${tx.deferredAllowed === true ? '- Deferred Merchant Leg allowed: yes (transferType DEFERRED may be sent at EXECUTING)\n' : ''}
**Transaction Details:**
- Amount: ${tx.amount || 'N/A'} ${tx.currency || 'N/A'}
${tx.total !== undefined ? `- Total (what the payer pays, the sum of the lines): ${tx.total} ${tx.currency || ''}\n` : ''}${tx.tip !== undefined && tx.tip !== null ? `- Tip: ${tx.tip} ${tx.currency || ''} (on the payment, inside the amount; offer no second tip)${tx.tipEnteredBy ? `, entered by ${tx.tipEnteredBy}` : ''}\n` : ''}${tx.tipsAllowed === true ? `- Tips allowed: yes (send tip with amount = the amount asked + tip; payware records it on the payment)\n` : ''}${Array.isArray(tx.items) && tx.items.length > 0 ? `- Lines: ${tx.items.map(i => `${i.type} ${i.name}${i.quantity ? ` x${i.quantity}` : ''} ${i.amount}`).join('; ')}\n` : ''}${tx.paymentMethod ? `- Payment Method: ${tx.paymentMethod}\n` : ''}- Reason L1: ${tx.reasonL1 || 'N/A'}
${tx.reasonL2 ? `- Reason L2: ${tx.reasonL2}` : ''}
${tx.fee !== undefined && tx.fee !== null ? `
**Fee Leg:**
- Amount: ${tx.fee} ${tx.currency || ''} (VAT included: ${tx.feeVat ?? '0'})
- To: ${tx.feeAccount ? `${tx.feeAccount.account}, ${tx.feeAccount.name}${tx.feeAccount.bic ? `, ${tx.feeAccount.bic}` : ''}` : (Number(tx.fee) > 0 ? 'no fee account configured for your institution' : 'no Fee Leg')}
` : ''}
**Payee Information:**
- Account: ${tx.payeeAccount || 'N/A'}
- Friendly Name: ${tx.payeeFriendlyName || 'N/A'}
- Registered Name: ${tx.payeeRegisteredName || 'N/A'}
${tx.payeeRegisteredId ? `- Registered ID: ${tx.payeeRegisteredId}\n` : ''}${tx.payeeVatId ? `- VAT ID: ${tx.payeeVatId}\n` : ''}- BIC: ${tx.payeeBIC || 'N/A'}

**Payer Information:**
- Friendly Name: ${tx.payerFriendlyName || 'N/A'}
- BIC: ${tx.payerBIC || 'N/A'}

**Full API Response:**
\`\`\`json
${JSON.stringify(result.transaction, null, 2)}
\`\`\`

**API Call Details:**
- Endpoint: GET ${baseUrl}/transactions/${transactionId}${deliveryCountry || quantity !== undefined ? `?${[deliveryCountry && `deliveryCountry=${deliveryCountry}`, quantity !== undefined && `quantity=${quantity}`].filter(Boolean).join('&')}` : ''}
- Request ID: ${result.requestId || 'N/A'}
- Timestamp: ${result.timestamp}

**Next Steps:**
${locked
  ? `1. The lock is yours: complete the Merchant Leg
2. Use \`payware_operations_finalize_transaction\` with CONFIRMED (the status alone is enough) once it has completed, or FAILED if it was rejected`
  : `1. Process it if your institution has not yet
2. ${tx.timeToLive && parseInt(tx.timeToLive) < 60 ? '⚠️ Transaction expires soon!' : 'Monitor remaining TTL'}
3. Use \`payware_operations_process_transaction\` if you need to process this transaction
4. Use \`payware_operations_finalize_transaction\` with EXECUTING immediately before money moves, then CONFIRMED once the Merchant Leg has completed (or DECLINED if the payer declines before the lock)`}

**⚠️ Transaction State:**
${locked
  ? `- **Locked** for execution by the payer's institution
- It does not expire; DECLINED and CANCELLED are no longer accepted
- The merchant sees it as ACTIVE until CONFIRMED or FAILED`
  : `- This is an **active** transaction
- Participants can still interact with it
- Will expire in ${tx.timeToLive || 'unknown'} seconds unless your institution's EXECUTING is accepted first`}`
        }]
      };
    } else {
      return {
        content: [{
          type: "text",
          text: `❌ **Transaction Status Check Failed**

**Transaction ID:** ${transactionId}

**Error Details:**
- Message: ${result.error.message}
- Status: ${result.error.status || 'N/A'}
- Code: ${result.error.code || 'N/A'}
${productsAtFault(result.error)}
**Full Error Response:**
\`\`\`json
${JSON.stringify(result.error.details || result.error, null, 2)}
\`\`\`

**Timestamp:** ${result.timestamp}

**Common Issues:**
1. **ERR_MISSING_TRANSACTION (404)**: Transaction not found, expired, or already completed (CONFIRMED and FAILED are no longer pending)
2. **Invalid Transaction ID**: Check transaction ID format (a 2-letter prefix and up to 30 more characters)
3. **Authentication Issues**: Verify JWT token and partner credentials

**Troubleshooting:**
1. Verify transaction ID is correct: up to 32 characters, starts with 'pw' (standard), 'pr' (product), 'pl' (placement), 'ps' (soundbite), 'pi' (POI) or 'pa' (purchase session)
2. Check if transaction has expired or been completed
3. Use \`payware_operations_get_transaction_history\` for completed/expired transactions
4. Verify your partner credentials and API access
5. Ensure transaction was created or you have access to it

**Alternative Actions:**
- If transaction is completed: Use \`payware_operations_get_transaction_history\`
- If transaction ID is wrong: Verify the correct transaction ID
- If access issues: Check your payment institution credentials`
        }]
      };
    }
  }
};