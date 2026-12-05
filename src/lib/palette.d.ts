export type CanonicalColorId =
  | 'white'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'brown'
  | 'gray'
  | 'black';

export interface CanonicalColor {
  id: CanonicalColorId;
  label: string;
  hex: string;
  rgb: readonly [number, number, number];
}

export declare const MASK_WIDTH: number;
export declare const MASK_HEIGHT: number;
export declare const CANONICAL_COLORS: readonly CanonicalColor[];
export declare const PALETTE_BY_ID: Record<CanonicalColorId, CanonicalColor>;
export declare const COLOR_IDS: readonly CanonicalColorId[];
export declare const MATCH_GREEN_RGB: readonly [number, number, number];
export declare const MATCH_BLACK_RGB: readonly [number, number, number];
