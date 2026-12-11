/**
 * The refusal every report tool gives when it has no partner id or production key.
 *
 * Reports run in production only: payware's sandbox has no report server (server sc-361, 2026-10-24),
 * so the report tools sign with the production key and never fall back to the sandbox one. The
 * message used to name only environment variables, which a Claude Code plugin user never sees, and a
 * sandbox-only user read it as a fault (found 2026-12-11).
 */
export function reportCredentialsError(partnerType = 'merchant') {
  const who = partnerType === 'isv' ? 'ISV ' : '';
  return new Error(`Reports run in production only; payware's sandbox has none. Set your ${who}Partner ID and the Production private key file (in the Claude Code plugin settings, or PAYWARE_PARTNER_ID and PAYWARE_PRODUCTION_PRIVATE_KEY_PATH elsewhere), or pass partnerId and privateKey.`);
}
