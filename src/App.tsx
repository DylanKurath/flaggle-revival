import { useState } from 'react';
import { Flag, SlidersHorizontal } from 'lucide-react';
import rawFlags from './data/flags.json';
import rawOverrides from './data/maskOverrides.json';
import type { ActiveTab, ColorOverrideMap, FlagEntry } from './types';
import type { ColorRatio } from './lib/colorClassifier';
import { resolveAssetUrl } from './lib/maskEngine';
import { GameView } from './components/GameView';
import { MaskInspector } from './components/MaskInspector';

const IS_DEV = import.meta.env.DEV;

function loadInitialFlags(): FlagEntry[] {
  return (rawFlags as FlagEntry[]).map((f) => ({
    ...f,
    flagUrl: resolveAssetUrl(f.flagUrl),
    maskUrl: resolveAssetUrl(f.maskUrl),
  }));
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('play');
  const [flags, setFlags] = useState<FlagEntry[]>(loadInitialFlags);
  const [overridesMap, setOverridesMap] = useState<ColorOverrideMap>(
    () => rawOverrides as ColorOverrideMap
  );
  const [maskCacheVersion, setMaskCacheVersion] = useState(0);
  const [inspectTargetCode, setInspectTargetCode] = useState<string | null>(null);
  const [claudeMode, setClaudeMode] = useState(false);

  function handleInspectFlag(code: string) {
    if (!IS_DEV) return;
    setInspectTargetCode(code);
    setActiveTab('inspector');
  }

  function handleMaskSaved(
    code: string,
    nextOverrides: ColorOverrideMap,
    nextColors: ColorRatio[],
    nextSourceColors: FlagEntry['sourceColors']
  ) {
    setOverridesMap(nextOverrides);
    setFlags((prev) =>
      prev.map((f) =>
        f.code === code
          ? { ...f, colors: nextColors, sourceColors: nextSourceColors }
          : f
      )
    );
    setMaskCacheVersion((v) => v + 1);
  }

  return (
    <div className="min-h-screen bg-white text-zinc-900">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 ring-1 ring-emerald-200">
              <Flag className="h-4.5 w-4.5 text-emerald-600" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-zinc-900">
                FLAGGLE <span className="text-emerald-600">REVIVAL</span>
                {claudeMode && (
                  <span className="ml-1.5 font-semibold text-zinc-500">
                    — Reimagined
                  </span>
                )}
              </h1>
              {claudeMode && (
                <p className="text-[11px] text-zinc-500">
                  It&apos;s not just a flag game — it&apos;s a thoughtfully crafted, production-ready vexillological experience.
                </p>
              )}
            </div>
          </div>

          {IS_DEV && (
            <nav className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('play')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-colors ${
                  activeTab === 'play'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                Play Game
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('inspector')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition-colors ${
                  activeTab === 'inspector'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Mask Inspector
              </button>
            </nav>
          )}
        </div>
      </header>

      {/* Content */}
      <main className="px-4 py-6 sm:px-6">
        {!IS_DEV || activeTab === 'play' ? (
          <GameView
            allFlags={flags}
            maskCacheVersion={maskCacheVersion}
            onInspectFlag={IS_DEV ? handleInspectFlag : undefined}
            claudeMode={claudeMode}
            onToggleClaudeMode={() => setClaudeMode((v) => !v)}
          />
        ) : (
          <MaskInspector
            allFlags={flags}
            initialSelectedCode={inspectTargetCode}
            overridesMap={overridesMap}
            maskCacheVersion={maskCacheVersion}
            onMaskSaved={handleMaskSaved}
          />
        )}
      </main>
    </div>
  );
}

export default App;
