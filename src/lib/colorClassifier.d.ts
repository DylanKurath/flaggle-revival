import type { CanonicalColorId } from './palette';

export interface ColorRatio {
  id: CanonicalColorId;
  count: number;
  percent: number;
}

export interface SourceColorEntry {
  hex: string;
  mappedTo: CanonicalColorId;
  defaultMappedTo: CanonicalColorId;
  percent: number;
}

export type HexColorOverrides = Record<string, CanonicalColorId>;
export type MaskOverridesFile = Record<string, HexColorOverrides>;

export declare function rgbToHex(r: number, g: number, b: number): string;
export declare function rgbToHsv(
  r: number,
  g: number,
  b: number
): { h: number; s: number; v: number; l: number; d: number };
export declare function classifyRgb(
  r: number,
  g: number,
  b: number,
  hexOverrides?: HexColorOverrides | null
): CanonicalColorId;
export declare function quantizeRgbaBuffer(
  rawRgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  hexOverrides?: HexColorOverrides | null
): {
  maskRgba: Uint8ClampedArray;
  colorRatios: ColorRatio[];
  sourceColors: SourceColorEntry[];
};
