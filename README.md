# payware MCP Server

[![npm version](https://badge.fury.io/js/%40payware%2Fmcp-server.svg)](https://www.npmjs.com/package/@payware/mcp-server)

Official MCP (Model Context Protocol) server for payware payment API integration. This server enables AI assistants to interact with payware APIs, automating integration workflows for all partner types.

Releases are published to npm as `@payware/mcp-server` and to the official [MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.payware/mcp-server`. MIT licensed, see [LICENSE](LICENSE).

## Who Is This For?

- **Merchants** - Accept payments, manage products, generate transaction reports
- **ISVs (Independent Software Vendors)** - Build multi-merchant platforms with OAuth2 token management
- **Payment Institutions** - Process A2A transfers, handle Payment Choice Architecture with multiple payment methods
- **Payers** - A buying agent acting for a person: read a payment link, open a purchase session and follow the payment, with no keys at all

## What's New in 2.13.0

- **Several products, one payment** - `payware_fi_create_purchase_session` turns the products a bank's customer collected into one purchase session (`pa`), with one delivery, one total and one payment. Offers carry `product.basketKey`: products with the same key can be paid together (payment institutions)
- **Which products a refusal concerns** - the errors of a purchase session name them in `products`, so an app can offer to remove them
- **Changing a payment after processing** - a repeated process call with another address, tip or amount is refused with 409 `ERR_ALREADY_PROCESSED`; the tools explain how to close the payment and process again
- **Callbacks of baskets** - the callback simulator shows `placementId` on each product line, the ad that product came from (merchant and ISV)

## What's New in 2.12.1

- **Amounts as decimal strings** - the transaction tools take an amount as a string such as "25.50" and send it exactly as given; a number still works and is never sent in exponent form
- **Refusals name their code** - the descriptions name the error code of a 403 or 404 answer, for example `ERR_UNAUTHORIZED_OPERATION` when the merchant's plan does not include the operation
- **Report formats** - the export tool offers the formats payware produces: PDF, XLS, XLSX, CSV, HTML, RTF, DOCX, ODT and ODS. XML is no longer offered, because payware never produced it
- **Downloaded reports** - only CSV and HTML files are previewed as text; XLSX, DOCX and ODT files showed unreadable characters
- **Documentation** - the parameters of the authentication and utility tools match the tools

## What's New in 2.12.0

- **POS terminals on a merchant's processing** - `payware_operations_process_transaction` takes `producerPartnerId`, `terminalId` and `terminalManufacturer` when a terminal scans the payer's code, with the same rules as creating a transaction (merchant and ISV)
- **Amounts up to the platform's limit** - the processing tools take amounts of up to 15 digits; they stopped at 9999.99
- **Dates a product is on sale are part of Premium** - on another plan a new product is active from today and has no end; the product tools say so and show "no end"
- **Price schedules can be read and deleted on every plan** - below Premium no schedule applies, and the tools say so instead of announcing a refusal
- **A currency without an account** - creating or processing a payment in a currency the merchant has no account in is refused with 409 `ERR_CURRENCY_NOT_ACCEPTED`; the tools explain it
- **What a payer paid** - the status and history tools explain `payerAmount` with the tip and `amount` after payware's fee

## What's New in 2.11.0

- **Price schedules by time of day and recurrence** - a schedule runs once, daily, weekly or monthly, in up to 24 time windows a day and with excluded dates, all in the product's time zone: a happy hour on weekdays, a deal of the hour, the first Monday of the month. The schedule tools take `frequency`, `repeatEvery`, `daysOfWeek`, `monthDays`, `monthWeek`, `monthWeekday`, `windows` and `excludedDates`, and show whether a schedule applies now or when it applies next (merchant and ISV; Premium)
- **Changing one date of a schedule leaves the other as it is** - and a schedule may last up to one year; with no end given it lasts one month
- **When a price may next change** - for payment institutions, the offer read and `payware_fi_quote` explain `priceValidUntil`: read the offer again at that moment, because the earlier amount is then refused with `ERR_AMOUNT_NOT_TOTAL`
- **A currency the merchant does not accept** - the institution process tool explains `ERR_CURRENCY_NOT_ACCEPTED` (409): nothing was created or changed

## What's New in 2.10.0

- **Media plans and campaign results** - load what an agency booked for a campaign (TV and radio airings, posters, digital), check it before it is applied, keep its versions, and compare what the campaign cost with the payments it brought, by channel, airing, day or product (merchant and ISV; Premium)
- **Categories** - a merchant's own ways to group products, shops, campaigns and placements, such as Season or Brand, with at most one value of each category on an item. The product, campaign and placement tools take and show them in `categories` (merchant and ISV; Premium to change)
- **Campaign and placement sales are what payers paid** - the confirmed amounts in the results of campaigns and placements leave tips out and are not reduced by payware's fee
- **Invitations name an email address that cannot receive mail** - the ISV invitation tools explain the refusal for an email domain that does not exist

## What's New in 2.9.0

- **Merchant introductions for payment institutions** - twelve `payware_introductions_*` tools cover the merchant introductions API: introduce one business customer or up to 100, as an invitation or pre-confirmed; follow, cancel and reissue the link; confirm a merchant's accounts and representative, decline or withdraw; and play the merchant's registration on the sandbox. Confirmations and pre-confirmed introductions are signed with the institution's separate introductions key (`PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH`, `PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH` and their key IDs); without it those tools refuse before sending anything, and every other tool works as before
- **sku and upc on product-originated transactions** - the merchant, ISV and payment institution status tools list the product's `sku` and `upc` in the transaction's `product` object, frozen with the rest of the product snapshot and present only when the merchant filled them in

## What's New in 2.8.2

- **The callback simulator shows your own payment** - given only a transaction id, with your keys configured, `payware_operations_simulate_callback` (merchant) reads that payment from payware and builds its callback from the real figures: a final payment's own status, amount, fee and tip from the transaction history, a pending one as it would finalize. It used to answer with built-in defaults (amount 57.60, fee 0.00) that looked like the payment's. With figures given, or without keys, it still builds an example, now labelled as one, whose fee agrees with its own fixed fee and rate. The ISV simulator says its figures are an example
- **Report tools say why they need a production key** - reports run in production only, as payware's sandbox has none; the report tools now say so and name the plugin's Production private key file setting, instead of an environment variable

## What's New in 2.8.1

- **Amounts on a confirmed payment** - the merchant and ISV history and status tools explain that on a CONFIRMED payment `amount` is what the payee receives, `payerAmount` minus payware's fee (VAT included), while `payerAmount` is what the payer paid and `payeeAmount` stays the amount requested at creation. The history read returns no fee, so the history tools now show the payer's amount and the fee, derived exactly from the two amounts where they share a currency. The ISV history no longer prints "Fee: not reported", which that read never reports
- **The plugin follows the Claude directory's rules** - its settings reach the server as `CLAUDE_PLUGIN_OPTION_*` variables, which the server maps to its own `PAYWARE_*` names, and a server started by the plugin allows only the merchant, ISV and payer roles by itself. The partner type is typed rather than picked from a list, and the icon moved to `claude-plugin/.claude-plugin/`. Nothing changes for an installation from npm

## What's New in 2.8.0

- **A plugin for Claude Code** - `claude-plugin/` packages this server for Claude Code: install it with `/plugin install payware --marketplace payware/mcp-server` and Claude Code asks for your partner type, Partner ID and key files instead of you editing a configuration. It offers the merchant, ISV and payer roles, in the sandbox and in production, and includes a short skill on working with payware. See [claude-plugin/README.md](claude-plugin/README.md)
- **The dependency tree ships with the package** - the lock file is now `npm-shrinkwrap.json` and is published, so `npx` and `npm install` get exactly the dependencies the tests ran against. Dependencies updated; `npm audit` reports none vulnerable
- **`PAYWARE_ALLOWED_PARTNER_TYPES`** - optional, comma-separated: the partner types an installation may start as. Unset allows all; a server started by the plugin allows only `merchant,isv,payer`. A `PAYWARE_*` variable that is empty or holds an unexpanded `${...}` placeholder now counts as unset
- **Payment Link Terms** - the payer tools name the [Payment Link Terms](https://legal.payware.eu/en/payment-link-terms), and `payware_payer_read_link` and `payware_payer_create_session` return their address

## What's New in 2.5.0

- **The merchant's tip on a POI price** - `payware_poi_set_price` takes an optional `tip`, inside `amount` (amount = bill + tip), for a waiter's tip on a table's QR code or NFC tag. payware records it on the payment created at the scan as the merchant's tip (`tipEnteredBy` `MERCHANT`), and the payer's bank offers no second one; without it the payer may still tip in the bank app where the shop allows tips. A tip that is not above 0, is finer than the currency allows or is more than the amount before it is `ERR_INVALID_TIP`. The POI reads show it as `pendingTip`

## What's New in 2.4.0

- **Payment lifetime up to 30 days** - `timeToLive` on `payware_operations_create_transaction` is checked from 60 to 2592000 seconds; payware accepts up to the merchant's own ceiling, 600 by default, which the merchant raises in the portal profile (`ERR_INVALID_TTL` above it). An ISV gets the merchant's ceiling. The e-commerce plugins keep 60-600
- **One tip rule for every payment** - every payment, with lines or without, is paid exactly the amount it asks (`ERR_AMOUNT_NOT_TOTAL` for more, `ERR_INVALID_AMOUNT` for less), plus a tip where one is allowed: there is no paying more without a tip. A payer's bank may add a tip where the shop allows tips (`tipsAllowed`, shown by `payware_shops_list`): the institution process tool takes `tip` (`trData.tip`, `amount` = the amount asked + tip, `ERR_INVALID_TIP`, `ERR_TIPS_NOT_ALLOWED`) on any id, and the reads mention `tipsAllowed` and `tip`. A merchant, or an ISV for it, may put its own tip on a payment it creates (`tip` on `payware_operations_create_transaction`, inside `amount`, for a till that asks the payer first). payware records the tip on the payment as `tip`, never as a line, which the simulate (`tip` parameter), history and payer tools describe; the create tools refuse a `TIP` line before sending (`ERR_INVALID_ITEMS`)
- **EXECUTING carries the processed amount** - the finalize tool says it: any other amount is 400 `ERR_SPECIFYING_AMOUNT_NOT_ALLOWED`
- **Sessions are re-priced, not refused** - a payer's bank that delivers to another country than an agent's session re-reads with `payware_fi_quote` and pays the new total; `ERR_SESSION_DELIVERY_FEE_DIFFERS` is gone. The payer tools tell agents never to call the page's address and confirmation endpoints
- **A session's page address carries a version** - an institution paying a purchase session without its own address, with the one the payer confirmed on payware's page, sends `deliveryAddressVersion` (the read's `delivery.addressVersion`) on `payware_operations_process_transaction`; a missing or older one is 409 `ERR_SESSION_ADDRESS_CHANGED`
- **Delivery per country on a session** - `payware_payer_read_link` and `payware_payer_create_session` print the delivery amount per country from the session's `delivery.countries`, so an agent can say what delivery costs before anyone gives an address. A product priced 0.00 lists its countries without amounts on the institution read and quote
- **Who entered the tip** - `tipEnteredBy` (`MERCHANT` or `PAYER`) beside `tip` on reads, history and callbacks; the simulate tools take it (default `PAYER`)

## What's New in 2.3.0

- **Delivery pricing** - Merchants, and ISVs for them, set what a shop charges for delivery per country (`payware_shops_get_delivery` and `payware_shops_set_delivery`) and per product which countries are excluded or cost extra (`payware_products_get_delivery` and `payware_products_set_delivery`). A PUT replaces the whole table; an empty list means deliver anywhere with no fee
- **Lines on a payment** - `payware_operations_create_transaction` takes optional `items` (items, delivery, discounts, taxes) that the payer's bank shows and that sum exactly to the amount. Both `simulate_callback` tools model the new callback fields: `productId`, `placementId`, `sessionId`, `items` and `total`
- **Institutions** - the offer read takes `deliveryCountry` and `quantity`, `payware_fi_quote` re-prices an offer with no side effects, the process tool takes `quantity` (sent as `trData.quantity`), and `pa` ids (agent purchase sessions) are documented. A delivery address country is an ISO 3166-1 alpha-2 code, e.g. `BG`
- **The payer role** - a new partner type `payer` with no keys and a toolset `payer`: `payware_payer_read_link`, `payware_payer_check_price`, `payware_payer_create_session` and `payware_payer_watch`, for an AI assistant that buys on behalf of a person. The person approves in their own banking app. See [Agentic commerce against a local server](#agentic-commerce-against-a-local-server)
- **Review fixes (2026-11-15)** - `read_link` describes the lookup's real fields (`deliveryDetails`, `deliveryTo`, `lastPayment`, no product block or delivery prices); `watch` stops on NOT_PAID and CANCELLED too, and honours a 429's `Retry-After`; a merchant line can no longer carry `country`, and an empty `items` list names `ERR_ITEMS_EMPTY`; `simulate_callback` works `amount` out from the lines (net of the fee on CONFIRMED) and refuses one the server would never send; the shop delivery PUT shows `undeliverableProducts` as a warning; the texts follow the 2026-11-15 contract (`deliveryDetails` on the institution offer read, a session priced for its address country, a surcharge requires `quantity`, the two currency-change refusals, 15 integer digits)

## What's New in 2.2.2

- **The deferred Fee Leg goes after CONFIRMED** - for every transfer type the Fee Leg is executed only after payware has accepted `CONFIRMED`; during a `DEFERRED` transfer the institution keeps the Fee Amount reserved on the payer's account and releases it if the Merchant Leg fails. `feeLegOutcome` is optional and only `NOT_EXECUTED` is accepted: the finalize tool refuses `RETURNED` before sending
- **A merchant that can no longer accept payments** - the institution tools describe `ERR_PAYEE_UNAVAILABLE` (409): payware refuses `EXECUTING` for a merchant that is switched off, nothing is locked and no money may move

## What's New in 2.2.1

- **Partial product and schedule updates** - `update_product` and `update_schedule` send only the fields you give, and payware keeps every stored value the request leaves out. 2.2.0 read the product first and sent it whole, which payware refuses once the product's start date has passed
- **ISV product images** - `payware_products_get_product_image` works for an ISV acting for a merchant, on the merchant's plan and for products in the shops the merchant assigned to the ISV
- **ISV reports, two ways** - with a merchant's token an ISV runs that merchant's reports, limited to the shops the merchant assigned to it; without one, its own reports on everything it handled. Each request is found only in the context it was run in

## What's New in 2.2.0

- **Execution lock** - A payment institution finalizes with `EXECUTING` immediately before money moves, then `CONFIRMED` once the Merchant Leg has completed, or `FAILED`; `transferType` and `feeLegOutcome` are new
- **Deferred Merchant Leg** - Merchants, and ISVs for them, can allow a credit transfer that settles later with `deferredAllowed`
- **Code examples** - `payware_generate_code_example` writes complete, signed programs for real routes only, including the institution finalize flow

## Features

### 🔐 Authentication Tools
- **RSA Key Generation**: Generate secure 2048-bit RSA key pairs
- **JWT Token Creation**: Create properly formatted JWT tokens
- **Sandbox Setup**: Configure sandbox authentication

### 💳 Transaction Tools
- **Create Transaction**: Support PLAIN, QR, and BARCODE transactions
- **Process Transaction**: Process transactions with Payment Choice Architecture support
- **Purchase Session**: For payment institutions, several products of one shop collected in the institution's app and paid with one transaction (`payware_fi_create_purchase_session`)
- **Transaction Status**: Check transaction status by ID
- **Transaction History**: Get finalized transaction details
- **Callback Simulation**: Test callback scenarios for merchants and payment institutions

### 📍 Point of Interaction (POI) Tools
- **Set Price**: Configure POI with amount, currency, and payment details
- **Cancel Price**: Clear active price from POI
- **Get POI**: Retrieve POI details and current state
- **Get Status**: Check POI transaction status
- **Get QR Code**: Generate QR code for POI payments
- **List POIs**: List all POIs for a merchant

### 📣 Campaign, Placement and Airing Tools
For merchants, and for ISVs acting for them. Changes need the merchant's PRM plan; reading works on every plan.
- **Placements**: Distribute a product through posters, TV spots, packaging, links or tags, each with its own `pl` ID, so every payment it starts is attributed to it. Includes the QR code, barcode and short link of each placement
- **Campaigns**: Group placements, across products, and read their combined results
- **Media Plans**: Check and apply what was booked for a campaign - airings, posters, digital, print - bought by points, impressions, plays, clicks or a fixed price, with every version and what it changed
- **Cost against Payments**: What a campaign cost and the payments it brought, by channel, product, programme, day, hour or category
- **Airing Rules**: Schedule when a placement is on air, with recurrences, time windows and time zones, and replace a whole schedule in one call
- **Airing Calendar**: Every airing across all products in a time range
- **Results**: Offers shown, payments started and confirmed, and confirmed amounts per placement or campaign

### 🏷️ Category Tools
For merchants, and for ISVs acting for them. Changes need the merchant's PRM plan; reading works on every plan.
- **Categories**: Group products, shops, campaigns and placements the merchant's own way, such as Season or Region, with at most one value per item in each category
- **Values**: Give up to 500 items a value in one call (`payware_categories_assign_value`), or set `categories` on a product, a campaign or a placement
- **Maintenance**: Create, rename, archive and restore categories and values, and merge two values that mean the same (merchants only)

### 🚚 Delivery Tools
For merchants, and for ISVs acting for them (Standard or Premium plan).
- **Shop delivery**: the fee per country, with an optional free-above amount, for a shop (`payware_shops_get_delivery`, `payware_shops_set_delivery`)
- **Product delivery**: per product, the countries it is not delivered to and the countries where it costs extra per unit (`payware_products_get_delivery`, `payware_products_set_delivery`)

### 🤝 Merchant Introduction Tools
For payment institutions that have elected merchant introductions (on sandbox every institution can use them). The institution sends each link through its own channels; payware emails no merchant.
- **Introduce**: one business customer or up to 100, as an invitation or pre-confirmed with its accounts, representative and the customer's instruction (`payware_introductions_create`, `payware_introductions_create_batch`)
- **Follow**: list, read, cancel and reissue the link (`payware_introductions_list`, `payware_introductions_get`, `payware_introductions_cancel`, `payware_introductions_reissue_link`)
- **Confirm**: what merchants asked to confirm, and the decisions (`payware_introductions_list_confirmations`); confirm an account or the representative after the customer confirmed in the institution's own channel (`payware_introductions_confirm_account`, `payware_introductions_confirm_representative`); decline or withdraw (`payware_introductions_decline`, `payware_introductions_withdraw`)
- **Sandbox**: play the merchant registering from an introduction (`payware_introductions_sandbox_registration`)
- **The introductions key**: confirmations and pre-confirmed introductions are signed with the institution's separate introductions key, set in `PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH` and `PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH` (with its kid in `PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID` and `PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID`). Without it those tools refuse before sending anything, and every other tool works as before. They take effect only after payware's callback check to the institution's own endpoint; the result shows the `requestSha256` and `iat` that check asks about. See [Merchant introductions API](https://kb.payware.eu/tech/financial-institution/merchant-introductions-api)

### 🤖 Payer Tools (no keys)
For an AI assistant acting as the buyer. They talk to the public link host only.
- **Read Link**: what a `go.payware.eu` or `paywa.re` link is for, who gets paid, the price (`payware_payer_read_link`)
- **Check Price**: a product for a quantity and a delivery country, and whether the merchant delivers there, without opening a session (`payware_payer_check_price`)
- **Create Session**: price the lines and the delivery for a country and get a payment link for the person (`payware_payer_create_session`)
- **Watch**: follow the link until it is paid, expired or unavailable (`payware_payer_watch`)

### 📋 Logs Tools (Premium)
- **Query Logs**: Search and filter application logs by level, logger, message content, and date range
- **Log Status**: Check log availability and storage information
- **Download Logs**: Get compressed archive of logs for offline analysis

### 🛠️ Utility Tools
- **Code Examples**: A complete program for one API call, or the JWT helper, in Python, Node.js, PHP, Java, C# or curl, signed as payware requires and calling the real route
- **Integration Overview**: Base URLs, request signing and every operation the code examples cover, per partner type
- **Request Formatting**: Format and validate API requests

## Quick Start

### 1. Installation

**From npm (recommended):**
```bash
npm install -g @payware/mcp-server
```

**From source:**
```bash
git clone https://github.com/payware/mcp-server.git
cd mcp-server
npm install
```

### 2. Environment Configuration

Copy the example environment file and configure your credentials:

```bash
cp .env.example .env
```

Edit `.env` file:

```env
# Partner ID from payware dashboard
PAYWARE_PARTNER_ID=your_partner_id_here

# Path to private key file (relative to project root)
PAYWARE_SANDBOX_PRIVATE_KEY_PATH=keys/sandbox-your-private-key.pem
PAYWARE_PRODUCTION_PRIVATE_KEY_PATH=keys/production-your-private-key.pem

# Optional: the key ID the portal shows for each key, sent as kid in the JWT header
# (needed once you hold more than one active key in that environment)
PAYWARE_SANDBOX_KEY_ID=
PAYWARE_PRODUCTION_KEY_ID=

# Optional, payment institutions only: the introductions key registered under
# Business Settings > Merchant invitations, and its kid
PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH=
PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH=
PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID=
PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID=

# Optional: Sandbox base URL (defaults to https://sandbox.payware.eu/api)
PAYWARE_SANDBOX_URL=https://sandbox.payware.eu/api
```

⚠️ **Security Note**: Never commit the `.env` file to version control. It contains sensitive credentials.

#### Choosing toolsets

Every tool definition goes into the assistant's context on every turn, and a merchant has over 70 of them. To offer only the groups you use, set `PAYWARE_MCP_TOOLSETS` to a comma-separated list:

```env
PAYWARE_MCP_TOOLSETS=products,placements
```

Toolsets: `auth`, `transactions`, `products`, `placements`, `categories`, `data`, `logs`, `poi`, `shops`, `onboarding`, `utils`, `payer`. Unset, or `all`, loads every tool. An unknown name is ignored with a warning in the server log. A tool outside the chosen toolsets is neither listed nor callable; this narrows what the assistant is offered and does not change what your partner account may do. An ISV that obtains OAuth2 tokens through this server includes `auth`.

### 3. Start the MCP Server

```bash
npm start
```

### 4. Basic Integration Flow

1. **Generate RSA Keys**
   ```
   Tool: payware_authentication_generate_rsa_keys
   ```

2. **Create JWT Token**
   ```
   Tool: payware_authentication_create_jwt_token
   Parameters:
   - partnerId: (from PAYWARE_PARTNER_ID)
   - privateKey: (from environment-specific key path)
   ```

3. **Setup Sandbox**
   ```
   Tool: payware_authentication_setup_sandbox_auth
   Parameters:
   - partnerId: (from PAYWARE_PARTNER_ID)
   ```

4. **Create Transaction**
   ```
   Tool: payware_operations_create_transaction
   Parameters:
   - partnerId: (from PAYWARE_PARTNER_ID)
   - privateKey: (from environment-specific key path)
   - amount: 10.00
   - currency: EUR
   - reasonL1: "Payment description"
   - type: PLAIN
   ```

5. **Check Status**
   ```
   Tool: payware_operations_get_transaction_status
   Parameters:
   - partnerId: (from PAYWARE_PARTNER_ID)
   - privateKey: (from environment-specific key path)
   - transactionId: TRANSACTION_ID
   ```

## API Request Structure

The payware MCP server transforms flat parameter inputs into the proper nested JSON structure required by the payware API:

### Create Transaction Request Structure
```json
{
  // ROOT LEVEL - Transaction metadata
  "shop": "SHOP001",                    // Optional: Shop code
  "account": "GB29NWBK60161331926810",  // Optional: Account identifier
  "friendlyName": "Your Shop Name",     // Optional: Account holder name
  "callbackUrl": "https://callback.url", // Optional: HTTPS callback URL
  "passbackParams": "{\"orderId\":\"12345\"}", // Optional: Callback parameters
  
  // TRANSACTION DATA - Required transaction information
  "trData": {
    "amount": "25.50",              // String/Number: Amount (can be "0.00" for flexible amounts)
    "currency": "EUR",              // REQUIRED: ISO 3-character currency code
    "reasonL1": "Payment for services", // REQUIRED: Transaction description (max 100 chars)
    "reasonL2": "Order #12345"      // Optional: Additional description (max 100 chars)
  },
  
  // TRANSACTION OPTIONS - Transaction behavior settings
  "trOptions": {
    "type": "QR",                   // PLAIN, QR, or BARCODE (default: PLAIN)
    "timeToLive": 300               // Seconds: 60 up to your ceiling, 600 unless raised in the portal, at most 2592000 (default: 120)
  },
  
  // QR OPTIONS - Only included when type=QR
  "qrOptions": {
    "qrFormat": "PNG",              // PNG, JPG, SVG (default: SVG)
    "qrBorder": 4,                  // Border modules: 1-10 (default: 4)
    "qrErrorCorrection": "QUARTILE", // LOW, MEDIUM, QUARTILE, HIGH (default: QUARTILE)
    "qrScale": 16,                  // Pixel size: 1-100 (default: 16, irrelevant for SVG)
    "qrVersion": 3                  // QR version: 1-40 (default: 3)
  },
  
  // BARCODE OPTIONS - Only included when type=BARCODE
  "barOptions": {
    "barFormat": "SVG",             // PNG, SVG, JPG (default: SVG)
    "barModuleWidth": 2,            // Module width: 1-10 (default: 2)
    "barBarHeight": 100,            // Height: 15-1000 (default: 100)
    "barFontSize": 12,              // Font size: 0-24 (default: 12)
    "barHumanReadableLocation": "NONE" // NONE, BOTTOM, TOP (default: NONE)
  }
}
```

### Parameter Mapping

When using MCP tools, parameters are automatically mapped to the correct API structure:

| MCP Tool Parameter | API Location | Description |
|------------------|-------------|-------------|
| `partnerId`, `privateKey` | Authentication | Used for JWT signing, not sent in request |
| `account`, `friendlyName`, `shop`, `callbackUrl`, `passbackParams` | Root Level | Transaction metadata |
| `amount`, `currency`, `reasonL1`, `reasonL2` | `trData` object | Core transaction data |
| `type`, `timeToLive`, `deferredAllowed` | `trOptions` object | Transaction behavior (`deferredAllowed`: the merchant's opt-in to a deferred Merchant Leg, sent only when true) |
| `qrFormat`, `qrBorder`, etc. | `qrOptions` object | QR code settings (when type=QR) |
| `barFormat`, `barModuleWidth`, etc. | `barOptions` object | Barcode settings (when type=BARCODE) |

## Available Tools

### Code Generation & Documentation

#### `payware_generate_code_example`
**A complete program for one payware API call, in Python, Node.js, PHP, Java, C# or curl**

Each program signs its request with an RS256 JWT (`contentSha256` for a body; on behalf of a merchant for an ISV, except the OAuth2 endpoints) and calls a route the server has. The operations, by partner type:

- **Transactions** (all): create_transaction, get_transaction_status, process_transaction, cancel_transaction, get_transaction_history
- **Institution finalize** (payment_institution): finalize_transaction, the whole flow - process, then `EXECUTING` immediately before money moves, then `CONFIRMED` once the Merchant Leg has completed or `FAILED`, on `PATCH /api/transactions/{transactionId}`
- **Products and audio** (merchant, isv): create_product, get_product, list_products, update_product, delete_product, register_audio, get_audios, get_audio, update_audio, delete_audio
- **OAuth2** (isv): obtain_token, get_token_info, rotate_token
- **Reports** (all, production only): list_reports, generate_report, get_report_status, export_report
- **authentication**: the JWT helper on its own

#### `payware_generate_documentation`
**An integration overview for one partner type**

Base URLs, how requests are signed, and every operation above that the partner type has, with its route.

### Authentication

#### `payware_authentication_generate_rsa_keys`
Generate RSA key pair for API authentication.

**Parameters:**
- `keySize` (optional): RSA key size in bits (default: 2048)

#### `payware_authentication_create_jwt_token`
Create JWT token for API authentication.

**Parameters:**
- `partnerId` (optional): Partner ID from payware (default: `PAYWARE_PARTNER_ID`)
- `privateKey` (optional): RSA private key in PEM format (default: the configured key of the environment)
- `requestBody` (optional): The body of a POST, PUT or PATCH, which needs `contentSha256`
- `useSandbox` (optional): Sign with the sandbox key (default: true) or the production key

#### `payware_authentication_validate_jwt`
Decode a JWT and check its claims and, with a body, its `contentSha256`.

**Parameters:**
- `jwtToken` (required): JWT token to validate
- `expectedPayload` (optional): The request body the token was made for

#### `payware_authentication_test_jwt`
Show how a JWT is built, step by step: the serialized body, its SHA-256 and the signed token. It calls no API.

**Parameters:**
- `partnerId` (optional): Partner ID (default: `PAYWARE_PARTNER_ID`)
- `requestPayload` (optional): Sample body for the hash
- `showPrivateKey` (optional): Show private key details (default: false)
- `useSandbox` (optional): Use the sandbox key (default: true) or the production key

#### `payware_authentication_setup_sandbox_auth`
Setup sandbox authentication configuration.

**Parameters:**
- `partnerId` (optional): Partner ID from payware (default: `PAYWARE_PARTNER_ID`)
- `privateKey` (optional): Private key for validation

### Transactions

#### Transaction Status Overview

payware transactions can have the following statuses:

**ACTIVE Status:**
- ⏳ **ACTIVE**: Active transaction pending processing or finalizing. Once the payer's institution has started the payment it stays ACTIVE past `timeToLive` until the money has moved (seconds for an instant transfer, days with `deferredAllowed`), so never infer EXPIRED from the clock
- This is the only status returned by `payware_operations_get_transaction_status` (a payment institution also sees `EXECUTING` on a transaction it has locked)
- Use GET `/transactions/{id}` endpoint

**Final Statuses:**
- ✅ **CONFIRMED**: Successfully finalized
- ❌ **DECLINED**: Declined by the user, processing or finalizing payment institutions  
- 💥 **FAILED**: Failed due to technical reasons or other
- ⏰ **EXPIRED**: Time to live of the transaction has passed
- 🚫 **CANCELLED**: Transaction canceled by the originator

These final statuses are only available through `payware_operations_get_transaction_history` using GET `/transactions-history/{id}` endpoint.

#### `payware_operations_create_transaction`
Create a new transaction with full API structure support.

**Key Parameters:**
- `currency` (required): ISO 4217 code payware knows (an unknown code is refused)
- `reasonL1` (required): Transaction description (max 100 chars)
- `partnerId` (optional): Partner ID from payware dashboard (default: `PAYWARE_PARTNER_ID`)
- `privateKey` (optional): RSA private key for JWT signing (default: the configured key of the environment)
- `amount` (optional): Currency value (default: "0.00" for flexible amounts)
- `type` (optional): PLAIN, QR, or BARCODE (default: PLAIN)
- `timeToLive` (optional): Payment timeout in seconds (default: 120), 60 up to the merchant's own ceiling: 600 unless the merchant raised it in the portal profile, at most 2592000 (30 days). The tool checks 60-2592000; payware refuses more than the ceiling with `ERR_INVALID_TTL`
- `deferredAllowed` (optional): `true` lets the payer's institution pay by a credit transfer that settles later; refused with producer or terminal fields (`ERR_DEFERRED_TRANSFER_NOT_ALLOWED`). A deferred payment stays ACTIVE until it settles, which can take days

**QR Options** (when type=QR):
- `qrFormat`: PNG, JPG, SVG (default: SVG)
- `qrErrorCorrection`: LOW, MEDIUM, QUARTILE, HIGH (default: QUARTILE)
- `qrScale` (1-100, default 16), `qrBorder` (1-10, default 4), `qrVersion` (1-40, default 3): size and appearance

**Barcode Options** (when type=BARCODE):
- `barFormat`: PNG, SVG, JPG (default: SVG)
- `barModuleWidth` (1-10, default 2), `barBarHeight` (15-1000, default 100), `barFontSize` (0-24, default 12), `barHumanReadableLocation` (NONE, BOTTOM, TOP, default NONE)

#### `payware_operations_get_transaction_status`
Get status of ACTIVE transactions only. For completed/finalized transactions use history tool.

**Parameters:**
- `transactionId` (required): Transaction ID (starts with 'pw')
- `partnerId` (optional): Partner ID (default: `PAYWARE_PARTNER_ID`)
- `privateKey` (optional): Private key for JWT signing (default: the configured key of the environment)

#### `payware_operations_simulate_callback`
Simulate callback scenarios for testing. For a merchant, given only a transaction id with keys configured, it reads that payment and builds the callback from its real figures; with `amount`, `fee` or `items`, or without keys, it builds an example, labelled as one. It sends no callback.

**Parameters:**
- `transactionId` (required): Transaction ID
- `status` (optional): CONFIRMED, DECLINED, FAILED, EXPIRED, or CANCELLED (default: CONFIRMED)
- `callbackUrl` (optional): URL where callback would be sent
- `amount` (optional): Transaction amount (default: 57.60)
- `currency` (optional): Currency (default: EUR)

### Utilities

#### `payware_generate_code_example`
Generate a complete program for one payware API call. The operations are listed under Code Generation & Documentation above.

**Parameters:**
- `operation` (required): the operation, for example `create_transaction` or `finalize_transaction`
- `language` (optional): python, nodejs, php, java, csharp, curl (default: python)
- `partner_type` (optional): merchant, isv, payment_institution (default: merchant)
- `include_comments` (optional): the program with comments, inside a page naming the route (default: true); false gives the program alone
- `include_error_handling` (optional): report a failed status or a network error (default: true)

The programs read `PAYWARE_PARTNER_ID` and `PAYWARE_PRIVATE_KEY_PATH` (a PKCS#8 PEM), `PAYWARE_BASE_URL` when set, and for an ISV's call on behalf of a merchant `PAYWARE_MERCHANT_PARTNER_ID` and `PAYWARE_OAUTH2_TOKEN`.

#### `payware_generate_documentation`
An integration overview for one partner type.

**Parameters:**
- `language` (optional): the language the next steps refer to (default: python)
- `partner_type` (optional): merchant, isv, payment_institution (default: merchant)

#### `payware_utils_format_request`
Format and validate API requests with deterministic JSON serialization for SHA-256 consistency.

**Parameters:**
- `type` (required): transaction, headers, or curl
- `data` (optional): Data to format
- `jwtToken` (optional): JWT token for headers
- `endpoint` (optional): API endpoint for curl
- `method` (optional): HTTP method (default: POST)

#### `payware_utils_format_json_deterministic`
Serialize JSON with sorted keys and no spaces, and calculate the SHA-256 of the result.

**Parameters:**
- `payload` (required): Object to serialize
- `showComparison` (optional): Show it beside standard JSON (default: true)
- `calculateSHA256` (optional): Calculate the hash for `contentSha256` (default: true)
- `validateConsistency` (optional): Check that repeated serialization gives the same string (default: false)

#### `payware_utils_server_info`
Get MCP server information and configuration.

**Note:** The transaction tools serialize the body once, hash that string and send it unchanged.

## Agentic commerce against a local server

An AI assistant can buy on a person's behalf through payware: the assistant reads a payment link, opens a purchase session priced for the delivery country, and gives the person a link to approve in their own banking app. To try the whole flow on one machine, run two copies of this server against a payware server on `http://localhost:8080`: one as the **payer** (the assistant that buys, no keys) and one as the **payment institution** (the bank, which reads the session, processes it and finalizes it). The merchant side is set up beforehand with the delivery and product tools, or in the portal.

| Server entry | Variable | Value |
|:-|:-|:-|
| payer | `PAYWARE_PARTNER_TYPE` | `payer` |
| payer | `PAYWARE_LINKS_BASE_URL` | `http://localhost:8080` (the server serves `/links/**` itself) |
| payment institution | `PAYWARE_PARTNER_TYPE` | `payment_institution` |
| payment institution | `PAYWARE_PARTNER_ID` | the institution's partner ID on that server |
| payment institution | `PAYWARE_SANDBOX_PRIVATE_KEY_PATH` | the institution's private key file |
| payment institution | `PAYWARE_SANDBOX_URL` | `http://localhost:8080/api` |

A payer needs no partner ID and no key, and its tools never sign anything. Each tool takes `useSandbox` (default `true`), so with these variables set every call goes to the local server; `PAYWARE_LINKS_BASE_URL` overrides the link host for both environments, and without it the payer uses `https://go-sandbox.payware.eu` (sandbox) or `https://go.payware.eu` (production, `useSandbox: false`).

Claude Code (`.mcp.json` or `claude mcp add-json`) and Claude Desktop (`claude_desktop_config.json`) take the same two entries. Use the absolute path of `src/index.js` in your checkout (on Windows, a path such as `C:\\tools\\mcp\\src\\index.js`, with each backslash written twice inside the JSON):

```json
{
  "mcpServers": {
    "payware-payer": {
      "command": "node",
      "args": ["/path/to/mcp/src/index.js"],
      "env": {
        "PAYWARE_PARTNER_TYPE": "payer",
        "PAYWARE_LINKS_BASE_URL": "http://localhost:8080"
      }
    },
    "payware-bank": {
      "command": "node",
      "args": ["/path/to/mcp/src/index.js"],
      "env": {
        "PAYWARE_PARTNER_TYPE": "payment_institution",
        "PAYWARE_PARTNER_ID": "YOUR_LOCAL_FI_PARTNER_ID",
        "PAYWARE_SANDBOX_PRIVATE_KEY_PATH": "/path/to/keys/local-fi-private-key.pem",
        "PAYWARE_SANDBOX_URL": "http://localhost:8080/api"
      }
    }
  }
}
```

A walk-through, with the assistant playing both sides:

1. **Payer:** `payware_payer_read_link` with the product link (`pr...`), optionally `payware_payer_check_price` for the person's delivery country, then `payware_payer_create_session` with the lines and the delivery address. It returns the session: a `pa` id, the link, the items, the total and when it expires.
2. **Bank:** `payware_operations_get_transaction_status` with the `pa` id (add `deliveryCountry` and `quantity` for a `pr` id; `payware_fi_quote` re-prices without side effects), then `payware_operations_process_transaction` with `amount` equal to the `total`, then `payware_operations_finalize_transaction` with `EXECUTING` and `CONFIRMED`.
3. **Payer:** `payware_payer_watch` with the `pa` id returns `PAID`.

Payment links are real only on `go.payware.eu` and `paywa.re` (`go-sandbox.payware.eu` and `sandbox.paywa.re` for the sandbox, `localhost` for local development), and the payer tools refuse any other host. A person always approves in their own banking app and never gives their bank credentials to an assistant. Payments are final. Reading links and opening purchase sessions, by a person or an assistant acting for them, are governed by the [Payment Link Terms](https://legal.payware.eu/en/payment-link-terms); `payware_payer_read_link` and `payware_payer_create_session` return that address.

## Dependencies

- `@modelcontextprotocol/sdk`: MCP server framework
- `axios`: HTTP client for API calls
- `jsonwebtoken`: JWT token creation
- `dotenv`: reads `.env`
- `express`, `cors`: the HTTP proxy mode only

RSA keys are generated with Node's own `crypto`, and multipart uploads use Node's own `FormData`.

## Environment

- **Sandbox by default, production on request**: tools that call payware take `useSandbox` (default `true`); `false` calls production and signs with the production key (`PAYWARE_PRODUCTION_PRIVATE_KEY_PATH`). Reports run on production only; the introductions sandbox registration runs on the sandbox only.
- **Base URLs**: `https://sandbox.payware.eu/api` and `https://api.payware.eu/api`; the OAuth2 endpoints sit at the host root (`/oauth2/...`); soundbite recognition has its own hosts, `https://soundbite-sandbox.payware.eu/api` and `https://soundbite.payware.eu/api`
- **Link host (payer)**: `https://go-sandbox.payware.eu` and `https://go.payware.eu`, or `PAYWARE_LINKS_BASE_URL` for both (for a local server, `http://localhost:8080`); the payer tools serve `GET /links/{id}` and `POST /links/{id}/sessions` there, with no authentication
- **Currencies**: any ISO 4217 code payware knows; amounts follow the currency's minor unit
- **Transaction media types**: PLAIN, QR, BARCODE

## Security

⚠️ **Important Security Notes:**

### Environment Variables
- **REQUIRED**: Use environment variables for all credentials
- Never commit `.env` files to version control
- Use different credentials for development and production
- Store private key files outside web-accessible directories

### Private Key Security
- Generate separate key pairs for sandbox and production
- Store private keys with restricted file permissions (600)
- Never embed private keys in source code
- Rotate keys regularly according to security policies

### API Security
- Calls go to sandbox unless a tool is given `useSandbox: false`
- Keep sandbox and production keys apart: each environment refuses the other's signature
- Implement proper error handling in production
- Use HTTPS for all API communications
- Validate all input parameters
- Implement rate limiting and monitoring

### JSON Serialization & SHA-256 Consistency
⚠️ **CRITICAL**: `contentSha256` is the hash of exactly the bytes you send

- **Any order, any formatting**: payware hashes the body as it arrives and compares; property order and whitespace are yours to choose. This server sends sorted, minimized JSON so that the hash and the body are always the same string
- **SHA-256 Calculation**: Must be calculated from the exact same JSON string sent to API
- **Implementation**: This server uses deterministic JSON serialization to ensure consistency

**Example of correct JSON format:**
```json
{"trData":{"amount":"25.50","currency":"EUR","reasonL1":"Payment description"},"trOptions":{"timeToLive":300,"type":"PLAIN"}}
```

**Why this matters:**
- The hash covers every byte of the body, so a body serialized again after hashing, with other spacing or property order, no longer matches
- Hash mismatch results in `ERR_INVALID_CONTENT_HASH` errors
- Server validates that JWT `contentSha256` matches request body SHA-256

## Troubleshooting

### Common Issues

1. **Authentication Failed (ERR_INVALID_SIGNATURE)**
   - **Root Cause**: Public key registered with payware doesn't match your private key
   - **Solution**: Ensure the public key registered on payware site corresponds to your private key
   - **Verification**: Use `openssl rsa -in privateKey.pem -pubout` to extract public key from private key

2. **Content Hash Mismatch Error (ERR_INVALID_CONTENT_HASH)**
   - **Root Cause**: The body sent is not the string that was hashed, usually because an HTTP library serialized it again
   - **Solution**: Serialize the body once, hash that string and send the same string. The tools of this server do so

3. **Transaction Creation Failed**
   - Ensure all required parameters are provided
   - Check amount is non-negative
   - Verify transaction type is supported

4. **MCP Connection Issues**
   - Ensure server is started with `npm start`
   - Check that MCP client is properly configured
   - Verify no firewall blocking stdio communication
   - **Note**: Use MCP Inspector (`npm run inspector`) for debugging

### Proxy and Bridge Tools

**HTTP Proxy Server** (`npm run proxy`):
- Bridges MCP tools to HTTP REST API
- Useful for testing tools via HTTP requests
- Documentation: `README-proxy.md`

**MCP Bridge** (`npm run bridge`):
- Connects MCP server to MCP Inspector
- Essential for debugging and development
- Use with: `npm run inspector`

### Testing Status

`npm test` runs every tool of every role against a local fake payware server (no credentials, no network): verb and path against the server's routes, the JWT and its `contentSha256`, sandbox against production keys, the server's validation rules for the fields the tools send, and the MCP result shape, including `isError` on a refusal. The fake server is a model of payware, not payware: the suite does not call the real sandbox, so a server change it does not model can still break a tool.

### Support

For issues related to:
- **MCP Server**: Check server logs and MCP client configuration
- **payware API**: Refer to payware documentation and sandbox status  
- **Integration**: Use code examples and formatting tools provided
- **Key Issues**: Ensure public key is registered on payware partner portal

## License

MIT License