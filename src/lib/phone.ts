/** Normalises German-style phone input to E.164 ("0176 123" → "+49176123"). Returns null if implausible. */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/[^\d+]/g, "");
  let e164: string;
  if (digits.startsWith("+")) e164 = `+${digits.slice(1).replace(/\+/g, "")}`;
  else if (digits.startsWith("00")) e164 = `+${digits.slice(2)}`;
  else if (digits.startsWith("0")) e164 = `+49${digits.slice(1)}`;
  else return null;
  return /^\+\d{8,15}$/.test(e164) ? e164 : null;
}
