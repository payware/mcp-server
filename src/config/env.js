/**
 * Environment configuration for payware MCP server
 * Supports different partner types: merchant, isv, payment_institution, payer
 */

// Suppress dotenv informational messages that interfere with MCP JSON-RPC transport
process.env.DOTENV_CONFIG_QUIET = 'true';

import { config } from 'dotenv';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Load environment variables from .env file (silent mode for MCP compatibility)
config({ debug: false });

/**
 * Drop PAYWARE_* variables that are empty or still hold an unexpanded `${...}` placeholder, so that
 * everything below sees them as unset. A client that fills the variables from its own settings, such as
 * the Claude Code plugin in claude-plugin/ with `${user_config.KEY}`, may pass an optional setting the
 * user left empty as "" or as the placeholder text itself; either would otherwise be read as a key path,
 * key ID or client secret and fail later with a confusing error.
 * @param {Object} env - The environment to clean, process.env by default
 * @returns {string[]} The names of the variables dropped
 */
export function dropUnsetPaywareVariables(env = process.env) {
  const dropped = [];
  for (const name of Object.keys(env)) {
    if (!name.startsWith('PAYWARE_')) continue;
    const value = (env[name] ?? '').trim();
    if (value === '' || /^\$\{[^}]*\}$/.test(value)) {
      delete env[name];
      dropped.push(name);
    }
  }
  return dropped;
}

/**
 * The settings of the Claude Code plugin in claude-plugin/, by the user_config key the plugin declares,
 * and the PAYWARE_ variable each one sets. The Claude directory passes a plugin setting to an MCP server
 * only as CLAUDE_PLUGIN_OPTION_<KEY> and refuses fixed values in the plugin's .mcp.json, so the plugin's
 * launch config passes these names and the server reads them here.
 */
export const PLUGIN_OPTIONS = Object.freeze({
  partner_type: 'PAYWARE_PARTNER_TYPE',
  partner_id: 'PAYWARE_PARTNER_ID',
  sandbox_private_key: 'PAYWARE_SANDBOX_PRIVATE_KEY_PATH',
  sandbox_key_id: 'PAYWARE_SANDBOX_KEY_ID',
  production_private_key: 'PAYWARE_PRODUCTION_PRIVATE_KEY_PATH',
  production_key_id: 'PAYWARE_PRODUCTION_KEY_ID',
  oauth_client_id: 'PAYWARE_OAUTH_CLIENT_ID',
  oauth_client_secret: 'PAYWARE_OAUTH_CLIENT_SECRET',
  toolsets: 'PAYWARE_MCP_TOOLSETS'
});

/** The partner types a plugin installation may start as: the payment institution role stays on npm. */
export const PLUGIN_PARTNER_TYPES = 'merchant,isv,payer';

/** The variable through which the plugin passes the setting with this user_config key. */
export const pluginOptionVariable = (key) => `CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`;

/**
 * When the server was started by the plugin (any CLAUDE_PLUGIN_OPTION_ variable of PLUGIN_OPTIONS is
 * present), copy each plugin setting to its PAYWARE_ variable, overriding a value from the shell or a
 * .env file, since the user set it in the plugin, and fix PAYWARE_ALLOWED_PARTNER_TYPES to
 * PLUGIN_PARTNER_TYPES whatever the environment says. An empty or unexpanded setting is then dropped by
 * dropUnsetPaywareVariables like any other. Without plugin variables nothing changes.
 * @param {Object} env - The environment, process.env by default
 * @returns {boolean} Whether the plugin's settings were applied
 */
export function applyPluginOptions(env = process.env) {
  const keys = Object.keys(PLUGIN_OPTIONS);
  if (!keys.some((key) => pluginOptionVariable(key) in env)) return false;
  for (const key of keys) {
    const name = pluginOptionVariable(key);
    if (name in env) env[PLUGIN_OPTIONS[key]] = env[name];
  }
  env.PAYWARE_ALLOWED_PARTNER_TYPES = PLUGIN_PARTNER_TYPES;
  return true;
}

applyPluginOptions();
dropUnsetPaywareVariables();

// Valid partner types
const VALID_PARTNER_TYPES = ['merchant', 'isv', 'payment_institution', 'payer'];
const DEFAULT_PARTNER_TYPE = 'merchant';

/**
 * Get partner ID from environment
 * @returns {string} Partner ID
 * @throws {Error} If partner ID is not configured
 */
export function getPartnerId() {
  const partnerId = process.env.PAYWARE_PARTNER_ID;
  if (!partnerId) {
    throw new Error('PAYWARE_PARTNER_ID environment variable is required');
  }
  return partnerId;
}

/**
 * Get private key from environment-specified path
 * @param {boolean} useSandbox - Whether to use sandbox environment
 * @returns {string} Private key content
 * @throws {Error} If private key path is not configured or file cannot be read
 */
export function getPrivateKey(useSandbox = true) {
  let privateKeyPath;

  if (useSandbox) {
    privateKeyPath = process.env.PAYWARE_SANDBOX_PRIVATE_KEY_PATH;
  } else {
    privateKeyPath = process.env.PAYWARE_PRODUCTION_PRIVATE_KEY_PATH;
  }

  if (!privateKeyPath) {
    const envVar = useSandbox ? 'PAYWARE_SANDBOX_PRIVATE_KEY_PATH' : 'PAYWARE_PRODUCTION_PRIVATE_KEY_PATH';
    throw new Error(`${envVar} environment variable is required`);
  }

  try {
    // Resolve path relative to project root
    const fullPath = resolve(privateKeyPath);
    const privateKey = readFileSync(fullPath, 'utf8');
    return privateKey;
  } catch (error) {
    throw new Error(`Cannot read private key from ${privateKeyPath}: ${error.message}`);
  }
}

/**
 * Get sandbox base URL from environment (with default)
 * @returns {string} Sandbox base URL
 */
export function getSandboxUrl() {
  return process.env.PAYWARE_SANDBOX_URL || 'https://sandbox.payware.eu/api';
}

/**
 * Get production base URL from environment (with default)
 * @returns {string} Production base URL
 */
export function getProductionUrl() {
  return process.env.PAYWARE_PRODUCTION_URL || 'https://api.payware.eu/api';
}

/** The API base URL, with /api, of one environment. */
export function getApiUrl(useSandbox = true) {
  return useSandbox ? getSandboxUrl() : getProductionUrl();
}

/**
 * The base URL of the /oauth2 endpoints, which are served at the host root, not under /api. The
 * origin of the API URL: `apiUrl.replace('/api', '')` replaced the /api inside "//api.payware.eu" and
 * gave https:/.payware.eu/api for production.
 */
export function getOAuthBaseUrl(useSandbox = true) {
  return new URL(getApiUrl(useSandbox)).origin;
}

/**
 * The base URL, with /api, of soundbite recognition, which has its own host: the API hosts refuse it
 * with 421 ERR_SOUNDBITE_HOST (kb financial-institution/api, "Host and connection").
 */
export function getSoundbiteUrl(useSandbox = true) {
  return useSandbox
    ? process.env.PAYWARE_SOUNDBITE_SANDBOX_URL || 'https://soundbite-sandbox.payware.eu/api'
    : process.env.PAYWARE_SOUNDBITE_PRODUCTION_URL || 'https://soundbite.payware.eu/api';
}

/**
 * The base URL of the public link host, which serves /links/** (lookup and purchase sessions). It has
 * no /api suffix and needs no key: a payer reads and buys through it without credentials.
 *
 * PAYWARE_LINKS_BASE_URL overrides both environments. Against a local server it is the server itself
 * (http://localhost:8080), which serves /links/** directly; in production the host is go.payware.eu,
 * where nginx maps /{id} to /links/{id} and the same /links/... paths are served as well.
 */
export function getLinksUrl(useSandbox = true) {
  const override = (process.env.PAYWARE_LINKS_BASE_URL || '').trim();
  if (override) {
    return override.replace(/\/+$/, '');
  }
  return useSandbox ? 'https://go-sandbox.payware.eu' : 'https://go.payware.eu';
}

/**
 * The key ID (kid) to send with a private key: PAYWARE_SANDBOX_KEY_ID for the sandbox key file's key,
 * PAYWARE_PRODUCTION_KEY_ID for the production one's, otherwise none.
 *
 * Matched by the key's content, not by the environment the caller names, so a key passed as an argument
 * never carries the other file's kid. payware needs the kid once a partner holds more than one active key;
 * with a single key it may be left out, and a kid that names no key of the partner is refused.
 * @param {string} privateKey - The private key about to sign
 * @returns {string|undefined} The key ID, or undefined when none is configured for this key
 */
export function keyIdForPrivateKey(privateKey) {
  if (!privateKey) return undefined;
  const text = (pem) => pem.replace(/\s+/g, '');
  const wanted = text(privateKey);
  for (const useSandbox of [true, false]) {
    const kid = (process.env[useSandbox ? 'PAYWARE_SANDBOX_KEY_ID' : 'PAYWARE_PRODUCTION_KEY_ID'] || '').trim();
    if (!kid) continue;
    const configured = getPrivateKeySafe(useSandbox);
    if (configured && text(configured) === wanted) return kid;
  }
  return undefined;
}

/** The environment variable that holds the private key path of one environment, for error texts. */
export function privateKeyVariable(useSandbox = true) {
  return useSandbox ? 'PAYWARE_SANDBOX_PRIVATE_KEY_PATH' : 'PAYWARE_PRODUCTION_PRIVATE_KEY_PATH';
}

/**
 * The environment variable that holds the path of an institution's introductions key for one environment.
 *
 * The introductions key is an institution's second key, registered in the payware portal under Business
 * Settings > Merchant invitations. payware accepts it only on /api/introductions/**, and only it signs a
 * confirmation or a pre-confirmed introduction (kb tech/financial-institution/merchant-introductions-api).
 * It is optional: without it the other introductions calls still work with the main key.
 */
export function introductionsKeyVariable(useSandbox = true) {
  return useSandbox ? 'PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH' : 'PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH';
}

/**
 * The introductions private key of one environment, or undefined when its variable is unset.
 * @param {boolean} useSandbox - Whether to use the sandbox environment
 * @returns {string|undefined} The key in PEM form
 * @throws {Error} When the variable is set but the file cannot be read, so a wrong path is not taken for no key
 */
export function getIntroductionsPrivateKey(useSandbox = true) {
  const variable = introductionsKeyVariable(useSandbox);
  const keyPath = process.env[variable];
  if (!keyPath) return undefined;
  try {
    return readFileSync(resolve(keyPath), 'utf8');
  } catch (error) {
    throw new Error(`Cannot read the introductions key from ${keyPath} (${variable}): ${error.message}`);
  }
}

/**
 * The key ID (kid) of the introductions key of one environment: PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID or
 * PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID, otherwise none. The portal gives the introductions key its own
 * kid; the main key's kid names no introductions key and would be refused.
 * @param {boolean} useSandbox - Whether to use the sandbox environment
 * @returns {string|undefined} The key ID
 */
export function introductionsKeyId(useSandbox = true) {
  const kid = (process.env[useSandbox ? 'PAYWARE_SANDBOX_INTRODUCTIONS_KEY_ID' : 'PAYWARE_PRODUCTION_INTRODUCTIONS_KEY_ID'] || '').trim();
  return kid || undefined;
}

/**
 * Get environment configuration object
 * @returns {Object} Configuration object with all environment settings
 */
export function getEnvironmentConfig() {
  return {
    partnerId: getPartnerId(),
    sandboxPrivateKeyPath: process.env.PAYWARE_SANDBOX_PRIVATE_KEY_PATH,
    productionPrivateKeyPath: process.env.PAYWARE_PRODUCTION_PRIVATE_KEY_PATH,
    sandboxUrl: getSandboxUrl(),
    productionUrl: getProductionUrl(),
    hasSandboxPrivateKey: !!process.env.PAYWARE_SANDBOX_PRIVATE_KEY_PATH,
    hasProductionPrivateKey: !!process.env.PAYWARE_PRODUCTION_PRIVATE_KEY_PATH,
    sandboxKeyId: process.env.PAYWARE_SANDBOX_KEY_ID || null,
    productionKeyId: process.env.PAYWARE_PRODUCTION_KEY_ID || null,
    hasSandboxIntroductionsKey: !!process.env.PAYWARE_SANDBOX_INTRODUCTIONS_PRIVATE_KEY_PATH,
    hasProductionIntroductionsKey: !!process.env.PAYWARE_PRODUCTION_INTRODUCTIONS_PRIVATE_KEY_PATH,
    configuredAt: new Date().toISOString()
  };
}

/**
 * Get partner ID safely (returns undefined if not configured)
 * @returns {string|undefined} Partner ID or undefined
 */
export function getPartnerIdSafe() {
  try {
    return getPartnerId();
  } catch (error) {
    return undefined;
  }
}

/**
 * Get private key safely (returns undefined if not configured)
 * @param {boolean} useSandbox - Whether to use sandbox environment
 * @returns {string|undefined} Private key content or undefined
 */
export function getPrivateKeySafe(useSandbox = true) {
  try {
    return getPrivateKey(useSandbox);
  } catch (error) {
    return undefined;
  }
}

/**
 * Get partner type from environment
 * @returns {string} Partner type (merchant, isv, payment_institution, or payer)
 */
export function getPartnerType() {
  const partnerType = process.env.PAYWARE_PARTNER_TYPE || DEFAULT_PARTNER_TYPE;

  if (!VALID_PARTNER_TYPES.includes(partnerType)) {
    throw new Error(`Invalid partner type: ${partnerType}. Valid types: ${VALID_PARTNER_TYPES.join(', ')}`);
  }

  const allowed = getAllowedPartnerTypes();
  if (allowed && !allowed.includes(partnerType)) {
    throw new Error(`Partner type ${partnerType} is not available in this installation. Available: ${allowed.join(', ')}`);
  }

  return partnerType;
}

/**
 * The partner types this installation may start as, from PAYWARE_ALLOWED_PARTNER_TYPES (comma-separated),
 * or null when it is unset, which allows every type. A server started by the Claude Code plugin has it set to
 * merchant,isv,payer by applyPluginOptions:
 * the payment institution role stays available to institutions that install the server from npm. A name
 * that is not a partner type is ignored; a list with no valid name allows nothing, so a typo can never
 * widen what an installation may do.
 * @returns {string[]|null} The allowed partner types, or null for all
 */
export function getAllowedPartnerTypes() {
  const raw = process.env.PAYWARE_ALLOWED_PARTNER_TYPES;
  if (raw === undefined) return null;
  return raw.split(',').map((name) => name.trim()).filter((name) => VALID_PARTNER_TYPES.includes(name));
}

/**
 * Get partner type safely (returns default if not configured)
 * @returns {string} Partner type or default
 */
export function getPartnerTypeSafe() {
  try {
    return getPartnerType();
  } catch (error) {
    return DEFAULT_PARTNER_TYPE;
  }
}

/**
 * Check if current partner type is ISV
 * @returns {boolean} True if partner type is ISV
 */
export function isISV() {
  return getPartnerTypeSafe() === 'isv';
}

/**
 * Check if current partner type is Payment Institution
 * @returns {boolean} True if partner type is Payment Institution
 */
export function isPaymentInstitution() {
  return getPartnerTypeSafe() === 'payment_institution';
}

/**
 * Check if current partner type is Payer (a buying agent: no keys, public link host only)
 * @returns {boolean} True if partner type is Payer
 */
export function isPayer() {
  return getPartnerTypeSafe() === 'payer';
}

/**
 * Check if current partner type is Merchant
 * @returns {boolean} True if partner type is Merchant
 */
export function isMerchant() {
  return getPartnerTypeSafe() === 'merchant';
}

/**
 * Get OAuth2 client ID for ISV partners
 * @returns {string|undefined} OAuth2 client ID
 */
export function getOAuth2ClientId() {
  if (!isISV()) return undefined;
  return process.env.PAYWARE_OAUTH_CLIENT_ID;
}

/**
 * Get OAuth2 client secret for ISV partners
 * @returns {string|undefined} OAuth2 client secret
 */
export function getOAuth2ClientSecret() {
  if (!isISV()) return undefined;
  return process.env.PAYWARE_OAUTH_CLIENT_SECRET;
}

/**
 * Get default merchant ID for ISV partners
 * @returns {string|undefined} Default merchant ID
 */
export function getDefaultMerchantId() {
  if (!isISV()) return undefined;
  return process.env.PAYWARE_DEFAULT_MERCHANT_ID;
}

/**
 * Validate that all required environment variables are set for the partner type
 * @throws {Error} If any required environment variable is missing
 */
export function validateEnvironment() {
  const partnerType = getPartnerType(); // Will throw if invalid
  if (partnerType === 'payer') {
    // A payer has no partner ID and no key: it talks to the public link host only.
    console.log('✅ Environment configuration validated');
    console.log('   Partner Type: payer (no keys needed)');
    console.log(`   Links URL: ${getLinksUrl()}`);
    return;
  }
  getPartnerId(); // Will throw if missing
  getPrivateKey(true); // Will throw if missing or unreadable (check sandbox key)

  // ISV-specific validation
  if (isISV()) {
    if (!getOAuth2ClientId()) {
      throw new Error('PAYWARE_OAUTH_CLIENT_ID is required for ISV partners');
    }
    if (!getOAuth2ClientSecret()) {
      throw new Error('PAYWARE_OAUTH_CLIENT_SECRET is required for ISV partners');
    }
  }

  console.log('✅ Environment configuration validated');
  console.log(`   Partner Type: ${partnerType}`);
  console.log(`   Partner ID: ${getPartnerId()}`);
  console.log(`   Sandbox Private Key: ${process.env.PAYWARE_SANDBOX_PRIVATE_KEY_PATH ? 'Set' : 'Not set'}`);
  console.log(`   Production Private Key: ${process.env.PAYWARE_PRODUCTION_PRIVATE_KEY_PATH ? 'Set' : 'Not set'}`);
  console.log(`   Sandbox URL: ${getSandboxUrl()}`);
  console.log(`   Production URL: ${getProductionUrl()}`);

  if (isISV()) {
    console.log(`   OAuth2 Client ID: ${getOAuth2ClientId()}`);
    console.log(`   Default Merchant ID: ${getDefaultMerchantId() || 'Not set'}`);
  }
}