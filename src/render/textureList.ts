/** Textures available to the Renderer node: procedural ones and sheets converted from the
 *  Unity Particle Pack used in particles-training (Assets/EffectExamples/…/Textures). */

export interface TextureInfo {
  id: string;
  label: string;
  /** File in public/textures, or undefined for a procedural texture. */
  file?: string;
  cols: number;
  rows: number;
}

export const TEXTURES: TextureInfo[] = [
  { id: 'soft', label: 'Мягкая точка', cols: 1, rows: 1 },
  { id: 'glow', label: 'Свечение', cols: 1, rows: 1 },
  { id: 'hard', label: 'Круг', cols: 1, rows: 1 },
  { id: 'ring', label: 'Кольцо (ударная волна)', cols: 1, rows: 1 },
  { id: 'star', label: 'Звезда/блик', cols: 1, rows: 1 },
  { id: 'smoke', label: 'Дым (процедурный)', cols: 1, rows: 1 },
  { id: 'square', label: 'Квадрат', cols: 1, rows: 1 },
  { id: 'flame_round', label: 'Пламя, круглое (10×5)', file: 'flame_round.png', cols: 10, rows: 5 },
  { id: 'flame', label: 'Пламя (6×6)', file: 'flame.png', cols: 6, rows: 6 },
  { id: 'smoke_puff', label: 'Клубы дыма (5×5)', file: 'smoke_puff.png', cols: 5, rows: 5 },
  { id: 'dust_puff', label: 'Пыль (2×2)', file: 'dust_puff.png', cols: 2, rows: 2 },
  { id: 'debris', label: 'Обломки (2×2)', file: 'debris.png', cols: 2, rows: 2 },
  { id: 'tiny_stones', label: 'Камешки (2×2)', file: 'tiny_stones.png', cols: 2, rows: 2 },
  { id: 'round_soft', label: 'Мягкий круг (Unity)', file: 'round_soft.png', cols: 1, rows: 1 },
  { id: 'spark', label: 'Искра', file: 'spark.png', cols: 1, rows: 1 },
  { id: 'dust_mote', label: 'Пылинка', file: 'dust_mote.png', cols: 1, rows: 1 },
  { id: 'flash', label: 'Вспышка', file: 'flash.png', cols: 1, rows: 1 },
  { id: 'lightning', label: 'Молния', file: 'lightning.png', cols: 1, rows: 1 },
];
