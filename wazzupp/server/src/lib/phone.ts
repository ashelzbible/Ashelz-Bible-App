/** "081 234 5678" or "+264 81 234 5678" -> "+264812345678"; null if it is not a phone number. Local numbers are read as Namibian. */
export function normalisePhone(input: string): string | null {
  const n = input.replace(/[\s()-]/g, '').replace(/^00/, '+').replace(/^0/, '+264');
  return /^\+[1-9]\d{6,14}$/.test(n) ? n : null;
}
