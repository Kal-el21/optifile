// Pencarian biner bilangan bulat: kualitas tertinggi yang hasilnya muat di maxBytes.
export async function fitToTarget(
  encode: (q: number) => Promise<Uint8Array>,
  maxBytes: number,
  minQ: number,
  maxQ: number,
): Promise<{ bytes: Uint8Array; quality: number } | null> {
  let lo = minQ, hi = maxQ
  let best: { bytes: Uint8Array; quality: number } | null = null
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const bytes = await encode(mid)
    if (bytes.length <= maxBytes) (best = { bytes, quality: mid }), (lo = mid + 1)
    else hi = mid - 1
  }
  return best
}
