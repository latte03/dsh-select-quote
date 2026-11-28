/**
 * Keep an anchored toast on screen.
 *
 * The toast is centred with `translateX(-50%)`, so `left` is its centre. The
 * host measures the anchor's centre and trusts it; a notice anchored to a mark
 * near the right edge would then hang off the viewport. Clamping the centre is
 * the whole fix, and it is arithmetic, so it stays testable.
 */

/**
 * Clamp a toast centre to the viewport.
 * @param center - wanted centre in CSS pixels (the anchor's horizontal middle).
 * @param width - measured toast width.
 * @param viewport - viewport width in CSS pixels.
 * @param gutter - minimum distance from either edge.
 * @returns the centre to write into `left`.
 */
export function clampToViewport(center: number, width: number, viewport: number, gutter = 8): number {
  if (!Number.isFinite(center)) return viewport / 2
  const half = Number.isFinite(width) && width > 0 ? width / 2 : 0
  const min = half + gutter
  const max = viewport - half - gutter
  // Wider than the room available: centring is the only readable choice.
  if (min > max) return viewport / 2
  return Math.min(Math.max(center, min), max)
}
