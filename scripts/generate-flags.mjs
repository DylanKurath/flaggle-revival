import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { MASK_WIDTH, MASK_HEIGHT } from '../src/lib/palette.js';
import { quantizeRgbaBuffer } from '../src/lib/colorClassifier.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const FLAG_ICONS_META = path.join(ROOT, 'node_modules/flag-icons/country.json');
const SVG_SOURCE_DIR = path.join(ROOT, 'node_modules/flag-icons/flags/4x3');
const OVERRIDES_PATH = path.join(ROOT, 'src/data/maskOverrides.json');
const FLAGS_OUT_DIR = path.join(ROOT, 'public/flags');
const MASKS_OUT_DIR = path.join(ROOT, 'public/masks');
const DATA_OUT_PATH = path.join(ROOT, 'src/data/flags.json');

// Common alternate names and abbreviations so players can type natural country names
const COMMON_ALIASES = {
  ae: ['UAE', 'Emirates'],
  ag: ['Antigua'],
  ba: ['Bosnia', 'Herzegovina'],
  bn: ['Brunei'],
  bo: ['Bolivia'],
  bq: ['Bonaire', 'Caribbean Netherlands'],
  bs: ['The Bahamas'],
  cd: ['DRC', 'DR Congo', 'Congo-Kinshasa', 'Democratic Republic of Congo'],
  cg: ['Congo', 'Republic of the Congo', 'Congo-Brazzaville'],
  ci: ['Ivory Coast', "Cote d'Ivoire"],
  cv: ['Cape Verde', 'Cabo Verde'],
  cz: ['Czechia'],
  de: ['Deutschland'],
  do: ['Dominican Rep'],
  fm: ['Micronesia'],
  gb: ['UK', 'Britain', 'Great Britain', 'England'],
  gm: ['The Gambia'],
  hk: ['Hong Kong'],
  ir: ['Iran'],
  kn: ['St Kitts', 'Saint Kitts'],
  kp: ['North Korea', 'DPRK'],
  kr: ['South Korea', 'Korea', 'ROK'],
  la: ['Laos'],
  lc: ['St Lucia'],
  md: ['Moldova'],
  mk: ['Macedonia'],
  mm: ['Burma'],
  mo: ['Macau', 'Macao'],
  nl: ['Holland'],
  ps: ['Palestine'],
  ru: ['Russia'],
  sy: ['Syria'],
  sz: ['Swaziland'],
  tl: ['East Timor'],
  tr: ['Turkiye', 'Türkiye'],
  tw: ['Taiwan'],
  tz: ['Tanzania'],
  us: ['USA', 'US', 'United States', 'America'],
  va: ['Vatican', 'Vatican City'],
  vc: ['St Vincent', 'Saint Vincent'],
  ve: ['Venezuela'],
  vg: ['BVI', 'British Virgin Islands'],
  vi: ['USVI', 'US Virgin Islands'],
  vn: ['Vietnam'],
  xk: ['Kosovo'],
};

// Sovereign states (193 UN members + Vatican City, Palestine, Taiwan, Kosovo = 197)
const SOVEREIGN_CODES = new Set([
  'ad','ae','af','ag','al','am','ao','ar','at','au','az','ba','bb','bd','be','bf','bg','bh','bi','bj',
  'bn','bo','br','bs','bt','bw','by','bz','ca','cd','cf','cg','ch','ci','cl','cm','cn','co','cr','cu',
  'cv','cy','cz','de','dj','dk','dm','do','dz','ec','ee','eg','er','es','et','fi','fj','fm','fr','ga',
  'gb','gd','ge','gh','gm','gn','gq','gr','gt','gw','gy','hn','hr','ht','hu','id','ie','il','in','iq',
  'ir','is','it','jm','jo','jp','ke','kg','kh','ki','km','kn','kp','kr','kw','kz','la','lb','lc','li',
  'lk','lr','ls','lt','lu','lv','ly','ma','mc','md','me','mg','mh','mk','ml','mm','mn','mr','mt','mu',
  'mv','mw','mx','my','mz','na','ne','ng','ni','nl','no','np','nr','nz','om','pa','pe','pg','ph','pk',
  'pl','ps','pt','pw','py','qa','ro','rs','ru','rw','sa','sb','sc','sd','se','sg','si','sk','sl','sm',
  'sn','so','sr','ss','st','sv','sy','sz','td','tg','th','tj','tl','tm','tn','to','tr','tt','tv','tw',
  'tz','ua','ug','us','uy','uz','va','vc','ve','vn','vu','ws','xk','ye','za','zm','zw',
]);

// Friendlier display names for a few overly verbose ISO names
const FRIENDLY_NAMES = {
  bo: 'Bolivia',
  bn: 'Brunei',
  cd: 'DR Congo',
  cg: 'Republic of the Congo',
  ci: "Côte d'Ivoire",
  fk: 'Falkland Islands',
  fm: 'Micronesia',
  ir: 'Iran',
  kp: 'North Korea',
  kr: 'South Korea',
  la: 'Laos',
  md: 'Moldova',
  ps: 'Palestine',
  ru: 'Russia',
  sy: 'Syria',
  tw: 'Taiwan',
  tz: 'Tanzania',
  us: 'United States',
  va: 'Vatican City',
  ve: 'Venezuela',
  vn: 'Vietnam',
};

export function injectCrispEdges(svgText) {
  if (/shape-rendering\s*=/.test(svgText)) {
    return svgText;
  }
  return svgText.replace(/<svg(\s)/i, `<svg shape-rendering="crispEdges"$1`);
}

export async function rasterizeAndQuantizeFlag(svgPath, hexOverrides = null) {
  const svgText = fs.readFileSync(svgPath, 'utf8');
  const crispSvg = injectCrispEdges(svgText);

  const { data } = await sharp(Buffer.from(crispSvg))
    .resize(MASK_WIDTH, MASK_HEIGHT, { kernel: 'nearest', fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  return quantizeRgbaBuffer(data, MASK_WIDTH, MASK_HEIGHT, hexOverrides);
}

export async function writeMaskPng(maskRgba, outPath) {
  await sharp(Buffer.from(maskRgba), {
    raw: {
      width: MASK_WIDTH,
      height: MASK_HEIGHT,
      channels: 4,
    },
  })
    .png({ compressionLevel: 9, palette: true, colors: 16 })
    .toFile(outPath);
}

export async function regenerateSingleFlag(code, hexOverrides = null) {
  const lower = code.toLowerCase();
  const svgPath = path.join(FLAGS_OUT_DIR, `${lower}.svg`);
  const maskPath = path.join(MASKS_OUT_DIR, `${lower}.png`);

  const result = await rasterizeAndQuantizeFlag(svgPath, hexOverrides);
  await writeMaskPng(result.maskRgba, maskPath);

  if (fs.existsSync(DATA_OUT_PATH)) {
    const flags = JSON.parse(fs.readFileSync(DATA_OUT_PATH, 'utf8'));
    const entry = flags.find((f) => f.code === lower);
    if (entry) {
      entry.colors = result.colorRatios;
      entry.sourceColors = result.sourceColors;
      fs.writeFileSync(DATA_OUT_PATH, JSON.stringify(flags, null, 2));
    }
  }

  return result;
}

export async function generateAllFlags() {
  fs.mkdirSync(FLAGS_OUT_DIR, { recursive: true });
  fs.mkdirSync(MASKS_OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(DATA_OUT_PATH), { recursive: true });

  const overrides = fs.existsSync(OVERRIDES_PATH)
    ? JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8'))
    : {};

  const rawMeta = JSON.parse(fs.readFileSync(FLAG_ICONS_META, 'utf8'));
  const selected = rawMeta
    .filter((entry) => entry.iso || entry.code === 'xk')
    .sort((a, b) => {
      const nameA = FRIENDLY_NAMES[a.code] || a.name;
      const nameB = FRIENDLY_NAMES[b.code] || b.name;
      return nameA.localeCompare(nameB);
    });

  const flagsData = [];
  let processed = 0;

  for (const item of selected) {
    const code = item.code.toLowerCase();
    const srcSvg = path.join(SVG_SOURCE_DIR, `${code}.svg`);

    if (!fs.existsSync(srcSvg)) {
      console.warn(`[WARN] Missing 4x3 SVG for ${code} (${item.name}), skipping.`);
      continue;
    }

    const destSvg = path.join(FLAGS_OUT_DIR, `${code}.svg`);
    const destMask = path.join(MASKS_OUT_DIR, `${code}.png`);

    fs.copyFileSync(srcSvg, destSvg);

    const flagOverrides = overrides[code] || null;
    const { maskRgba, colorRatios, sourceColors } = await rasterizeAndQuantizeFlag(
      srcSvg,
      flagOverrides
    );
    await writeMaskPng(maskRgba, destMask);

    const displayName = FRIENDLY_NAMES[code] || item.name;
    const aliasesSet = new Set(COMMON_ALIASES[code] || []);
    if (item.name !== displayName) {
      aliasesSet.add(item.name);
    }
    aliasesSet.delete(displayName);

    flagsData.push({
      code,
      name: displayName,
      aliases: Array.from(aliasesSet),
      continent: item.continent || 'Other',
      capital: item.capital || '',
      isSovereign: SOVEREIGN_CODES.has(code),
      flagUrl: `/flags/${code}.svg`,
      maskUrl: `/masks/${code}.png`,
      colors: colorRatios,
      sourceColors,
    });

    processed++;
  }

  fs.writeFileSync(DATA_OUT_PATH, JSON.stringify(flagsData, null, 2));
  console.log(`Generated ${processed} flags and 10-color masks (${MASK_WIDTH}x${MASK_HEIGHT}).`);
  return flagsData;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  generateAllFlags().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
