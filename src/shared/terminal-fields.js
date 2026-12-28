/**
 * Checks the POS terminal producer fields of a create or process request before it is sent.
 *
 * An empty producerPartnerId is refused here rather than on the server. The server rejects an unrecognised producer id
 * outright - a misconfigured terminal fails on its first sale, deliberately, so that an installer sees it - and an
 * empty string is unrecognised. Sending one turns "no producer arrangement" into a failed transaction, when the
 * correct way to say that is to omit the field entirely.
 */
export function checkTerminalFields({ producerPartnerId, terminalId, terminalManufacturer } = {}) {
  if (producerPartnerId !== undefined && String(producerPartnerId).trim() === '') {
    throw new Error(
      'producerPartnerId must not be empty. Omit the field entirely when there is no POS terminal ' +
      'producer arrangement - an unrecognised value (including an empty string) is rejected by the ' +
      'server and fails the transaction.'
    );
  }

  for (const [field, value] of [['terminalId', terminalId], ['terminalManufacturer', terminalManufacturer]]) {
    if (value === undefined || value === null) continue;
    if (String(value).length > 64) {
      throw new Error(`${field} cannot exceed 64 characters`);
    }
    // The server rejects control characters in both fields; catching it here names the field.
    if (/[\u0000-\u001F\u007F]/.test(String(value))) {
      throw new Error(`${field} must not contain control characters`);
    }
  }
}
