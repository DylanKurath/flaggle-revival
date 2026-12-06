import { useState, useMemo, useEffect } from 'react';
import {
  Search,
  RotateCcw,
  Save,
  Download,
  Layers,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  CANONICAL_COLORS,
  PALETTE_BY_ID,
  type CanonicalColorId,
} from '../lib/palette';
import type { ColorRatio, HexColorOverrides } from '../lib/colorClassifier';
import {
  compareMaskBuffers,
  loadMaskPixels,
  renderLiveMaskPreview,
  invalidateMaskCache,
} from '../lib/maskEngine';
import type { FlagEntry, MaskComparisonResult, ColorOverrideMap } from '../types';

interface MaskInspectorProps {
  allFlags: FlagEntry[];
  initialSelectedCode?: string | null;
  overridesMap: ColorOverrideMap;
  maskCacheVersion: number;
  onMaskSaved: (
    code: string,
    nextOverrides: ColorOverrideMap,
    nextColors: ColorRatio[],
    nextSourceColors: FlagEntry['sourceColors']
  ) => void;
}

export function MaskInspector({
  allFlags,
  initialSelectedCode,
  overridesMap,
  maskCacheVersion,
  onMaskSaved,
}: MaskInspectorProps) {
  const [search, setSearch] = useState('');
  const [colorFilter, setColorFilter] = useState<CanonicalColorId | 'all'>('all');
  const [onlyOverridden, setOnlyOverridden] = useState(false);

  const [selectedCode, setSelectedCode] = useState<string>(
    () => initialSelectedCode || allFlags[0]?.code || 'jp'
  );
  const [compareCode, setCompareCode] = useState<string>('fr');

  const [draftOverrides, setDraftOverrides] = useState<HexColorOverrides>({});
  const [livePreviewUrl, setLivePreviewUrl] = useState<string | null>(null);
  const [liveMaskRgba, setLiveMaskRgba] = useState<Uint8ClampedArray | null>(null);
  const [liveColors, setLiveColors] = useState<ColorRatio[] | null>(null);
  const [pairComparison, setPairComparison] = useState<MaskComparisonResult | null>(
    null
  );
  const [saveState, setSaveState] = useState<{
    status: 'idle' | 'saving' | 'saved' | 'error';
    message?: string;
  }>({ status: 'idle' });

  useEffect(() => {
    if (initialSelectedCode) {
      setSelectedCode(initialSelectedCode);
    }
  }, [initialSelectedCode]);

  const selectedFlag = useMemo(
    () => allFlags.find((f) => f.code === selectedCode) ?? allFlags[0],
    [allFlags, selectedCode]
  );

  const compareFlag = useMemo(
    () => allFlags.find((f) => f.code === compareCode) ?? allFlags[0],
    [allFlags, compareCode]
  );

  useEffect(() => {
    setDraftOverrides({ ...(overridesMap[selectedCode] || {}) });
    setSaveState({ status: 'idle' });
  }, [selectedCode, overridesMap]);

  useEffect(() => {
    if (!selectedFlag) return;
    let cancelled = false;

    const hasDraft = Object.keys(draftOverrides).length > 0;
    const savedForFlag = overridesMap[selectedFlag.code] || {};
    const draftMatchesSaved =
      JSON.stringify(draftOverrides) === JSON.stringify(savedForFlag);

    if (draftMatchesSaved) {
      setLivePreviewUrl(null);
      setLiveMaskRgba(null);
      setLiveColors(null);
      return;
    }

    (async () => {
      try {
        const preview = await renderLiveMaskPreview(
          selectedFlag.flagUrl,
          hasDraft ? draftOverrides : null
        );
        if (!cancelled) {
          setLivePreviewUrl(preview.dataUrl);
          setLiveMaskRgba(preview.maskRgba);
          setLiveColors(preview.colorRatios);
        }
      } catch (err) {
        console.error('Failed to render live mask preview:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedFlag, draftOverrides, overridesMap]);

  useEffect(() => {
    if (!selectedFlag || !compareFlag) return;
    let cancelled = false;
    (async () => {
      try {
        const [bufA, bufB] = await Promise.all([
          liveMaskRgba
            ? Promise.resolve(liveMaskRgba)
            : loadMaskPixels(selectedFlag.code, maskCacheVersion),
          loadMaskPixels(compareFlag.code, maskCacheVersion),
        ]);
        if (!cancelled) {
          setPairComparison(compareMaskBuffers(bufA, bufB));
        }
      } catch (err) {
        console.error('Pairwise comparison failed:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedFlag, compareFlag, liveMaskRgba, maskCacheVersion]);

  const filteredFlags = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allFlags.filter((f) => {
      if (onlyOverridden && !overridesMap[f.code]) return false;
      if (
        colorFilter !== 'all' &&
        !f.colors.some((c) => c.id === colorFilter && c.percent >= 0.5)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.code.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [allFlags, search, colorFilter, onlyOverridden, overridesMap]);

  function setHexOverride(
    hex: string,
    targetColor: CanonicalColorId,
    defaultColor: CanonicalColorId
  ) {
    setDraftOverrides((prev) => {
      const next = { ...prev };
      if (targetColor === defaultColor) {
        delete next[hex];
      } else {
        next[hex] = targetColor;
      }
      return next;
    });
    setSaveState({ status: 'idle' });
  }

  function handleResetFlag() {
    setDraftOverrides({});
    setSaveState({ status: 'idle' });
  }

  async function handleSaveToProject() {
    if (!selectedFlag) return;
    setSaveState({ status: 'saving' });
    try {
      const res = await fetch('/api/save-mask-override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: selectedFlag.code,
          overrides: draftOverrides,
        }),
      });
      if (!res.ok) {
        throw new Error(`Dev server returned ${res.status}`);
      }
      const data = await res.json();
      invalidateMaskCache(selectedFlag.code);
      onMaskSaved(
        selectedFlag.code,
        data.overrides,
        data.colors,
        data.sourceColors
      );
      setSaveState({
        status: 'saved',
        message: `Saved mask & overrides for ${selectedFlag.name}`,
      });
    } catch {
      setSaveState({
        status: 'error',
        message:
          'Direct disk save requires `npm run dev`. Use Export JSON to download overrides.',
      });
    }
  }

  function handleExportOverrides() {
    const merged: ColorOverrideMap = { ...overridesMap };
    if (selectedFlag) {
      if (Object.keys(draftOverrides).length > 0) {
        merged[selectedFlag.code] = draftOverrides;
      } else {
        delete merged[selectedFlag.code];
      }
    }
    const blob = new Blob([JSON.stringify(merged, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'maskOverrides.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  const displayedColors = liveColors ?? selectedFlag?.colors ?? [];
  const hasUnsavedChanges =
    selectedFlag &&
    JSON.stringify(draftOverrides) !==
      JSON.stringify(overridesMap[selectedFlag.code] || {});

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      {/* Top Filter & Palette Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search 250 flags by name, code, or alias..."
              className="w-full rounded-xl border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyOverridden((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                onlyOverridden
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-300'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              Overridden ({Object.keys(overridesMap).length})
            </button>
            <button
              type="button"
              onClick={handleExportOverrides}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export Overrides JSON
            </button>
          </div>
        </div>

        {/* 10-Color Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setColorFilter('all')}
            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
              colorFilter === 'all'
                ? 'bg-emerald-600 text-white'
                : 'border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            All colors ({allFlags.length})
          </button>
          {CANONICAL_COLORS.map((color) => {
            const active = colorFilter === color.id;
            return (
              <button
                key={color.id}
                type="button"
                onClick={() => setColorFilter(active ? 'all' : color.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full border border-zinc-400/60"
                  style={{ backgroundColor: color.hex }}
                />
                {color.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Grid + Detail Editor */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Flag + Mask Gallery */}
        <div className="lg:col-span-7">
          <div className="mb-2 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              Showing <strong className="text-zinc-900 dark:text-zinc-100">{filteredFlags.length}</strong>{' '}
              flags (click any flag to inspect or remap colors)
            </span>
          </div>

          <div className="grid max-h-[72vh] grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
            {filteredFlags.map((flag) => {
              const isSelected = flag.code === selectedFlag?.code;
              const isEdited = Boolean(overridesMap[flag.code]);
              const maskSrc =
                maskCacheVersion > 0
                  ? `${flag.maskUrl}?v=${maskCacheVersion}`
                  : flag.maskUrl;

              return (
                <button
                  key={flag.code}
                  type="button"
                  onClick={() => setSelectedCode(flag.code)}
                  className={`flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-all ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/40 dark:bg-emerald-950/30'
                      : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-zinc-700 dark:hover:bg-zinc-900'
                  }`}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <img
                      src={flag.flagUrl}
                      alt={flag.name}
                      loading="lazy"
                      className="aspect-4/3 w-full rounded border border-zinc-200 object-cover dark:border-zinc-800"
                    />
                    <img
                      src={maskSrc}
                      alt={`${flag.name} mask`}
                      loading="lazy"
                      className="pixel-mask aspect-4/3 w-full rounded border border-zinc-200 object-cover dark:border-zinc-800"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {flag.name}
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        {flag.colors.slice(0, 6).map((c) => (
                          <span
                            key={c.id}
                            title={`${PALETTE_BY_ID[c.id].label}: ${c.percent}%`}
                            className="h-2.5 w-2.5 rounded-full border border-zinc-300 dark:border-zinc-600"
                            style={{ backgroundColor: PALETTE_BY_ID[c.id].hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-mono text-[10px] uppercase text-zinc-400 dark:text-zinc-500">
                        {flag.code}
                      </span>
                      {isEdited && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                          Custom
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Sticky Flag Inspector & Remapper */}
        {selectedFlag && (
          <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-4 lg:col-span-5 lg:sticky lg:top-20 lg:self-start dark:border-zinc-800 dark:bg-zinc-900/80">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-white">
                  {selectedFlag.name}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Code: <span className="font-mono uppercase">{selectedFlag.code}</span>{' '}
                  · {selectedFlag.continent} ·{' '}
                  {selectedFlag.isSovereign ? 'Sovereign State' : 'Territory'}
                </p>
              </div>
              {hasUnsavedChanges && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  Unsaved preview
                </span>
              )}
            </div>

            {/* Side-by-side Original vs 10-Color Mask */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Original SVG
                </span>
                <img
                  src={selectedFlag.flagUrl}
                  alt={selectedFlag.name}
                  className="aspect-4/3 w-full rounded-lg border border-zinc-300 object-cover dark:border-zinc-700"
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  10-Color Mask
                </span>
                <img
                  src={
                    livePreviewUrl ??
                    (maskCacheVersion > 0
                      ? `${selectedFlag.maskUrl}?v=${maskCacheVersion}`
                      : selectedFlag.maskUrl)
                  }
                  alt={`${selectedFlag.name} normalized color mask`}
                  className="pixel-mask aspect-4/3 w-full rounded-lg border border-zinc-300 object-cover dark:border-zinc-700"
                />
              </div>
            </div>

            {/* Canonical Color Breakdown Bar */}
            <div className="flex flex-col gap-1.5">
              <div className="flex h-3 w-full overflow-hidden rounded-full border border-zinc-300 dark:border-zinc-700">
                {displayedColors.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      width: `${c.percent}%`,
                      backgroundColor: PALETTE_BY_ID[c.id].hex,
                    }}
                    title={`${PALETTE_BY_ID[c.id].label}: ${c.percent}%`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-700 dark:text-zinc-300">
                {displayedColors.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1">
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-zinc-400 dark:border-zinc-600"
                      style={{ backgroundColor: PALETTE_BY_ID[c.id].hex }}
                    />
                    {PALETTE_BY_ID[c.id].label}: {c.percent}%
                  </span>
                ))}
              </div>
            </div>

            {/* Per-Source-Hex Remapper */}
            <div className="flex flex-col gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  Source Color Mapping
                </span>
                <button
                  type="button"
                  onClick={handleResetFlag}
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset to Auto
                </button>
              </div>

              <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-1">
                {selectedFlag.sourceColors.map((sc) => {
                  const currentMapped =
                    draftOverrides[sc.hex] ?? sc.defaultMappedTo;
                  const isOverridden = Boolean(draftOverrides[sc.hex]);
                  return (
                    <div
                      key={sc.hex}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/70"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-5 w-5 shrink-0 rounded border border-zinc-300 dark:border-zinc-600"
                          style={{ backgroundColor: sc.hex }}
                        />
                        <div className="leading-tight">
                          <div className="font-mono text-xs text-zinc-800 dark:text-zinc-200">
                            {sc.hex}
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            {sc.percent}% · auto: {sc.defaultMappedTo}
                          </div>
                        </div>
                      </div>

                      <select
                        value={currentMapped}
                        onChange={(e) =>
                          setHexOverride(
                            sc.hex,
                            e.target.value as CanonicalColorId,
                            sc.defaultMappedTo
                          )
                        }
                        className={`rounded-md border px-2 py-1 text-xs font-medium focus:outline-none ${
                          isOverridden
                            ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/40 dark:text-amber-200'
                            : 'border-zinc-300 bg-white text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200'
                        }`}
                      >
                        {CANONICAL_COLORS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <div className="mt-1 flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasUnsavedChanges || saveState.status === 'saving'}
                  onClick={handleSaveToProject}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saveState.status === 'saving'
                    ? 'Regenerating PNG...'
                    : 'Save Mask Override'}
                </button>
              </div>

              {saveState.status === 'saved' && (
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{saveState.message}</span>
                </div>
              )}
              {saveState.status === 'error' && (
                <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{saveState.message}</span>
                </div>
              )}
            </div>

            {/* Pairwise Green/Black AND Mask Tester */}
            <div className="flex flex-col gap-2.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Compare AND Mask With
                </span>
                <select
                  value={compareCode}
                  onChange={(e) => setCompareCode(e.target.value)}
                  className="max-w-[180px] rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-800 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                >
                  {allFlags.map((f) => (
                    <option key={f.code} value={f.code}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>

              {pairComparison && compareFlag && (
                <div className="grid grid-cols-2 items-center gap-3 rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-950/70">
                  <img
                    src={pairComparison.dataUrl}
                    alt={`AND mask of ${selectedFlag.name} and ${compareFlag.name}`}
                    className="pixel-mask aspect-4/3 w-full rounded border border-zinc-300 bg-black dark:border-zinc-700"
                  />
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      {selectedFlag.name} &amp; {compareFlag.name}
                    </span>
                    <span className="font-mono text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {pairComparison.matchPercent.toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {pairComparison.matchedPixels.toLocaleString()} matching px
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
