// Shapes the page shares with the bake's plan: the creek's line and the channel it runs in.
export const creekZ = (S, x) => S.creekZ + 14 * Math.sin(x / 63 + 0.4) + 7 * Math.sin(x / 27 + 1.3);
// how much the channel is cut below the ground at (x, z): a rounded trough about 3 m across and 0.7 m deep, wandering a little
export function channelCut(S, x, z) {
  const d = Math.abs(z - creekZ(S, x) + 0.6 * Math.sin(x / 9)), w = 1.7 + 0.5 * Math.sin(x / 13 + 1.1);
  const t = Math.max(0, 1 - d / w);
  return 0.75 * t * t * (3 - 2 * t);
}
