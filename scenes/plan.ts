// The plan of Night Burn: an invented valley in a western mountain range. A creek on the valley floor to the south, the slope
// rising north to a ridge; ponderosa pine low on the dry south-facing slope, Douglas fir through the middle, subalpine fir and
// lodgepole near the ridge; a meadow by the creek. A rocky spur runs down the middle of the slope with a tall dead snag on its
// knoll: the lightning's mark. Axes: x east, y up, z south. Metres.

// tree variants grown once each and instanced across the stand: species, how many variants, height range, trunk radius per m
export const SPECIES = {
  douglas: { variants: 5, height: [24, 36], radiusPerM: 0.0115, style: 'spray', needle: [0.45, 0.7], density: 480 },
  ponderosa: { variants: 4, height: [22, 32], radiusPerM: 0.016, style: 'tuft', needle: [0.34, 0.48], density: 420 },
  subalpine: { variants: 4, height: [14, 22], radiusPerM: 0.011, style: 'spray', needle: [0.36, 0.55], density: 400 },
  lodgepole: { variants: 3, height: [18, 26], radiusPerM: 0.0085, style: 'tuft', needle: [0.26, 0.38], density: 410 },
  snag: { variants: 3, height: [18, 28], radiusPerM: 0.013, style: 'none', needle: [0, 0], density: 420 },
  sapling: { variants: 3, height: [1.6, 4.5], radiusPerM: 0.014, style: 'spray', needle: [0.2, 0.3], density: 400 },
} as const;
export type Species = keyof typeof SPECIES;

// the ground: drawn and burned at 1 m over the whole valley
export const TERRAIN = { size: [768, 768] as [number, number], center: [0, -40] as [number, number], dx: 1 };
// the slope's lie: the creek's level line, how steep, where the ridge tops out
export const SLOPE = { creekZ: 118, grade: 0.46, ridgeZ: -262, floor: 34, across: 0.3 };
// the stand: where the forest is grown tree by tree (beyond it, the same species far off)
export const STAND = { x0: -200, x1: 200, z0: -220, z1: 150 };
// the spur down the middle of the slope and the knoll near its foot, where the old snag stands
export const SPUR = { x: 18, z0: -210, z1: 40, knoll: [22, -28] as [number, number], knollHeight: 12 };
export const SNAG = { x: 22.5, z: -27.5, height: 36 };
// two gullies the water has cut, east and west of the spur
export const GULLIES = [{ x: -96, width: 22, depth: 6 }, { x: 128, width: 26, depth: 7 }];
// the light: evening sun low in the west-south-west (azimuth from +x toward +z, degrees), the moon rising in the east
export const SUN = { azimuth: 197, elevation: 7 };
export const MOON = { azimuth: -12, elevation: 24 };
// the creek: shallow water simulated over a band along the valley floor
export const CREEK = { x0: -150, x1: 150, halfWidth: 14, dx: 0.25 };
