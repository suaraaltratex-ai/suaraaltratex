export function formatRupiah(amount: number, showDecimalsForSmall = true): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe === 0) return 'Rp 0';
  if (showDecimalsForSmall && safe < 1000) {
    return `Rp ${safe.toLocaleString('id-ID', {
      minimumFractionDigits: safe < 10 ? 2 : 0,
      maximumFractionDigits: 2,
    })}`;
  }
  return `Rp ${Math.round(safe).toLocaleString('id-ID')}`;
}

export function calculateTokenCost(params: {
  inputTokens: number;
  outputTokens: number;
  inputPricePer1mUsd: number;
  outputPricePer1mUsd: number;
  usdToIdrRate: number;
}): { usd: number; idr: number } {
  const inTokens = Math.max(0, Number(params.inputTokens) || 0);
  const outTokens = Math.max(0, Number(params.outputTokens) || 0);
  const usd =
    (inTokens / 1_000_000) * Math.max(0, Number(params.inputPricePer1mUsd) || 0) +
    (outTokens / 1_000_000) * Math.max(0, Number(params.outputPricePer1mUsd) || 0);
  const idr = usd * Math.max(1, Number(params.usdToIdrRate) || 16200);
  return { usd, idr };
}
