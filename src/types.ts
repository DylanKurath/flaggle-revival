import type { CanonicalColorId } from './lib/palette';
import type { ColorRatio, SourceColorEntry } from './lib/colorClassifier';

export interface FlagEntry {
  code: string;
  name: string;
  aliases: string[];
  continent: string;
  capital: string;
  isSovereign: boolean;
  flagUrl: string;
  maskUrl: string;
  colors: ColorRatio[];
  sourceColors: SourceColorEntry[];
}

export interface MaskComparisonResult {
  dataUrl: string;
  matchPercent: number;
  matchedPixels: number;
  totalPixels: number;
}

export interface GuessEntry {
  guessNumber: number;
  flag: FlagEntry;
  comparison: MaskComparisonResult;
  isCorrect: boolean;
}

export type ActiveTab = 'play' | 'inspector';

export type ColorOverrideMap = Record<string, Record<string, CanonicalColorId>>;
