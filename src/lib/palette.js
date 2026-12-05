export const MASK_WIDTH = 320;
export const MASK_HEIGHT = 240;

export const CANONICAL_COLORS = [
  { id: 'white', label: 'White', hex: '#FFFFFF', rgb: [255, 255, 255] },
  { id: 'red', label: 'Red', hex: '#E52521', rgb: [229, 37, 33] },
  { id: 'orange', label: 'Orange', hex: '#F97316', rgb: [249, 115, 22] },
  { id: 'yellow', label: 'Yellow', hex: '#FACC15', rgb: [250, 204, 21] },
  { id: 'green', label: 'Green', hex: '#16A34A', rgb: [22, 163, 74] },
  { id: 'blue', label: 'Blue', hex: '#2563EB', rgb: [37, 99, 235] },
  { id: 'purple', label: 'Purple', hex: '#9333EA', rgb: [147, 51, 234] },
  { id: 'brown', label: 'Brown', hex: '#8B4513', rgb: [139, 69, 19] },
  { id: 'gray', label: 'Gray', hex: '#9CA3AF', rgb: [156, 163, 175] },
  { id: 'black', label: 'Black', hex: '#111111', rgb: [17, 17, 17] },
];

export const PALETTE_BY_ID = Object.fromEntries(
  CANONICAL_COLORS.map((c) => [c.id, c])
);

export const COLOR_IDS = CANONICAL_COLORS.map((c) => c.id);

export const MATCH_GREEN_RGB = [34, 197, 94]; // #22c55e
export const MATCH_BLACK_RGB = [10, 10, 12];  // #0a0a0c
