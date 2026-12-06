import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Shuffle,
  Flag,
  CircleX,
  Eye,
  Lock,
  SlidersHorizontal,
  Sparkles,
  HelpCircle,
  Skull,
  Calendar,
  Lightbulb,
} from 'lucide-react';
import type { FlagEntry, GuessEntry } from '../types';
import { PALETTE_BY_ID } from '../lib/palette';
import { compareFlagMasks } from '../lib/maskEngine';
import {
  getDailyFlag,
  loadSavedDailyState,
  saveDailyState,
  type RoundStatus,
} from '../lib/daily';
import { CountryAutocomplete } from './CountryAutocomplete';

interface GameViewProps {
  allFlags: FlagEntry[];
  maskCacheVersion: number;
  onInspectFlag?: (code: string) => void;
  claudeMode?: boolean;
  onToggleClaudeMode?: () => void;
}

const CLAUDE_GUESS_REACTIONS = [
  "You're absolutely right to start there! Let's unpack what this reveals — this is a really thoughtful opening move.",
  "Great instinct! Notice how the green regions weave a rich tapestry of chromatic clues — let's delve deeper.",
  "That's a super sharp hypothesis — it's not just a guess, it's a nuanced, iterative deep dive into global vexillology.",
  "Ooh, fascinating angle! Let's carefully synthesize the subtle geometric overlap and pivot strategically.",
  "Love the holistic thinking here — let's step back, unpack the bigger picture, and leverage these insights!",
];

const CLAUDE_HINT_LABELS: Record<string, string> = {
  continent: 'Geopolitical Tapestry',
  colors: 'Chromatic Palette',
  capital: 'Administrative Epicenter',
  name: 'Lexical Architecture',
};

type GameMode = 'daily' | 'random';

function pickRandomFlag(pool: FlagEntry[], excludeCode?: string): FlagEntry {
  const candidates =
    pool.length > 1 && excludeCode
      ? pool.filter((f) => f.code !== excludeCode)
      : pool;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx];
}

function formatDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

interface HintItem {
  id: string;
  unlockAt: number;
  label: string;
  value: string;
  colorDots?: string[];
}

function buildHintsForFlag(flag: FlagEntry): HintItem[] {
  const continentValue =
    flag.continent && flag.continent !== 'Other'
      ? flag.continent
      : 'Antarctica / Subantarctic';

  const visibleColors = flag.colors.filter((c) => c.percent >= 0.5);
  const colorsToShow =
    visibleColors.length > 0 ? visibleColors : flag.colors.slice(0, 3);

  const capitalValue = flag.capital ? flag.capital : 'None (uninhabited)';

  const words = flag.name.trim().split(/\s+/);
  const letterCount = flag.name.replace(/[^a-zA-Z\u00C0-\u024F]/g, '').length;
  const firstLetter = flag.name.trim().charAt(0).toUpperCase();
  const nameHint =
    words.length > 1
      ? `Starts with "${firstLetter}" · ${words.length} words (${letterCount} letters)`
      : `Starts with "${firstLetter}" · ${letterCount} letters`;

  return [
    {
      id: 'continent',
      unlockAt: 5,
      label: 'Continent',
      value: continentValue,
    },
    {
      id: 'colors',
      unlockAt: 10,
      label: 'Flag Colors',
      value: colorsToShow.map((c) => PALETTE_BY_ID[c.id].label).join(', '),
      colorDots: colorsToShow.map((c) => PALETTE_BY_ID[c.id].hex),
    },
    {
      id: 'capital',
      unlockAt: 15,
      label: 'Capital',
      value: capitalValue,
    },
    {
      id: 'name',
      unlockAt: 20,
      label: 'Name',
      value: nameHint,
    },
  ];
}

export function GameView({
  allFlags,
  maskCacheVersion,
  onInspectFlag,
  claudeMode = false,
  onToggleClaudeMode,
}: GameViewProps) {
  const flagsByCode = useMemo(
    () => new Map(allFlags.map((f) => [f.code, f])),
    [allFlags]
  );

  // Determine today's deterministic daily flag (same for everyone visiting today)
  const dailyInfo = useMemo(() => getDailyFlag(allFlags), [allFlags]);
  const initialSavedDaily = useMemo(
    () => loadSavedDailyState(dailyInfo.dateKey, dailyInfo.flag.code),
    [dailyInfo.dateKey, dailyInfo.flag.code]
  );

  const [mode, setMode] = useState<GameMode>('daily');
  const [targetFlag, setTargetFlag] = useState<FlagEntry>(dailyInfo.flag);
  const [guesses, setGuesses] = useState<GuessEntry[]>([]);
  const [status, setStatus] = useState<RoundStatus>(
    initialSavedDaily?.status ?? 'playing'
  );
  const [revealedHintIds, setRevealedHintIds] = useState<string[]>(
    initialSavedDaily?.revealedHintIds ?? []
  );
  const [dailyCompleted, setDailyCompleted] = useState<boolean>(
    initialSavedDaily ? initialSavedDaily.status !== 'playing' : false
  );
  const [isRestoringDaily, setIsRestoringDaily] = useState<boolean>(
    Boolean(initialSavedDaily && initialSavedDaily.guessCodes.length > 0)
  );
  const [hardMode, setHardMode] = useState(false);
  const [isComparing, setIsComparing] = useState(false);

  // Restore saved daily guesses & revealed hints
  const restoreDailyRound = useCallback(
    async (cacheVersion: number) => {
      const saved = loadSavedDailyState(dailyInfo.dateKey, dailyInfo.flag.code);
      setMode('daily');
      setTargetFlag(dailyInfo.flag);

      if (!saved) {
        setGuesses([]);
        setStatus('playing');
        setRevealedHintIds([]);
        setDailyCompleted(false);
        setIsRestoringDaily(false);
        return;
      }

      setStatus(saved.status);
      setRevealedHintIds(saved.revealedHintIds ?? []);
      setDailyCompleted(saved.status !== 'playing');

      const validFlags = saved.guessCodes
        .map((code) => flagsByCode.get(code))
        .filter((f): f is FlagEntry => Boolean(f));

      if (validFlags.length === 0) {
        setGuesses([]);
        setIsRestoringDaily(false);
        return;
      }

      setIsRestoringDaily(true);
      try {
        const restored = await Promise.all(
          validFlags.map(async (flag, idx) => ({
            guessNumber: idx + 1,
            flag,
            comparison: await compareFlagMasks(
              flag.code,
              dailyInfo.flag.code,
              cacheVersion
            ),
            isCorrect: flag.code === dailyInfo.flag.code,
          }))
        );
        setGuesses(restored.reverse());
      } finally {
        setIsRestoringDaily(false);
      }
    },
    [dailyInfo.dateKey, dailyInfo.flag, flagsByCode]
  );

  // Hydrate saved daily guesses on initial mount
  useEffect(() => {
    if (!initialSavedDaily || initialSavedDaily.guessCodes.length === 0) return;
    let cancelled = false;
    (async () => {
      const validFlags = initialSavedDaily.guessCodes
        .map((code) => flagsByCode.get(code))
        .filter((f): f is FlagEntry => Boolean(f));

      const restored = await Promise.all(
        validFlags.map(async (flag, idx) => ({
          guessNumber: idx + 1,
          flag,
          comparison: await compareFlagMasks(
            flag.code,
            dailyInfo.flag.code,
            0
          ),
          isCorrect: flag.code === dailyInfo.flag.code,
        }))
      );
      if (!cancelled) {
        setGuesses(restored.reverse());
        setIsRestoringDaily(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dailyInfo.flag.code, flagsByCode, initialSavedDaily]);

  const guessedCodes = useMemo(
    () => new Set(guesses.map((g) => g.flag.code)),
    [guesses]
  );

  const latestGuess = guesses[0] ?? null;

  const allHints = useMemo(() => buildHintsForFlag(targetFlag), [targetFlag]);
  const revealedHintSet = useMemo(
    () => new Set(revealedHintIds),
    [revealedHintIds]
  );
  const nextLockedHint = useMemo(
    () => allHints.find((h) => guesses.length < h.unlockAt) ?? null,
    [allHints, guesses.length]
  );
  const availableUnrevealedCount = useMemo(
    () =>
      allHints.filter(
        (h) => guesses.length >= h.unlockAt && !revealedHintSet.has(h.id)
      ).length,
    [allHints, guesses.length, revealedHintSet]
  );

  const startRandomGame = useCallback(() => {
    const next = pickRandomFlag(allFlags, targetFlag.code);
    setMode('random');
    setTargetFlag(next);
    setGuesses([]);
    setRevealedHintIds([]);
    setStatus('playing');
  }, [allFlags, targetFlag.code]);

  // Re-compute displayed comparison images if masks were edited in the Inspector
  useEffect(() => {
    if (maskCacheVersion === 0 || guesses.length === 0) return;
    let cancelled = false;
    (async () => {
      const updated = await Promise.all(
        guesses.map(async (g) => ({
          ...g,
          comparison: await compareFlagMasks(
            g.flag.code,
            targetFlag.code,
            maskCacheVersion
          ),
        }))
      );
      if (!cancelled) setGuesses(updated);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maskCacheVersion]);

  function handleRevealHint(hintId: string) {
    if (revealedHintSet.has(hintId)) return;
    const nextRevealed = [...revealedHintIds, hintId];
    setRevealedHintIds(nextRevealed);

    if (mode === 'daily') {
      const chronologicalCodes = [...guesses]
        .reverse()
        .map((g) => g.flag.code);
      saveDailyState({
        dateKey: dailyInfo.dateKey,
        targetCode: dailyInfo.flag.code,
        guessCodes: chronologicalCodes,
        status,
        revealedHintIds: nextRevealed,
      });
    }
  }

  async function handleGuess(flag: FlagEntry) {
    if (
      status !== 'playing' ||
      isComparing ||
      isRestoringDaily ||
      guessedCodes.has(flag.code)
    ) {
      return;
    }

    setIsComparing(true);
    try {
      const comparison = await compareFlagMasks(
        flag.code,
        targetFlag.code,
        maskCacheVersion
      );
      const isCorrect = flag.code === targetFlag.code;
      const entry: GuessEntry = {
        guessNumber: guesses.length + 1,
        flag,
        comparison,
        isCorrect,
      };
      const nextGuesses = [entry, ...guesses];
      const nextStatus: RoundStatus = isCorrect ? 'won' : 'playing';

      setGuesses(nextGuesses);
      if (isCorrect) {
        setStatus('won');
        if (mode === 'daily') {
          setDailyCompleted(true);
        }
      }

      if (mode === 'daily') {
        const chronologicalCodes = [...nextGuesses]
          .reverse()
          .map((g) => g.flag.code);
        saveDailyState({
          dateKey: dailyInfo.dateKey,
          targetCode: dailyInfo.flag.code,
          guessCodes: chronologicalCodes,
          status: nextStatus,
          revealedHintIds,
        });
      }
    } finally {
      setIsComparing(false);
    }
  }

  function handleGiveUp() {
    if (status !== 'playing') return;
    setStatus('gave_up');

    if (mode === 'daily') {
      setDailyCompleted(true);
      const chronologicalCodes = [...guesses]
        .reverse()
        .map((g) => g.flag.code);
      saveDailyState({
        dateKey: dailyInfo.dateKey,
        targetCode: dailyInfo.flag.code,
        guessCodes: chronologicalCodes,
        status: 'gave_up',
        revealedHintIds,
      });
    }
  }

  return (
    <div className="mx-auto grid w-full grid-cols-1 gap-6 xl:grid-cols-[minmax(14.5rem,1fr)_minmax(0,52rem)_minmax(14.5rem,1fr)] xl:items-start 2xl:grid-cols-[minmax(16.5rem,1fr)_minmax(0,62rem)_minmax(16.5rem,1fr)]">
      {/* Left spacer track on desktop so the main game stays dead-center */}
      <div className="hidden xl:block" aria-hidden="true" />

      {/* Main Game Column (always centered) */}
      <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-6 xl:max-w-none">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'daily' ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                {claudeMode
                  ? `Today's Curated Tapestry · ${formatDateLabel(dailyInfo.dateKey)}`
                  : `Daily Flag · ${formatDateLabel(dailyInfo.dateKey)}`}
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  <Shuffle className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                  {claudeMode ? 'Bespoke Serendipity Mode' : 'Random Mode'}
                </span>
                <button
                  type="button"
                  onClick={() => restoreDailyRound(maskCacheVersion)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Calendar className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  {claudeMode ? "Return to Today's Curated Journey" : 'Daily Flag'}
                </button>
              </>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={hardMode}
              onClick={() => setHardMode((v) => !v)}
              title={
                claudeMode
                  ? 'Embrace elevated cognitive friction — no safety nets, just pure vexillological intuition'
                  : 'Hide guessed flags and disable hints for an extra challenge'
              }
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                hardMode
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/15 dark:text-amber-300'
                  : 'border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
              }`}
            >
              <Skull
                className={`h-3.5 w-3.5 ${
                  hardMode ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-400 dark:text-zinc-500'
                }`}
              />
              <span>{claudeMode ? 'Elevated Cognitive Friction' : 'Hard Mode'}</span>
              <span
                className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                  hardMode ? 'bg-amber-500' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${
                    hardMode ? 'translate-x-3' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {status === 'playing' && (
              <button
                type="button"
                onClick={handleGiveUp}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-red-500/50 dark:hover:bg-red-950/40 dark:hover:text-red-300"
              >
                <CircleX className="h-3.5 w-3.5" />
                {claudeMode ? 'Gracefully Concede & Unpack' : 'Give Up'}
              </button>
            )}
            {(mode === 'random' || dailyCompleted) && (
              <button
                type="button"
                onClick={startRandomGame}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <Shuffle className="h-3.5 w-3.5" />
                {claudeMode
                  ? mode === 'daily'
                    ? "Let's Dive Into Another Flag!"
                    : 'Orchestrate a Fresh Flag'
                  : mode === 'daily'
                    ? 'Play Random Flag'
                    : 'New Random Flag'}
              </button>
            )}
          </div>
        </div>

        {/* Hero Display above the input */}
        {status === 'playing' ? (
          latestGuess === null ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 sm:p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/60">
              <div className="flex aspect-4/3 w-full max-w-[480px] items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-white shadow-xs dark:border-zinc-700 dark:bg-zinc-950">
                <div className="flex flex-col items-center gap-2 px-4 text-zinc-400">
                  <HelpCircle className="h-12 w-12 text-emerald-600/80 dark:text-emerald-400/80" />
                  <span className="text-sm font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {isRestoringDaily
                      ? claudeMode
                        ? 'Seamlessly Rehydrating Your Daily Journey...'
                        : 'Loading Daily Progress...'
                      : claudeMode
                        ? "You're Absolutely Right — A Nuanced Mystery Flag Awaits!"
                        : mode === 'daily'
                          ? "Today's Hidden Flag"
                          : 'Hidden Flag'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-zinc-600 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" />
                  {claudeMode
                    ? 'Green — where your chromatic intuition aligns seamlessly'
                    : 'Green = matching color'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-zinc-950 dark:border dark:border-zinc-600" />
                  {claudeMode
                    ? 'Black — an exciting opportunity to pivot & iterate'
                    : 'Black = different color'}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 sm:p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/60">
              {hardMode ? (
                <div className="w-full max-w-[540px] overflow-hidden rounded-xl border border-zinc-300 bg-black shadow-md dark:border-zinc-700">
                  <img
                    src={latestGuess.comparison.dataUrl}
                    alt={`Latest guess color match mask for ${latestGuess.flag.name}`}
                    className="pixel-mask block aspect-4/3 w-full"
                  />
                </div>
              ) : (
                <div className="grid w-full max-w-4xl grid-cols-1 gap-5 sm:grid-cols-2">
                  <div className="overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-md dark:border-zinc-700">
                    <img
                      src={latestGuess.flag.flagUrl}
                      alt={latestGuess.flag.name}
                      className="block aspect-4/3 w-full object-cover"
                    />
                  </div>
                  <div className="overflow-hidden rounded-xl border border-zinc-300 bg-black shadow-md dark:border-zinc-700">
                    <img
                      src={latestGuess.comparison.dataUrl}
                      alt={`Latest guess color match mask for ${latestGuess.flag.name}`}
                      className="pixel-mask block aspect-4/3 w-full"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col items-center gap-1.5">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-md bg-zinc-200 px-2.5 py-0.5 font-mono text-sm font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    #{latestGuess.guessNumber}
                  </span>
                  <span className="text-2xl font-bold text-zinc-900 dark:text-white">
                    {latestGuess.flag.name}
                  </span>
                </div>

                {claudeMode && (
                  <p className="max-w-xl text-sm italic text-zinc-600 dark:text-zinc-400">
                    {
                      CLAUDE_GUESS_REACTIONS[
                        (latestGuess.guessNumber - 1) %
                          CLAUDE_GUESS_REACTIONS.length
                      ]
                    }
                  </p>
                )}

                <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" />
                    {claudeMode
                      ? 'Green — where your chromatic intuition aligns seamlessly'
                      : 'Green = matching color'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-3 w-3 rounded-sm bg-zinc-950 dark:border dark:border-zinc-600" />
                    {claudeMode
                      ? 'Black — an exciting opportunity to pivot & iterate'
                      : 'Black = different color'}
                  </span>
                </div>
              </div>
            </div>
          )
        ) : (
          <div
            className={`flex flex-col items-center gap-4 rounded-2xl border p-6 sm:p-8 text-center ${
              status === 'won'
                ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/30'
                : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/70'
            }`}
          >
            <div className="flex items-center gap-2 text-base font-semibold">
              {status === 'won' ? (
                <>
                  <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-800 dark:text-emerald-300">
                    {claudeMode
                      ? `You're absolutely right!! You seamlessly orchestrated the solution in ${guesses.length} thoughtfully crafted ${
                          guesses.length === 1 ? 'guess' : 'guesses'
                        } — a true masterclass!`
                      : mode === 'daily'
                        ? `Daily Flag solved in ${guesses.length} ${
                            guesses.length === 1 ? 'guess' : 'guesses'
                          }!`
                        : `Solved in ${guesses.length} ${
                            guesses.length === 1 ? 'guess' : 'guesses'
                          }!`}
                  </span>
                </>
              ) : (
                <>
                  <Flag className="h-5 w-5 text-zinc-500 dark:text-zinc-400" />
                  <span className="text-zinc-600 dark:text-zinc-300">
                    {claudeMode
                      ? "That was a genuinely nuanced puzzle — let's unpack the mystery flag together:"
                      : mode === 'daily'
                        ? "Today's hidden flag was:"
                        : 'The hidden flag was:'}
                  </span>
                </>
              )}
            </div>

            <img
              src={targetFlag.flagUrl}
              alt={targetFlag.name}
              className="aspect-4/3 w-full max-w-[510px] rounded-xl border border-zinc-300 object-cover shadow-md dark:border-zinc-700"
            />

            <div>
              <h2 className="text-2xl font-bold text-zinc-900 dark:text-white">
                {targetFlag.name}
              </h2>
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
                {claudeMode
                  ? `Nestled within the vibrant tapestry of ${targetFlag.continent}${
                      targetFlag.capital
                        ? ` · Thoughtfully governed from ${targetFlag.capital}`
                        : ''
                    }`
                  : `${targetFlag.continent}${
                      targetFlag.capital ? ` · Capital: ${targetFlag.capital}` : ''
                    }`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={startRandomGame}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <Shuffle className="h-4 w-4" />
                {claudeMode
                  ? "Let's Dive Into Another Flag!"
                  : 'Play Random Flag'}
              </button>
              {onInspectFlag && (
                <button
                  type="button"
                  onClick={() => onInspectFlag(targetFlag.code)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Inspect Color Mask
                </button>
              )}
            </div>
          </div>
        )}

        {/* Search / Guess Input */}
        <div className="flex flex-col gap-1.5">
          <CountryAutocomplete
            flags={allFlags}
            guessedCodes={guessedCodes}
            disabled={status !== 'playing' || isComparing || isRestoringDaily}
            onSelect={handleGuess}
            claudeMode={claudeMode}
            placeholder={
              status === 'playing'
                ? claudeMode
                  ? 'Delve into the sovereign tapestry — type a country to begin our journey...'
                  : 'Guess a country or territory...'
                : claudeMode
                  ? 'Orchestrate a fresh random flag to continue your vexillological journey...'
                  : 'Play a random flag to keep playing'
            }
          />
        </div>

        {/* Guesses List */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-semibold uppercase tracking-wider">
              {claudeMode
                ? `Your Iterative Journey (${guesses.length} Thoughtful ${
                    guesses.length === 1 ? 'Attempt' : 'Attempts'
                  })`
                : `Guesses (${guesses.length})`}
            </span>
          </div>

          {guesses.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/60 px-6 py-10 text-center text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
              {claudeMode
                ? "I'd be happy to help you uncover today's flag! Simply enter any nation above — it's not just pixel comparison, it's a comprehensive, nuanced exploration of shared chromatic truth. Let's dive in!"
                : "You haven't made any guesses yet."}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {guesses.map((entry) => (
                <div
                  key={entry.flag.code}
                  className={`flex flex-col items-center gap-4 rounded-2xl border p-4 sm:flex-row ${
                    entry.isCorrect
                      ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-500/40 dark:bg-emerald-950/30'
                      : 'border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/70'
                  }`}
                >
                  {/* Guessed Flag (normal mode) + Green & Black Comparison Mask */}
                  <div className="flex shrink-0 items-center gap-3">
                    {!hardMode && (
                      <div className="overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-xs dark:border-zinc-700">
                        <img
                          src={entry.flag.flagUrl}
                          alt={entry.flag.name}
                          className="block aspect-4/3 w-36 object-cover sm:w-52 md:w-60"
                        />
                      </div>
                    )}
                    <div className="overflow-hidden rounded-lg border border-zinc-300 bg-black shadow-xs dark:border-zinc-700">
                      <img
                        src={entry.comparison.dataUrl}
                        alt={`Color match mask for ${entry.flag.name}`}
                        className={`pixel-mask block aspect-4/3 ${
                          hardMode
                            ? 'w-48 sm:w-64 md:w-72'
                            : 'w-36 sm:w-52 md:w-60'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Guess Number & Name */}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2.5 sm:justify-start">
                    <span className="rounded-md bg-zinc-100 px-2.5 py-0.5 font-mono text-sm text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      #{entry.guessNumber}
                    </span>
                    <h3 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
                      {entry.flag.name}
                    </h3>
                    {entry.isCorrect && (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {claudeMode ? "You're Absolutely Right!" : 'Correct!'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar: Always-visible Hints Panel (Normal Mode only) */}
      {!hardMode && (
        <aside className="mx-auto w-full max-w-5xl xl:sticky xl:top-20 xl:mx-0 xl:w-full xl:max-w-72 xl:justify-self-start">
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                <button
                  type="button"
                  onClick={onToggleClaudeMode}
                  aria-label="Hints"
                  className="inline-flex items-center justify-center rounded p-0 text-amber-500 focus:outline-none"
                >
                  <Lightbulb className="h-4 w-4 text-amber-500 dark:text-amber-400" />
                </button>
                {claudeMode ? 'Thoughtful Insights' : 'Hints'}
              </span>
              {availableUnrevealedCount > 0 && status === 'playing' && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                  {claudeMode
                    ? `${availableUnrevealedCount} ready to unpack`
                    : `${availableUnrevealedCount} available`}
                </span>
              )}
            </div>

            {/* Countdown to next hint */}
            <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
              {status !== 'playing' ? (
                <span>
                  {claudeMode
                    ? 'Journey thoughtfully concluded — truly impressive work!'
                    : 'Round complete.'}
                </span>
              ) : nextLockedHint ? (
                claudeMode ? (
                  <>
                    Delving deeper — your next nuanced insight unlocks in{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {nextLockedHint.unlockAt - guesses.length} more strategic{' '}
                      {nextLockedHint.unlockAt - guesses.length === 1
                        ? 'guess'
                        : 'guesses'}
                    </strong>
                  </>
                ) : (
                  <>
                    Next hint in{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {nextLockedHint.unlockAt - guesses.length}{' '}
                      {nextLockedHint.unlockAt - guesses.length === 1
                        ? 'guess'
                        : 'guesses'}
                    </strong>
                  </>
                )
              ) : (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  {claudeMode
                    ? "All comprehensive insights unlocked — let's leverage them!"
                    : 'All hints unlocked!'}
                </span>
              )}
            </div>

            {/* Hint Cards */}
            <div className="flex flex-col gap-2">
              {allHints.map((hint) => {
                const isUnlocked = guesses.length >= hint.unlockAt;
                const isRevealed = revealedHintSet.has(hint.id);
                const remaining = Math.max(0, hint.unlockAt - guesses.length);
                const displayLabel = claudeMode
                  ? (CLAUDE_HINT_LABELS[hint.id] ?? hint.label)
                  : hint.label;

                if (isRevealed) {
                  return (
                    <div
                      key={hint.id}
                      className="flex flex-col gap-1 rounded-xl border border-emerald-200 bg-white px-3 py-2.5 shadow-2xs dark:border-emerald-500/30 dark:bg-zinc-950/80"
                    >
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                        {displayLabel}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {hint.colorDots && (
                          <span className="inline-flex items-center gap-1">
                            {hint.colorDots.map((hex, i) => (
                              <span
                                key={`${hex}-${i}`}
                                className="h-3 w-3 rounded-full border border-zinc-300 dark:border-zinc-600"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </span>
                        )}
                        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {hint.value}
                        </span>
                      </div>
                    </div>
                  );
                }

                if (isUnlocked && status === 'playing') {
                  return (
                    <button
                      key={hint.id}
                      type="button"
                      onClick={() => handleRevealHint(hint.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-left transition-colors hover:border-amber-400 hover:bg-amber-100/80 dark:border-amber-500/40 dark:bg-amber-500/15 dark:hover:border-amber-400/60 dark:hover:bg-amber-500/25"
                    >
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                          {displayLabel}
                        </span>
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300/90">
                          {claudeMode
                            ? 'Ready to delve in — click to unpack!'
                            : 'Available · Click to reveal'}
                        </span>
                      </div>
                      <Eye className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" />
                    </button>
                  );
                }

                return (
                  <div
                    key={hint.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200/80 bg-zinc-100/70 px-3 py-2.5 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-500"
                  >
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        {displayLabel}
                      </span>
                      <span className="text-[11px]">
                        {status !== 'playing'
                          ? claudeMode
                            ? 'Thoughtfully left untouched'
                            : 'Not used'
                          : claudeMode
                            ? `Unlocks in ${remaining} thoughtful ${
                                remaining === 1 ? 'guess' : 'guesses'
                              }`
                            : `${remaining} ${remaining === 1 ? 'guess' : 'guesses'} left`}
                      </span>
                    </div>
                    <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-600" />
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
