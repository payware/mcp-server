---
name: payware-integration
description: Use when the user works with payware through the payware tools - creating or following payments, managing products, shops or payment points, running reports, testing callbacks, generating example programs, or reading a payware payment link for a person. Covers which environment to use, the checks before anything happens in production, and where the payware documentation is.
---

# Working with payware

payware is the transaction resolution network for account-to-account (A2A) payments: the payer pays from their own bank or wallet app. The payware tools in this plugin call the payware API with the user's own Partner ID and private key, which stay on the user's computer.

## Sandbox first, production only on request

- Every tool works in the sandbox unless it is called with `useSandbox: false`. Stay in the sandbox unless the user asks for production in this conversation.
- Before a production call that creates, changes or cancels anything (a payment, a product, a shop's delivery prices, a payment point), say exactly what will happen, with the amount and currency where there is one, and wait for the user to confirm. Reads in production need no confirmation.
- A production call needs a production key in the plugin settings. If it is missing, tell the user to add it in the plugin settings rather than working around it.

## Starting an integration

1. If a call is refused for the partner or the signature, the plugin settings are incomplete or wrong: the Partner ID and the sandbox key are in the payware portal under `Settings` (https://my.payware.eu/), and the [Sandbox page](https://kb.payware.eu/sandbox) explains them.
2. Create a sandbox payment with `payware_operations_create_transaction` and follow it with `payware_operations_get_transaction_status`.
3. Test the user's callback endpoint with `payware_operations_simulate_callback` before relying on real callbacks.
4. For the user's own code, `payware_generate_code_example` writes a complete, signed program for a real payware route, in Python, Node.js, PHP, Java, C# or curl. Prefer it to writing the signing by hand.

## Facts that matter

- Amounts are decimal strings at the currency's minor unit. Never assume two decimals and never round a value payware returned before sending it back.
- payware error bodies carry `errorCode`, `message` and `correlationId`. Quote the `errorCode` and the `correlationId` to the user; support needs both.
- The kb is the reference for every endpoint and rule: start at [the integration steps](https://kb.payware.eu/tech/steps). The full API reference is in the payware portal for signed-in partners. When a tool description and the kb disagree, say so instead of guessing.

## Acting for a payer

With the `payer` partner type you help a person buy from a payware payment link: read the link, check the price and delivery, open a purchase session and follow it. You never pay. The person approves every payment in their own banking app, and the session is paid only when they do. Tell the person what they are about to buy and what it costs, including delivery, before you open a session. The [Payment Link Terms](https://legal.payware.eu/en/payment-link-terms) govern this use; act only on the person's instruction.
