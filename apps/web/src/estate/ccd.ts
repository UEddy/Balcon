/** CCD amounts typed by people, to and from microCCD. */
export function parseCcd(text: string): bigint {
  const t = text.trim();
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(t);
  if (!m) throw new Error("Enter an amount like 12 or 12.5 (at most 6 decimals).");
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}

export function formatCcd(micro: bigint | string): string {
  const v = BigInt(micro);
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac} CCD` : `${whole} CCD`;
}
