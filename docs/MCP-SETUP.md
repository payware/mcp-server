# payware MCP Server Configuration

This document explains how to configure the payware MCP server for use with Claude Code or other MCP clients.

## Configuration Files

### 1. `mcp-config.json` - Simple Configuration
Basic MCP server configuration for Claude Code:

```json
{
  "mcpServers": {
    "payware": {
      "command": "node",
      "args": ["src/index.js"],
      "cwd": "."
    }
  }
}
```

### 2. `payware-mcp-config.json` - Production Configuration
Enhanced configuration with environment variables:

```json
{
  "mcpServers": {
    "payware": {
      "command": "node",
      "args": ["src/index.js"],
      "cwd": "/path/to/mcp",
      "env": {
        "NODE_ENV": "production"
      }
    }
  }
}
```

### 3. `claude-code-config.json` - Full Documentation
Complete configuration with metadata and documentation.

## Setup Instructions

### For Claude Code Users

1. **Choose Configuration File**
   - Use `mcp-config.json` for simple setup
   - Use `payware-mcp-config.json` for production
   - Use `claude-code-config.json` for full documentation

2. **Configure Claude Code**
   - Copy the chosen configuration to your Claude Code MCP settings
   - Update the `cwd` path to match your payware MCP server location
   - Ensure Node.js is available in your PATH

3. **Start payware MCP Server**
   ```bash
   cd /path/to/payware/mcp
   npm install
   node src/index.js
   ```

4. **Test Connection**
   - Open Claude Code
   - Try using `payware_generate_code_example` tool
   - Verify the server responds correctly

### Environment Setup

Create a `.env` file in the payware MCP directory:

```env
# API Configuration
PAYWARE_SANDBOX_URL=https://sandbox.payware.eu/api
PAYWARE_PRODUCTION_URL=https://api.payware.eu/api
# Soundbite recognition (payment institutions; optional, these are the defaults)
PAYWARE_SOUNDBITE_SANDBOX_URL=https://soundbite-sandbox.payware.eu/api
PAYWARE_SOUNDBITE_PRODUCTION_URL=https://soundbite.payware.eu/api

# Partner Configuration (set these for testing)
PAYWARE_PARTNER_ID=your_partner_id
PAYWARE_SANDBOX_PRIVATE_KEY_PATH=keys/sandbox-private-key.pem
PAYWARE_PRODUCTION_PRIVATE_KEY_PATH=keys/production-private-key.pem

# Payment institutions using merchant introductions (optional): the separate introductions key
# registered under Business Settings > Merchant invitations, and its kid. It signs confirmations and
# pre-confirmed introductions; without it those tools refuse before sending, and nothing else changes.
PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH=keys/sandbox-introductions-private-key.pem
PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID=

# Server Configuration
NODE_ENV=development
```

### Choosing toolsets

`PAYWARE_MCP_TOOLSETS` limits the tools the server offers to the groups you name, which keeps the assistant's context small. Unset, or `all`, loads every tool.

| Toolset | Tools |
|:-|:-|
| `auth` | Keys, JWTs and, for ISVs, OAuth2 tokens |
| `transactions` | Create, process, finalize, cancel and look up transactions, and simulate callbacks |
| `products` | Products, price schedules, audio and product images |
| `placements` | Campaigns, placements, airing rules and the airing calendar |
| `categories` | The merchant's own categories for products, shops, campaigns and placements |
| `data` | Reports and exports |
| `logs` | API logs (Premium) |
| `poi` | Points of interaction: terminals, their prices and QR codes (merchants, and ISVs for them) |
| `shops` | Shop codes |
| `onboarding` | Merchant invitations: an ISV's, with the reference data their forms need, and a payment institution's merchant introductions |
| `utils` | Code samples, documentation, request formatting and server information |
| `payer` | A buying agent: read payment links, price them, create purchase sessions and watch a payment (partner type `payer`, no keys) |

Example: `PAYWARE_MCP_TOOLSETS=products,placements,shops`. Names are case-insensitive. An unknown name is ignored with a warning on stderr, which MCP clients keep in their server log, and if no name is known every tool loads. A tool outside the chosen toolsets is neither listed nor callable. This is not access control: what a call may do is still decided by payware for your partner account.

## Limiting the partner types

`PAYWARE_ALLOWED_PARTNER_TYPES` names, comma-separated, the partner types an installation may start as; with any other `PAYWARE_PARTNER_TYPE` the server does not start. Unset allows every type. A server started by the Claude Code plugin in `claude-plugin/` (which passes its settings as `CLAUDE_PLUGIN_OPTION_*` variables) takes those settings over any `PAYWARE_*` value from the shell or a `.env` file, and allows only `merchant,isv,payer` whatever this variable says. A `PAYWARE_*` variable that is empty, or that still holds an unexpanded `${...}` placeholder, counts as unset.

## Running the payer and the bank against a local server

A buying agent needs no partner ID and no key. Set `PAYWARE_PARTNER_TYPE=payer` and, for a payware server on your machine, `PAYWARE_LINKS_BASE_URL=http://localhost:8080` (the server serves `/links/**` itself). Without that variable the payer uses `https://go-sandbox.payware.eu`, or `https://go.payware.eu` when a tool is called with `useSandbox: false`.

A payment institution, the bank that approves what the agent set up, is a second entry of the same server: `PAYWARE_PARTNER_TYPE=payment_institution`, its `PAYWARE_PARTNER_ID`, its private key in `PAYWARE_SANDBOX_PRIVATE_KEY_PATH` and `PAYWARE_SANDBOX_URL=http://localhost:8080/api`. Both go into one client configuration:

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

Flow: the payer reads the link (`payware_payer_read_link`) and creates a session (`payware_payer_create_session`), which returns a `pa` id and a link. The bank reads the `pa` id (`payware_operations_get_transaction_status`), processes it with `amount` equal to the session `total` (`payware_operations_process_transaction`) and finalizes it with `EXECUTING` and then `CONFIRMED` (`payware_operations_finalize_transaction`). The payer follows it with `payware_payer_watch` until `PAID`. Payment links are real only on `go.payware.eu` and `paywa.re` (`go-sandbox.payware.eu` and `sandbox.paywa.re` for the sandbox, `localhost` for local development).

## Available Tools

### 1. `payware_generate_code_example`
Generate production-ready code examples for payware API integration.

**Parameters:**
- `operation`: API operation (create_transaction, get_product, etc.)
- `language`: Programming language (python, nodejs, php, java, csharp, curl)
- `partner_type`: Partner type (merchant, isv, payment_institution)
- `include_comments`: Include detailed comments (default: true)
- `include_error_handling`: Include error handling (default: true)

**Example:**
```javascript
payware_generate_code_example({
  operation: "create_transaction",
  language: "python",
  partner_type: "merchant"
})
```

### 2. `payware_generate_documentation`
Generate comprehensive integration documentation.

**Parameters:**
- `language`: Programming language focus
- `partner_type`: Partner type for documentation scope

**Example:**
```javascript
payware_generate_documentation({
  language: "nodejs",
  partner_type: "merchant"
})
```

## Supported Features

- **Code examples**: every operation `payware_generate_documentation` lists, in python, nodejs, php, java, csharp and curl
- **4 Partner Types**: merchant, isv, payment_institution and payer
- **JWT Authentication**: RS256, with `contentSha256` (SHA-256 of the exact body sent) in the JWT header for POST, PUT and PATCH
- **Error Handling**: the examples report a failed status and a network error

## Troubleshooting

### Common Issues

1. **"Command not found: node"**
   - Ensure Node.js is installed and in PATH
   - Update `command` in config to full path: `/usr/bin/node`

2. **"Cannot find module"**
   - Run `npm install` in the payware MCP directory
   - Check that `cwd` path is correct in configuration

3. **"Server not responding"**
   - Verify the server starts without errors
   - Review server logs for error messages

### Verification Steps

1. **Manual Server Test**
   ```bash
   cd /path/to/payware/mcp
   node src/index.js
   # Should start without errors
   ```

2. **MCP Protocol Test**
   ```bash
   # Test MCP communication (if tools available)
   echo '{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}' | node src/index.js
   ```

3. **Claude Code Integration Test**
   - Add server to Claude Code settings
   - Open new conversation
   - Try: `payware_generate_code_example({operation: "authentication", language: "python"})`

## Support

For issues with MCP server configuration or integration:

1. Check server logs for error messages
2. Verify Node.js and npm versions
3. Ensure all dependencies are installed
4. Test with simple configuration first
5. Review Claude Code MCP documentation

## Security Notes

- Store private keys securely outside the repository
- Use environment variables for sensitive configuration
- Test with sandbox environment before production
- Regularly rotate API credentials and private keys

---

**Compatible with**: Claude Code and other MCP clients