// Use Blood for both the verdict and the target coordinates. Keep the
// measured panel intact for callers, even when the placement is wrong.
export function placementCheck({ anchor, verify }) {
  return (trigger, observed, { gap = 4, edge = 'right', tolerance = 1 }) => {
    const button = Int32Array.from(trigger)
    const panel = Int32Array.from(observed)
    const right = +(edge === 'right')
    const result = verify(button, panel, gap, right, tolerance)
    if (result < 0 || anchor(button, panel, gap, right) !== 0) return { verified: false }
    const [x, y] = panel
    return {
      verified: result === 1,
      placement: {
        edge,
        tolerance,
        expectedGap: gap,
        observedGap: observed[1] - trigger[1] - trigger[3],
        expectedOrigin: [x, y],
        delta: [observed[0] - x, observed[1] - y],
      },
    }
  }
}
