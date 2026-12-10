# payware plugin

This plugin connects Claude Code to the payware API, so you can build, test and run a payware integration by asking for it in plain language: create and follow payments, manage products and shops, run reports, simulate callbacks and generate signed example programs. It is for developers at merchants and software vendors (ISVs) who integrate with payware, and for buying agents that prepare a purchase from a payware payment link for a person, who then pays in their own banking app.

payware is the transaction resolution network for account-to-account (A2A) payments. The payer pays from their own bank or wallet app, alongside the cards a shop already accepts.

## Who can use it

| Role | What you can do | What you need |
|---|---|---|
| Merchant | Create, follow and cancel payments; products, shops, payment QR codes and NFC points; reports and logs; simulate callbacks | A payware business account, your Partner ID and your private key: the sandbox key to integrate, the production key to work live |
| ISV | Everything a merchant can, for the merchants that work with you; merchant onboarding and OAuth2 tokens | A payware ISV account, your Partner ID, your sandbox or production private key, and your OAuth2 client ID and secret |
| Payer (buying agent) | Read a payware payment link, check its price and delivery, open a purchase session and follow it until it is paid | Nothing: no account and no keys |

Payment institutions do not use this plugin. They connect to payware under their own agreement and install the server from npm, as described in the [main README](https://github.com/payware/mcp-server#readme).

## Getting a sandbox account

Register your business at [my.payware.eu](https://my.payware.eu/). Every business account gets sandbox credentials automatically: your Partner ID and your sandbox key pairs are in the portal under `Settings`. The [Sandbox page](https://kb.payware.eu/sandbox) explains the environment. A Personal account has no API access, so it cannot use the merchant or ISV role.

## Installing

Install the plugin from the Claude directory, or in Claude Code from this repository:

```
/plugin install payware --marketplace payware/mcp-server
```

When you enable it, Claude Code asks for:

- **Partner type**: `merchant`, `isv` or `payer`.
- **Partner ID**: from the portal (not needed for `payer`).
- **Sandbox private key file**: the private key you took from the portal, `Settings`, `Sandbox` (not needed for `payer`).
- **Sandbox key ID** (optional): the key's `kid`, needed once you hold more than one active sandbox key.
- **Production private key file** (optional): only when you work live, the private key whose public key you registered with payware. Leave it empty to work in the sandbox only.
- **Production key ID** (optional): the production key's `kid`, needed once you hold more than one active production key.
- **OAuth2 client ID and secret** (ISV only). The secret is stored in your system's credential store.
- **Toolsets** (optional): a comma-separated list such as `transactions,products` to load fewer tools. Empty loads every tool of your partner type.

Your keys stay on your computer. You can change any of these later with `/plugin`.

## Sandbox and production

Every tool works in the sandbox unless you ask for production. Use the sandbox to build and test your integration, and production for your real operations once your account is live and you have added your production key. Before Claude creates, changes or cancels anything in production, it tells you what will happen and waits for your confirmation, and Claude Code asks your permission before each tool call unless you have allowed that tool yourself.

## Try it

- "Create a sandbox payment of 25.00 EUR for order 1042 and tell me when it is paid."
- "Show me yesterday's production payments for my Sofia shop."
- "List my products in the sandbox and add a product called Espresso priced 2.50 EUR."
- "Write a Python program that creates a payment against the payware sandbox, signed with my key."
- "Simulate the callback my server would receive for that payment, so I can test my endpoint."
- As a payer: "What does this payment link sell, and what does delivery to Bulgaria cost? https://go-sandbox.payware.eu/..."

## What the plugin runs and where data goes

- The plugin starts the open-source payware MCP server, `@payware/mcp-server`, from npm at the exact version the plugin names, through `npx`. It needs Node.js 18 or later, and `npx` downloads the package from `registry.npmjs.org`. The package ships a lock file, so every install gets the dependency tree payware tested. The source is in this repository.
- The server talks only to payware: the API at `sandbox.payware.eu` and, once you add a production key, `api.payware.eu`, the recognition API at `soundbite-sandbox.payware.eu` and `soundbite.payware.eu`, and the payment link hosts `go-sandbox.payware.eu` and `go.payware.eu`. It sends no data anywhere else and collects no usage statistics.
- Your private key never leaves your computer. The server reads it from the file you name and signs each request locally; the key is never sent to payware or shown to Claude.
- What a tool returns, for example a payment's status and amount, becomes part of your conversation with Claude, which your own agreement with Anthropic covers.
- A payer never pays through this plugin. The person approves every payment in their own banking app. Reading payment links and opening purchase sessions are governed by the [Payment Link Terms](https://legal.payware.eu/en/payment-link-terms).

## Privacy, terms and support

- Privacy: [payware Privacy Notice](https://legal.payware.eu/en/privacy-notice)
- Terms: use of the payware API and the sandbox is governed by the terms at [legal.payware.eu](https://legal.payware.eu/), and the payer role by the [Payment Link Terms](https://legal.payware.eu/en/payment-link-terms). The plugin and the server are MIT licensed, see [LICENSE](LICENSE).
- Documentation: [kb.payware.eu](https://kb.payware.eu/)
- Support: support@payware.eu
- Security: report a vulnerability privately as described in [SECURITY.md](https://github.com/payware/mcp-server/blob/main/SECURITY.md).
