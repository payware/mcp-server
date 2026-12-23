import { pathSegment } from '../../shared/path-segment.js';
import { ADDS, CHANGES, COMMITS, CREATES, READS } from '../../shared/tool-annotations.js';
import { introductionsRequest, isPreConfirmed } from './api.js';

/**
 * Merchant introductions, for a financial institution: invite its business customers to payware with a
 * link it sends through its own channels, and confirm their accounts and representative.
 *
 * Routes from server InstitutionIntroductionApiController (/api/introductions/**), texts from kb
 * tech/financial-institution/merchant-introductions-api and the error codes of server 1b73ee4e; design
 * in server docs/institution-merchant-introductions.md 8.3a and 8.3c. tests/tool-routes.test.js pins
 * each tool to its route.
 *
 * Credentials come from the environment only, as in the newer tools: no partnerId or privateKey
 * argument. The confirmations and a pre-confirmed create sign with the introductions key (api.js).
 */

const USE_SANDBOX = {
  type: 'boolean',
  description: 'Use the sandbox (the default) rather than production',
  default: true
};

// --- Parameters ----------------------------------------------------------------------------------

const INTRODUCTION_ID = {
  type: 'integer',
  description: 'The introduction ID (introductionId), from the create answer, payware_introductions_list or payware_introductions_list_confirmations',
  minimum: 1
};
const CONFIRMATION_ID = {
  type: 'integer',
  description: 'The confirmation ID (confirmationId), from payware_introductions_list_confirmations or payware_introductions_get. Account and representative confirmations are numbered separately',
  minimum: 1
};
const SUBJECT = {
  type: 'string',
  enum: ['ACCOUNT', 'REPRESENTATIVE'],
  description: 'What the confirmation is about: ACCOUNT or REPRESENTATIVE (the confirmation\'s subject)'
};
const IDEMPOTENCY_KEY = {
  type: 'string',
  description: 'Optional Idempotency-Key header, 1 to 255 printable ASCII characters without spaces. A repeat with the same key and body answers 200 with the same introduction and a new link (the earlier link stops working); keys are kept 24 hours. The same key with another body is 422 ERR_IDEMPOTENCY_KEY_REUSED',
  pattern: '^[\\x21-\\x7E]{1,255}$'
};

const INSTRUCTION = {
  type: 'object',
  additionalProperties: false,
  description: "The customer's instruction to share and confirm these with payware",
  properties: {
    capturedAt: {
      type: 'string',
      description: 'When the customer gave the instruction, UTC, yyyy-MM-ddTHH:mm:ss, e.g. 2026-12-01T10:15:30. Not in the future and at most 90 days old, else 400 ERR_CONFIRMATION_INSTRUCTION_INVALID',
      pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d{1,9})?)?$'
    },
    channel: {
      type: 'string',
      enum: ['ONLINE_BANKING', 'MOBILE_APP', 'BRANCH', 'OTHER'],
      description: 'Where the customer gave it'
    },
    reference: { type: 'string', maxLength: 100, description: "The institution's own record of the instruction, e.g. APP-2026-000123" },
    operatorReference: { type: 'string', maxLength: 64, description: "The institution's internal id of the system or person that decided. Never a name" }
  },
  required: ['capturedAt', 'channel']
};

const ACCOUNT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    iban: { type: 'string', maxLength: 42, description: 'IBAN of an account the institution holds for the company' },
    holderName: { type: 'string', maxLength: 255, description: 'Account holder name as the institution holds it' },
    currencyCode: { type: 'string', minLength: 3, maxLength: 3, description: 'ISO 4217 currency of the account, e.g. EUR' }
  },
  required: ['iban', 'holderName', 'currencyCode']
};

const REPRESENTATIVE = {
  type: 'object',
  additionalProperties: false,
  description: 'The person who represents the company, as the institution identified them',
  properties: {
    firstName: { type: 'string', maxLength: 100, description: 'First name as the institution identified the person' },
    lastName: { type: 'string', maxLength: 100, description: 'Last name as the institution identified the person' }
  },
  required: ['firstName', 'lastName']
};

const INTRODUCTION_FIELDS = {
  email: { type: 'string', maxLength: 255, description: "The customer's email. The merchant registers under it; for a pre-confirmed introduction it is the representative's" },
  companyName: { type: 'string', maxLength: 255, description: 'Registered company name' },
  registeredId: { type: 'string', maxLength: 50, description: 'Company registration number in its jurisdiction, e.g. 205863621' },
  vatId: { type: 'string', maxLength: 50, description: 'VAT number, if the company has one, e.g. BG205863621' },
  jurisdictionCode: { type: 'string', pattern: '^[A-Za-z]{2}$', description: "ISO 3166-1 alpha-2 code of the company's jurisdiction, e.g. BG" },
  legalFormId: { type: 'integer', description: 'payware legal form id. Unknown: 400 ERR_INVALID_LEGAL_FORM' },
  street: { type: 'string', maxLength: 255, description: 'Registered address: street' },
  streetNumber: { type: 'string', maxLength: 20, description: 'Registered address: street number' },
  zip: { type: 'string', maxLength: 20, description: 'Registered address: postal code' },
  city: { type: 'string', maxLength: 100, description: 'Registered address: city' },
  preferredLanguageCode: { type: 'string', maxLength: 5, description: "Language of the merchant's pages and emails, e.g. bg" },
  accounts: {
    type: 'array',
    minItems: 1,
    items: ACCOUNT,
    description: "Pre-confirmed only: the customer's accounts at the institution"
  },
  representative: { ...REPRESENTATIVE, description: 'Pre-confirmed only: the person who represents the company, as the institution identified them' },
  instruction: { ...INSTRUCTION, description: "Pre-confirmed only: the customer's instruction to share and confirm these with payware" }
};

const INTRODUCTION_STATUSES = ['PENDING', 'COMPLETED', 'EXPIRED', 'CANCELLED'];
const CONFIRMATION_STATUSES = ['REQUESTED', 'CONFIRMED', 'DECLINED', 'WITHDRAWN', 'CANCELLED', 'DISPUTED'];

// --- Shared text ---------------------------------------------------------------------------------

const KEY_NOTE = 'Signed with the institution\'s introductions key (scope "introductions"), configured as PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH or PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH, with its kid in PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID or PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID. Without it the tool refuses before sending anything. Signed with the main key, payware answers 403 ERR_INTRODUCTIONS_KEY_REQUIRED.';
const CALLBACK_NOTE = "**Callback check:** it takes effect only after payware has asked the institution's callback endpoint (registered under Business Settings > Merchant invitations) whether the institution sent it, with this call's contentSha256 as requestSha256 and its token's iat. Your endpoint must answer sent: true for it; otherwise nothing takes effect and the call answers 503 ERR_INTRODUCTIONS_CALLBACK_CHECK_FAILED (a retry runs the check again). The result shows both values.";
const ENABLED_NOTE = 'On production, merchant introductions must be switched on for the institution (else 403 ERR_INTRODUCTIONS_NOT_ENABLED); on sandbox every institution can use them.';
const WARRANTY_NOTE = '**Confirm only after the customer has confirmed in the institution\'s own channel**, and only accounts the institution holds for the company and a person it identified: a confirmation is the institution\'s statement, the merchant is told what was confirmed and may dispute it.';

// --- Building blocks -----------------------------------------------------------------------------

/** The arguments named in `fields` that were given, as a request body. */
function pick(args, fields) {
  return Object.fromEntries(Object.keys(fields).filter(k => args[k] !== undefined && args[k] !== null).map(k => [k, args[k]]));
}

/** Repeat a query name for each value of an array (status=A&status=B), as Spring binds a list. */
function repeated(name, values) {
  return (Array.isArray(values) ? values : values ? [values] : []).map(v => [name, v]);
}

function json(data) {
  return `\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``;
}

function signatureLines(result) {
  if (result.signedWith !== 'introductions') return [];
  return [
    `- Signed with: the introductions key (scope "introductions")`,
    `- Callback check values: requestSha256 ${result.contentSha256 ?? 'none'}, iat ${result.iat}`
  ];
}

function failure(toolName, result) {
  const e = result.error;
  const lines = [
    `❌ **${toolName} failed**`,
    '',
    `- Status: ${e.status ?? 'no response'}`,
    `- Error code: ${e.errorCode ?? 'N/A'}`,
    `- Message: ${e.message ?? 'N/A'}`,
    ...(e.correlationId ? [`- Correlation ID: ${e.correlationId} (quote it to payware support)`] : []),
    ...(result.signedWith === 'introductions' ? ['- Signed with: the introductions key'] : []),
    ...(e.guidance ? ['', e.guidance] : [])
  ];
  return { content: [{ type: 'text', text: lines.join('\n') }], isError: true };
}

function define(spec) {
  const sandboxOnly = spec.sandboxOnly === true;
  return {
    name: spec.name,
    annotations: spec.annotations,
    description: spec.description,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { ...spec.properties, ...(!sandboxOnly && { useSandbox: USE_SANDBOX }) },
      required: spec.required ?? []
    },
    async handler(args) {
      const useSandbox = sandboxOnly ? true : (args.useSandbox ?? true);
      const result = await introductionsRequest({ ...spec.request(args), useSandbox });
      if (!result.success) {
        return failure(spec.name, result);
      }
      return { content: [{ type: 'text', text: spec.present(result, args) }] };
    }
  };
}

function presentIntroduction(title, result) {
  const i = result.data ?? {};
  const lines = [
    `✅ **${title}**`,
    '',
    `- Introduction ID: ${i.introductionId}`,
    `- Kind: ${i.kind ?? 'N/A'}`,
    `- Status: ${i.status ?? 'N/A'}`,
    `- Email: ${i.email ?? 'N/A'}`,
    ...(i.expiresAt ? [`- Expires: ${i.expiresAt} UTC`] : []),
    ...(result.replayed ? ['- Replayed: yes (a repeat with the same Idempotency-Key; the earlier link no longer works)'] : []),
    ...signatureLines(result)
  ];
  if (i.link) {
    lines.push('', '## Send this link to the customer', '', '```', i.link, '```', '',
      'payware emails no merchant: send it through the institution\'s own channels. **This answer is the only place payware returns the link**; a lost link is replaced with payware_introductions_reissue_link.');
  }
  lines.push('', json(i), '', `**Request ID:** ${result.requestId || 'N/A'}`);
  return lines.join('\n');
}

function presentConfirmation(title, result) {
  const c = result.data ?? {};
  return [
    `✅ **${title}**`,
    '',
    `- Confirmation ID: ${c.confirmationId ?? 'N/A'} (${c.subject ?? 'N/A'})`,
    `- Introduction ID: ${c.introductionId ?? 'N/A'}`,
    `- Status: ${c.status ?? 'N/A'}`,
    ...signatureLines(result),
    '',
    json(c),
    '',
    `**Request ID:** ${result.requestId || 'N/A'}`
  ].join('\n');
}

// --- The tools -----------------------------------------------------------------------------------

const SPECS = [
  {
    name: 'payware_introductions_create',
    annotations: CREATES,
    description: `Introduce a business customer of the institution to payware: payware answers with a link the institution sends to the customer through its own channels (payware emails no merchant). The link expires 30 days after creation.

**Endpoint:** POST /introductions -> 201 Created

**Two kinds:**
- **Invitation:** \`email\` and public company data only, signed with the main key. After the merchant registers, it asks the institution to confirm its accounts and its representative (see payware_introductions_list_confirmations).
- **Pre-confirmed:** the customer asked the institution first. Send \`accounts\`, \`representative\` and \`instruction\` together (any one of them makes it pre-confirmed and needs all three, else 400 ERR_INTRODUCTION_PRECONFIRMED_INCOMPLETE); the merchant registers with them already confirmed. ${KEY_NOTE}

${CALLBACK_NOTE} (Pre-confirmed only.)

${ENABLED_NOTE}

**Refusals:** 400 ERR_INVALID_LEGAL_FORM, ERR_CONFIRMATION_INSTRUCTION_INVALID, ERR_INVALID_IDEMPOTENCY_KEY, ERR_EMAIL_DOMAIN_NOT_FOUND (the domain of the email does not exist: check it for a typo); 409 ERR_INTRODUCTION_EXISTS (a pending introduction to this email), ERR_CONFIRMATION_ACCOUNT_NOT_AT_INSTITUTION (an account the institution does not hold), ERR_IDEMPOTENCY_KEY_IN_PROGRESS; 422 ERR_IDEMPOTENCY_KEY_REUSED.

**The link is in this answer only**: no list or get returns it. Next: payware_introductions_get to follow it.`,
    properties: { ...INTRODUCTION_FIELDS, idempotencyKey: IDEMPOTENCY_KEY },
    required: ['email'],
    request: (a) => {
      const body = pick(a, INTRODUCTION_FIELDS);
      return { method: 'POST', path: '/introductions', body, introductionsKey: isPreConfirmed(body), idempotencyKey: a.idempotencyKey };
    },
    present: (r) => presentIntroduction('Introduction created', r)
  },
  {
    name: 'payware_introductions_create_batch',
    annotations: CREATES,
    description: `Introduce 1 to 100 business customers in one call. Each row is an introduction as in payware_introductions_create.

**Endpoint:** POST /introductions/batch -> 200 with one result per row, in order: \`{"position": 0, "status": "CREATED", "introduction": {...}}\` with its link, or \`{"position": 1, "status": "FAILED", "error": "ERR_INTRODUCTION_EXISTS"}\` with one of the create codes. A failed row does not stop the others.

A batch with any pre-confirmed row is signed with the introductions key and passes one callback check for the whole batch. ${KEY_NOTE}

${ENABLED_NOTE} An empty batch, or one over 100 rows, is 400.

**The links are in this answer only.**`,
    properties: {
      introductions: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        description: '1 to 100 introductions, each with email and optionally the other fields of payware_introductions_create',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: INTRODUCTION_FIELDS,
          required: ['email']
        }
      },
      idempotencyKey: IDEMPOTENCY_KEY
    },
    required: ['introductions'],
    request: (a) => ({
      method: 'POST',
      path: '/introductions/batch',
      body: a.introductions,
      introductionsKey: Array.isArray(a.introductions) && a.introductions.some(isPreConfirmed),
      idempotencyKey: a.idempotencyKey
    }),
    present: (r) => {
      const rows = Array.isArray(r.data) ? r.data : [];
      const created = rows.filter(x => x.status === 'CREATED');
      const lines = rows.map(x => x.status === 'CREATED'
        ? `- #${x.position} CREATED: introduction ${x.introduction?.introductionId} for ${x.introduction?.email}\n  Link: ${x.introduction?.link ?? 'N/A'}`
        : `- #${x.position} FAILED: ${x.error}`);
      return [
        `✅ **Batch answered: ${created.length} created, ${rows.length - created.length} failed**`,
        ...signatureLines(r),
        '',
        ...lines,
        '',
        'Send each link to its customer through the institution\'s own channels; this answer is the only place payware returns them.',
        '',
        json(rows),
        '',
        `**Request ID:** ${r.requestId || 'N/A'}`
      ].join('\n');
    }
  },
  {
    name: 'payware_introductions_list',
    annotations: READS,
    description: `List the institution's introductions, newest first, without their links.

**Endpoint:** GET /introductions

Each row has introductionId, kind (INVITATION or PRE_CONFIRMED), status (PENDING invited, COMPLETED registered, EXPIRED or CANCELLED), activated (true once the merchant is active on payware), email, companyName, registeredId, createdVia (PORTAL or API), createdAt, expiresAt, completedAt and its confirmations.`,
    properties: {
      status: {
        type: 'array',
        items: { type: 'string', enum: INTRODUCTION_STATUSES },
        description: 'Filter by one or more statuses. Omit for all'
      },
      page: { type: 'integer', minimum: 0, description: 'Page, from 0. Default 0' },
      size: { type: 'integer', minimum: 1, maximum: 200, description: 'Rows per page, 1 to 200. Default 50' }
    },
    request: (a) => ({
      method: 'GET',
      path: '/introductions',
      query: [...repeated('status', a.status), ['page', a.page], ['size', a.size]]
    }),
    present: (r) => {
      const d = r.data ?? {};
      const rows = Array.isArray(d) ? d : (d.content ?? []);
      const meta = d.page ?? d;
      const list = rows.map(i => `- ${i.introductionId} ${i.email} - **${i.status}** (${i.kind})${i.activated ? ', active' : ''}${i.companyName ? ` - ${i.companyName}` : ''}`).join('\n');
      return [
        `**Introductions**${meta.totalElements !== undefined ? ` - ${meta.totalElements} in total, page ${(meta.number ?? 0) + 1} of ${Math.max(meta.totalPages ?? 1, 1)}` : ''}`,
        '',
        list || 'No introductions match this filter.',
        '',
        json(d),
        '',
        `**Request ID:** ${r.requestId || 'N/A'}`
      ].join('\n');
    }
  },
  {
    name: 'payware_introductions_get',
    annotations: READS,
    description: `Get one introduction with its confirmations, without its link.

**Endpoint:** GET /introductions/{introductionId}

404 ERR_INVITATION_NOT_FOUND: no introduction of the institution has this id.`,
    properties: { introductionId: INTRODUCTION_ID },
    required: ['introductionId'],
    request: (a) => ({ method: 'GET', path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}` }),
    present: (r) => presentIntroduction(`Introduction ${r.data?.introductionId ?? ''}`.trim(), r)
  },
  {
    name: 'payware_introductions_cancel',
    annotations: CHANGES,
    description: `Cancel a pending introduction: its link stops working and its open confirmation requests are cancelled. Cancelling one already cancelled answers 204 again.

**Endpoint:** DELETE /introductions/{introductionId} -> 204

404 ERR_INVITATION_NOT_FOUND; 409 ERR_INVITATION_NOT_PENDING (the merchant has registered from it, or it expired).`,
    properties: { introductionId: INTRODUCTION_ID },
    required: ['introductionId'],
    request: (a) => ({ method: 'DELETE', path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}` }),
    present: (r, a) => `✅ Introduction ${a.introductionId} cancelled: its link no longer works.\n\n**Request ID:** ${r.requestId || 'N/A'}`
  },
  {
    name: 'payware_introductions_reissue_link',
    annotations: COMMITS,
    description: `A new link for a pending introduction, at most three times. The old link stops working; the expiry does not move. The answer is the introduction with its new link, which no later read returns.

**Endpoint:** POST /introductions/{introductionId}/link

404 ERR_INVITATION_NOT_FOUND; 409 ERR_INVITATION_NOT_PENDING; 429 ERR_INVITATION_RESEND_LIMIT (reissued the most times allowed).`,
    properties: { introductionId: INTRODUCTION_ID },
    required: ['introductionId'],
    request: (a) => ({ method: 'POST', path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}/link` }),
    present: (r) => presentIntroduction('New link issued', r)
  },
  {
    name: 'payware_introductions_list_confirmations',
    annotations: READS,
    description: `What merchants asked the institution to confirm, and the decisions, oldest request first. Polling this is authoritative; the institution's event callbacks are sent once without retry.

**Endpoint:** GET /introductions/confirmations

Each row: confirmationId (to decline or withdraw), introductionId (to confirm), subject (ACCOUNT or REPRESENTATIVE), status (${CONFIRMATION_STATUSES.join(', ')}), iban and holderName (account), firstName and lastName (representative: as the merchant typed them while requested, as identified once confirmed), merchantCompanyName and merchantRegisteredId (the merchant as registered on payware, to check against the institution's records before confirming), decidedVia, requestedAt, decidedAt, withdrawnAt, disputedAt (UTC). DISPUTED: the merchant told payware it did not ask for the confirmation.

Then: payware_introductions_confirm_account or payware_introductions_confirm_representative, or payware_introductions_decline.`,
    properties: {
      status: {
        type: 'array',
        items: { type: 'string', enum: CONFIRMATION_STATUSES },
        description: 'Filter by one or more statuses. Default REQUESTED'
      },
      limit: { type: 'integer', minimum: 1, maximum: 500, description: 'Rows per page, at most 500. Default 100' },
      page: { type: 'integer', minimum: 0, description: 'Page, from 0. A page shorter than limit is the last' }
    },
    request: (a) => ({
      method: 'GET',
      path: '/introductions/confirmations',
      query: [...repeated('status', a.status), ['limit', a.limit], ['page', a.page]]
    }),
    present: (r) => {
      const rows = Array.isArray(r.data) ? r.data : [];
      const list = rows.map(c => `- ${c.subject} ${c.confirmationId} of introduction ${c.introductionId}: **${c.status}**${c.iban ? ` ${c.iban} (${c.holderName ?? ''})` : ''}${c.firstName ? ` ${c.firstName} ${c.lastName ?? ''}` : ''}${c.merchantCompanyName ? ` - merchant ${c.merchantCompanyName}${c.merchantRegisteredId ? ` (${c.merchantRegisteredId})` : ''}` : ''}`).join('\n');
      return [
        `**Confirmation requests: ${rows.length} on this page**`,
        '',
        list || 'Nothing matches this filter.',
        '',
        json(rows),
        '',
        `**Request ID:** ${r.requestId || 'N/A'}`
      ].join('\n');
    }
  },
  {
    name: 'payware_introductions_confirm_account',
    annotations: ADDS,
    description: `Confirm an account of a registered merchant: one the merchant asked about, or one of the customer's accounts the institution sends and confirms.

**Endpoint:** POST /introductions/{introductionId}/account-confirmations

${WARRANTY_NOTE}

${KEY_NOTE}

${CALLBACK_NOTE}

Send \`currencyCode\` for an account the institution sends; \`holderRegisteredId\`, when given, must be the company's. An exact repeat gets the stored result. The answer is the confirmation.

**Refusals:** 400 ERR_CONFIRMATION_INSTRUCTION_INVALID; 403 ERR_INTRODUCTIONS_NOT_ENABLED, ERR_INTRODUCTIONS_KEY_REQUIRED; 404 ERR_INVITATION_NOT_FOUND, ERR_CONFIRMATION_NOT_FOUND; 409 ERR_INTRODUCTION_NOT_COMPLETED (the merchant has not registered yet), ERR_CONFIRMATION_ACCOUNT_NOT_AT_INSTITUTION, ERR_CONFIRMATION_HOLDER_MISMATCH (the holder is not the merchant's company), ERR_CONFIRMATION_ALREADY_DECIDED; 503 ERR_INTRODUCTIONS_CALLBACK_CHECK_FAILED.`,
    properties: {
      introductionId: INTRODUCTION_ID,
      iban: { type: 'string', maxLength: 42, description: 'IBAN of the account' },
      holderName: { type: 'string', maxLength: 255, description: 'Account holder name as the institution holds it' },
      holderRegisteredId: { type: 'string', maxLength: 50, description: "Registration number of the holder; must be the company's when both are known" },
      currencyCode: { type: 'string', minLength: 3, maxLength: 3, description: 'ISO 4217 currency of the account, e.g. EUR. Required for an account the institution sends' },
      instruction: INSTRUCTION
    },
    required: ['introductionId', 'iban', 'holderName', 'instruction'],
    request: (a) => ({
      method: 'POST',
      path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}/account-confirmations`,
      body: pick(a, { iban: 1, holderName: 1, holderRegisteredId: 1, currencyCode: 1, instruction: 1 }),
      introductionsKey: true
    }),
    present: (r) => presentConfirmation('Account confirmed', r)
  },
  {
    name: 'payware_introductions_confirm_representative',
    annotations: ADDS,
    description: `Confirm that the institution identified the person and that the person represents the registered merchant's company.

**Endpoint:** POST /introductions/{introductionId}/representative-confirmation

${WARRANTY_NOTE}

${KEY_NOTE}

${CALLBACK_NOTE}

An exact repeat gets the stored result. The answer is the confirmation.

**Refusals:** 400 ERR_CONFIRMATION_INSTRUCTION_INVALID; 403 ERR_INTRODUCTIONS_NOT_ENABLED, ERR_INTRODUCTIONS_KEY_REQUIRED; 404 ERR_INVITATION_NOT_FOUND, ERR_CONFIRMATION_NOT_FOUND; 409 ERR_INTRODUCTION_NOT_COMPLETED (the merchant has not registered yet), ERR_CONFIRMATION_ALREADY_DECIDED; 503 ERR_INTRODUCTIONS_CALLBACK_CHECK_FAILED.`,
    properties: {
      introductionId: INTRODUCTION_ID,
      firstName: { type: 'string', maxLength: 100, description: 'First name as the institution identified the person' },
      lastName: { type: 'string', maxLength: 100, description: 'Last name as the institution identified the person' },
      instruction: INSTRUCTION
    },
    required: ['introductionId', 'firstName', 'lastName', 'instruction'],
    request: (a) => ({
      method: 'POST',
      path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}/representative-confirmation`,
      body: pick(a, { firstName: 1, lastName: 1, instruction: 1 }),
      introductionsKey: true
    }),
    present: (r) => presentConfirmation('Representative confirmed', r)
  },
  {
    name: 'payware_introductions_decline',
    annotations: CHANGES,
    description: `Decline a confirmation request the customer refused or that the institution cannot confirm. The merchant is told only that it was declined. Either key may be used; this one signs with the main key.

**Endpoint:** POST /introductions/account-confirmations/{confirmationId}/decline, or /introductions/representative-confirmations/{confirmationId}/decline for subject REPRESENTATIVE

404 ERR_CONFIRMATION_NOT_FOUND; 409 ERR_CONFIRMATION_ALREADY_DECIDED. The answer is the confirmation.`,
    properties: { subject: SUBJECT, confirmationId: CONFIRMATION_ID },
    required: ['subject', 'confirmationId'],
    request: (a) => ({ method: 'POST', path: `/introductions/${subjectPath(a.subject)}/${pathSegment(a.confirmationId, 'confirmationId')}/decline` }),
    present: (r) => presentConfirmation('Request declined', r)
  },
  {
    name: 'payware_introductions_withdraw',
    annotations: CHANGES,
    description: `Withdraw a confirmation the institution gave. For an account, payware stops paying out to it; for the representative, the withdrawal is recorded and shown. Either key may be used; this one signs with the main key.

**Endpoint:** POST /introductions/account-confirmations/{confirmationId}/withdraw, or /introductions/representative-confirmations/{confirmationId}/withdraw for subject REPRESENTATIVE

404 ERR_CONFIRMATION_NOT_FOUND; 409 ERR_CONFIRMATION_ALREADY_DECIDED (it is not confirmed). The answer is the confirmation.`,
    properties: {
      subject: SUBJECT,
      confirmationId: CONFIRMATION_ID,
      reason: { type: 'string', maxLength: 255, description: 'Optional reason, at most 255 characters' }
    },
    required: ['subject', 'confirmationId'],
    request: (a) => ({
      method: 'POST',
      path: `/introductions/${subjectPath(a.subject)}/${pathSegment(a.confirmationId, 'confirmationId')}/withdraw`,
      ...(a.reason !== undefined && a.reason !== null && a.reason !== '' && { body: { reason: a.reason } })
    }),
    present: (r) => presentConfirmation('Confirmation withdrawn', r)
  },
  {
    name: 'payware_introductions_sandbox_registration',
    annotations: CREATES,
    sandboxOnly: true,
    description: `Sandbox only: play the merchant registering from an introduction and asking the institution to confirm, so the confirmation tools can be tested. The merchant registers without an account: send the customer's account with payware_introductions_confirm_account. Always calls the sandbox; production answers 404.

**Endpoint:** POST /introductions/{introductionId}/sandbox-registration -> 201

404 ERR_INVITATION_NOT_FOUND; 409 ERR_INVITATION_NOT_PENDING or ERR_INTRODUCTION_COMPANY_EXISTS.

Next: payware_introductions_list_confirmations shows the requests.`,
    properties: { introductionId: INTRODUCTION_ID },
    required: ['introductionId'],
    request: (a) => ({ method: 'POST', path: `/introductions/${pathSegment(a.introductionId, 'introductionId')}/sandbox-registration` }),
    present: (r, a) => [
      `✅ **Sandbox merchant registered from introduction ${a.introductionId}**`,
      '',
      json(r.data ?? {}),
      '',
      'Next: payware_introductions_list_confirmations shows what it asks the institution to confirm.',
      '',
      `**Request ID:** ${r.requestId || 'N/A'}`
    ].join('\n')
  }
];

/** The path segment of a confirmation's subject. */
function subjectPath(subject) {
  if (subject === 'ACCOUNT') return 'account-confirmations';
  if (subject === 'REPRESENTATIVE') return 'representative-confirmations';
  throw new Error(`subject must be ACCOUNT or REPRESENTATIVE, not ${JSON.stringify(subject)}`);
}

export const introductionsTools = SPECS.map(define);
