export const WORLD_SIZE = 320;
export const HALF_WORLD = WORLD_SIZE * 0.5;
export const GRID_N = 224;                 // 224x224 = 50 176 kolumn x 3 warstwy = 150 528 komórek
export const TILE_SIZE = 16;               // Active Tile Chunking: kafle 16x16
export const TILES_N = GRID_N / TILE_SIZE; // 14x14 = 196 kafli
export const FLUID_N = 80;                 // 80x80 solver płynów 2.5D (Stable Fluids)
export const CELL_SIZE = WORLD_SIZE / GRID_N;
