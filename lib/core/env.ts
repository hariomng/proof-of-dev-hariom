/**
 * Environment variable helpers — detect placeholders vs real configuration.
 */

const PLACEHOLDER_RE =
  /^(your_|demo$|0x0+$)/i;

/** Returns true when a value looks like a real configured secret/key. */
export function isConfigured(value: string | undefined): boolean {
  if (!value || value.trim().length === 0) return false;
  if (PLACEHOLDER_RE.test(value.trim())) return false;
  if (value.includes("your_") || value.includes("_here")) return false;
  return true;
}
