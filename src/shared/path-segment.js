/**
 * One caller-supplied value as one URL path segment.
 *
 * Tool arguments often come from text an agent read, so an id is not trusted to be an id: without this,
 * `../../shops/x` would send the signed request to another endpoint on the same host with the same method.
 * encodeURIComponent turns `/`, `?` and `#` into data, and the segments it leaves alone that would still
 * move the path (`.`, `..`) or empty it are refused.
 *
 * @param {string|number} value the id or other path value
 * @param {string} [name] what it is, for the error message
 * @returns {string} the encoded segment
 */
export function pathSegment(value, name = 'id') {
  const text = value === undefined || value === null ? '' : String(value);
  if (text === '' || text === '.' || text === '..') {
    throw new Error(`${name} is not a valid id: ${JSON.stringify(text)}`);
  }
  return encodeURIComponent(text);
}
