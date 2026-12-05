import { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Shuffle,
  Flag,
  EyeOff,
  SlidersHorizontal,
  Sparkles,
  HelpCircle,
  Flame,
  Calendar,
} from 'lucide-react';
import type { FlagEntry, GuessEntry } from '../types';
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
}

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

export function GameView({
  allFlags,
  maskCacheVersion,
  onInspectFlag,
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
  const [dailyCompleted, setDailyCompleted] = useState<boolean>(
    initialSavedDaily ? initialSavedDaily.status !== 'playing' : false
  );
  const [isRestoringDaily, setIsRestoringDaily] = useState<boolean>(
    Boolean(initialSavedDaily && initialSavedDaily.guessCodes.length > 0)
  );
  const [hardMode, setHardMode] = useState(false);
  const [isComparing, setIsComparing] = useState(false);

  // Restore saved daily guesses (recomputing green/black masks from stored codes)
  const restoreDailyRound = useCallback(
    async (cacheVersion: number) => {
      const saved = loadSavedDailyState(dailyInfo.dateKey, dailyInfo.flag.code);
      setMode('daily');
      setTargetFlag(dailyInfo.flag);

      if (!saved) {
        setGuesses([]);
        setStatus('playing');
        setDailyCompleted(false);
        setIsRestoringDaily(false);
        return;
      }

      setStatus(saved.status);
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
        // Display newest first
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

  const startRandomGame = useCallback(() => {
    const next = pickRandomFlag(allFlags, targetFlag.code);
    setMode('random');
    setTargetFlag(next);
    setGuesses([]);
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
      });
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'daily' ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <Calendar className="h-3.5 w-3.5 text-emerald-600" />
              Daily Flag · {formatDateLabel(dailyInfo.dateKey)}
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-700">
                <Shuffle className="h-3.5 w-3.5 text-zinc-500" />
                Random Mode
              </span>
              <button
                type="button"
                onClick={() => restoreDailyRound(maskCacheVersion)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50"
              >
                <Calendar className="h-3.5 w-3.5 text-emerald-600" />
                Daily Flag
              </button>
            </>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={hardMode}
            onClick={() => setHardMode((v) => !v)}
            title="Hide the flags of your guesses for an extra challenge"
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              hardMode
                ? 'border-amber-400 bg-amber-50 text-amber-800'
                : 'border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
            }`}
          >
            <Flame
              className={`h-3.5 w-3.5 ${
                hardMode ? 'text-amber-600' : 'text-zinc-400'
              }`}
            />
            <span>Hard Mode</span>
            <span
              className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                hardMode ? 'bg-amber-500' : 'bg-zinc-300'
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
            >
              <EyeOff className="h-3.5 w-3.5" />
              Give Up
            </button>
          )}
          {(mode === 'random' || dailyCompleted) && (
            <button
              type="button"
              onClick={startRandomGame}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
            >
              <Shuffle className="h-3.5 w-3.5" />
              {mode === 'daily' ? 'Play Random Flag' : 'New Random Flag'}
            </button>
          )}
        </div>
      </div>

      {/* Hero Display above the input:
          - Before any guess: Hidden Flag graphic
          - After 1+ guesses (while playing): Most recent guess
          - On win or give up: Revealed target flag */}
      {status === 'playing' ? (
        latestGuess === null ? (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 sm:p-8 text-center">
            <div className="flex aspect-4/3 w-full max-w-[480px] items-center justify-center rounded-xl border-2 border-dashed border-zinc-300 bg-white shadow-xs">
              <div className="flex flex-col items-center gap-2 text-zinc-400">
                <HelpCircle className="h-12 w-12 text-emerald-600/80" />
                <span className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
                  {isRestoringDaily
                    ? 'Loading Daily Progress...'
                    : mode === 'daily'
                      ? "Today's Hidden Flag"
                      : 'Hidden Flag'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-zinc-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" />
                Green = matching color
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-sm bg-zinc-950" />
                Black = different color
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-6 sm:p-8 text-center">
            {hardMode ? (
              <div className="w-full max-w-[540px] overflow-hidden rounded-xl border border-zinc-300 bg-black shadow-md">
                <img
                  src={latestGuess.comparison.dataUrl}
                  alt={`Latest guess color match mask for ${latestGuess.flag.name}`}
                  className="pixel-mask block aspect-4/3 w-full"
                />
              </div>
            ) : (
              <div className="grid w-full max-w-4xl grid-cols-1 gap-5 sm:grid-cols-2">
                <div className="overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-md">
                  <img
                    src={latestGuess.flag.flagUrl}
                    alt={latestGuess.flag.name}
                    className="block aspect-4/3 w-full object-cover"
                  />
                </div>
                <div className="overflow-hidden rounded-xl border border-zinc-300 bg-black shadow-md">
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
                <span className="rounded-md bg-zinc-200 px-2.5 py-0.5 font-mono text-sm font-medium text-zinc-700">
                  #{latestGuess.guessNumber}
                </span>
                <span className="text-2xl font-bold text-zinc-900">
                  {latestGuess.flag.name}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm text-zinc-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-emerald-500" />
                  Green = matching color
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-sm bg-zinc-950" />
                  Black = different color
                </span>
              </div>
            </div>
          </div>
        )
      ) : (
        <div
          className={`flex flex-col items-center gap-4 rounded-2xl border p-6 sm:p-8 text-center ${
            status === 'won'
              ? 'border-emerald-300 bg-emerald-50/70'
              : 'border-zinc-200 bg-zinc-50'
          }`}
        >
          <div className="flex items-center gap-2 text-base font-semibold">
            {status === 'won' ? (
              <>
                <Sparkles className="h-5 w-5 text-emerald-600" />
                <span className="text-emerald-800">
                  {mode === 'daily'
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
                <Flag className="h-5 w-5 text-zinc-500" />
                <span className="text-zinc-600">
                  {mode === 'daily'
                    ? "Today's hidden flag was:"
                    : 'The hidden flag was:'}
                </span>
              </>
            )}
          </div>

          <img
            src={targetFlag.flagUrl}
            alt={targetFlag.name}
            className="aspect-4/3 w-full max-w-[510px] rounded-xl border border-zinc-300 object-cover shadow-md"
          />

          <div>
            <h2 className="text-2xl font-bold text-zinc-900">{targetFlag.name}</h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              {targetFlag.continent}
              {targetFlag.capital ? ` · Capital: ${targetFlag.capital}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={startRandomGame}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-500"
            >
              <Shuffle className="h-4 w-4" />
              Play Random Flag
            </button>
            {onInspectFlag && (
              <button
                type="button"
                onClick={() => onInspectFlag(targetFlag.code)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100"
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
          placeholder={
            status === 'playing'
              ? 'Guess a country or territory...'
              : 'Play a random flag to keep playing'
          }
        />
      </div>

      {/* Guesses List */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span className="font-semibold uppercase tracking-wider">
            Guesses ({guesses.length})
          </span>
        </div>

        {guesses.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 bg-zinc-50/60 px-6 py-10 text-center text-sm text-zinc-500">
            Enter any country above to compare its normalized color mask against
            the hidden flag. Matching regions appear in{' '}
            <span className="font-semibold text-emerald-600">green</span>;
            non-matching regions appear in{' '}
            <span className="font-semibold text-zinc-900">black</span>.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {guesses.map((entry) => (
              <div
                key={entry.flag.code}
                className={`flex flex-col items-center gap-4 rounded-2xl border p-4 sm:flex-row ${
                  entry.isCorrect
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-zinc-200 bg-white shadow-xs'
                }`}
              >
                {/* Guessed Flag (normal mode) + Green & Black Comparison Mask */}
                <div className="flex shrink-0 items-center gap-3">
                  {!hardMode && (
                    <div className="overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-xs">
                      <img
                        src={entry.flag.flagUrl}
                        alt={entry.flag.name}
                        className="block aspect-4/3 w-36 object-cover sm:w-52 md:w-60"
                      />
                    </div>
                  )}
                  <div className="overflow-hidden rounded-lg border border-zinc-300 bg-black shadow-xs">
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
                  <span className="rounded-md bg-zinc-100 px-2.5 py-0.5 font-mono text-sm text-zinc-600">
                    #{entry.guessNumber}
                  </span>
                  <h3 className="text-xl font-bold text-zinc-900">
                    {entry.flag.name}
                  </h3>
                  {entry.isCorrect && (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      Correct!
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
