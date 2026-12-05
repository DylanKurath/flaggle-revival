import { PALETTE_BY_ID } from './palette.js';

export function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  const v = max;
  const l = (max + min) / 2;

  return { h, s, v, l, d };
}

/**
 * Classify an arbitrary RGB pixel into one of the 10 canonical flag colors:
 * white, red, orange, yellow, green, blue, purple, brown, gray, black.
 *
 * Optional `hexOverrides` maps uppercase hex strings (e.g. "#8A1538") to a CanonicalColorId.
 */
export function classifyRgb(r, g, b, hexOverrides = null) {
  if (hexOverrides) {
    const hex = rgbToHex(r, g, b);
    const overridden = hexOverrides[hex];
    if (overridden && PALETTE_BY_ID[overridden]) {
      return overridden;
    }
  }

  const { h, s, v, l } = rgbToHsv(r, g, b);

  // 1. Very dark pixels -> black (preserve deep saturated navy/green/red down to v=0.14)
  if (v <= 0.14) {
    return 'black';
  }

  // 2. Near-white pixels
  if (v >= 0.92 && s <= 0.10) {
    return 'white';
  }
  if (l >= 0.95 && s <= 0.22) {
    return 'white';
  }

  // 3. Achromatic / low-saturation pixels -> white / gray / black
  if (s <= 0.14 || (s <= 0.20 && v <= 0.28)) {
    if (l >= 0.84) return 'white';
    if (l <= 0.22) return 'black';
    return 'gray';
  }

  // 4. Chromatic hue classification with brown & dark-tone handling
  // Red: 332..360 or 0..14
  if (h >= 332 || h < 14) {
    // Dark desaturated reddish-brown (e.g. coats of arms wood/earth)
    if (h < 14 && v < 0.48 && s < 0.72) {
      return 'brown';
    }
    return 'red';
  }

  // Orange & Brown: 14..40
  if (h >= 14 && h < 40) {
    // Dark or muted orange/tan/wood -> brown (true flag oranges are vivid s >= 0.68, v >= 0.80)
    if (v < 0.62 && (l < 0.45 || s < 0.72)) {
      return 'brown';
    }
    if (s < 0.60 && v < 0.86) {
      return l > 0.80 ? 'gray' : 'brown';
    }
    return 'orange';
  }

  // Yellow & Olive-Brown: 40..68
  if (h >= 40 && h < 68) {
    if (v < 0.56 && h < 54) {
      return 'brown';
    }
    if (v < 0.62 && h >= 58) {
      return s < 0.30 ? 'brown' : 'green';
    }
    if (s < 0.32 && v < 0.78) {
      return 'brown';
    }
    return 'yellow';
  }

  // Green: 68..172
  if (h >= 68 && h < 172) {
    return 'green';
  }

  // Blue (includes turquoise/cyan, sky blue, royal blue, navy): 172..252
  if (h >= 172 && h < 252) {
    return 'blue';
  }

  // Purple / Violet / Magenta: 252..332
  return 'purple';
}

/**
 * Quantize a raw RGBA buffer into a canonical 10-color RGBA mask buffer,
 * returning color distribution stats and source hex mappings.
 */
export function quantizeRgbaBuffer(rawRgba, width, height, hexOverrides = null) {
  const pixelCount = width * height;
  const filled = new Uint8ClampedArray(rawRgba);

  // Count transparent pixels to distinguish tiny 1px SVG edge seams from
  // intentionally non-rectangular flags (e.g. Nepal's double pennant)
  let transparentCount = 0;
  for (let i = 3; i < filled.length; i += 4) {
    if (filled[i] < 128) transparentCount++;
  }

  if (transparentCount > pixelCount * 0.02) {
    // Large transparent background (e.g. Nepal): flatten cleanly onto white
    for (let i = 0; i < filled.length; i += 4) {
      if (filled[i + 3] < 128) {
        filled[i] = 255;
        filled[i + 1] = 255;
        filled[i + 2] = 255;
        filled[i + 3] = 255;
      }
    }
  } else if (transparentCount > 0) {
    // Fill tiny 1px edge seams from nearest opaque neighbor
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (filled[idx + 3] < 128) {
          let found = false;
          for (let dist = 1; dist <= 6 && !found; dist++) {
            const candidates = [
              [x - dist, y],
              [x + dist, y],
              [x, y - dist],
              [x, y + dist],
            ];
            for (const [nx, ny] of candidates) {
              if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                const nIdx = (ny * width + nx) * 4;
                if (filled[nIdx + 3] >= 128) {
                  filled[idx] = filled[nIdx];
                  filled[idx + 1] = filled[nIdx + 1];
                  filled[idx + 2] = filled[nIdx + 2];
                  filled[idx + 3] = 255;
                  found = true;
                  break;
                }
              }
            }
          }
          if (!found) {
            filled[idx] = 255;
            filled[idx + 1] = 255;
            filled[idx + 2] = 255;
            filled[idx + 3] = 255;
          }
        }
      }
    }
  }

  const maskRgba = new Uint8ClampedArray(pixelCount * 4);
  const colorCounts = {};
  const sourceHexCounts = new Map();

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const r = filled[idx];
    const g = filled[idx + 1];
    const b = filled[idx + 2];
    const hex = rgbToHex(r, g, b);
    sourceHexCounts.set(hex, (sourceHexCounts.get(hex) || 0) + 1);

    const colorId = classifyRgb(r, g, b, hexOverrides);
    colorCounts[colorId] = (colorCounts[colorId] || 0) + 1;

    const [mr, mg, mb] = PALETTE_BY_ID[colorId].rgb;
    maskRgba[idx] = mr;
    maskRgba[idx + 1] = mg;
    maskRgba[idx + 2] = mb;
    maskRgba[idx + 3] = 255;
  }

  const colorRatios = Object.entries(colorCounts)
    .map(([id, count]) => ({
      id,
      count,
      percent: Number(((count / pixelCount) * 100).toFixed(2)),
    }))
    .sort((a, b) => b.count - a.count);

  const sourceColors = Array.from(sourceHexCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 24)
    .map(([hex, count]) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return {
        hex,
        mappedTo: classifyRgb(r, g, b, hexOverrides),
        defaultMappedTo: classifyRgb(r, g, b, null),
        percent: Number(((count / pixelCount) * 100).toFixed(2)),
      };
    });

  return {
    maskRgba,
    colorRatios,
    sourceColors,
  };
}
