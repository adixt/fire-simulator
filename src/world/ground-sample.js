import { GRID_N } from '../config.js';
import { T_AMB, SURFACE_TEMPERATURE_SPAN, CROWN_TEMPERATURE_SPAN } from '../simulation/temperature.js';
import { worldToGrid } from './coordinates.js';
import { RIVER, ROAD } from './terrain-types.js';

export function sampleGround(world, textures, x, z) {
  const { gx, gz } = worldToGrid(x, z);
  const cell = gz * GRID_N + gx;
  const offset = cell * 4;
  const surface = textures.stateData[offset] * SURFACE_TEMPERATURE_SPAN;
  const crown = textures.crownData[offset] * CROWN_TEMPERATURE_SPAN;
  return {
    terrain: world.bridgeMask?.[cell] ? ROAD : world.riverMask[cell] ? RIVER : world.roadMask[cell] ? ROAD : world.terrainMask[cell],
    slope: Math.hypot(world.slopeX[cell], world.slopeZ[cell]),
    heat: T_AMB + Math.max(surface, crown) / 255
  };
}
