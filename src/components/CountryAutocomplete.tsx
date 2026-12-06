import { useState, useRef, useEffect, useMemo } from 'react';
import { Search, Check } from 'lucide-react';
import type { FlagEntry } from '../types';

interface CountryAutocompleteProps {
  flags: FlagEntry[];
  guessedCodes: Set<string>;
  disabled?: boolean;
  onSelect: (flag: FlagEntry) => void;
  placeholder?: string;
  claudeMode?: boolean;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CountryAutocomplete({
  flags,
  guessedCodes,
  disabled = false,
  onSelect,
  placeholder = 'Type a country or territory name...',
  claudeMode = false,
}: CountryAutocompleteProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => {
    const q = normalizeText(query);
    if (!q) {
      return flags.filter((f) => !guessedCodes.has(f.code)).slice(0, 12);
    }

    const scored: { flag: FlagEntry; score: number }[] = [];
    for (const flag of flags) {
      const nameNorm = normalizeText(flag.name);
      const codeNorm = flag.code.toLowerCase();
      const aliasesNorm = flag.aliases.map(normalizeText);

      let score = -1;
      if (nameNorm === q || aliasesNorm.includes(q)) {
        score = 100;
      } else if (nameNorm.startsWith(q)) {
        score = 80;
      } else if (aliasesNorm.some((a) => a.startsWith(q))) {
        score = 70;
      } else if (codeNorm === q) {
        score = 65;
      } else if (nameNorm.includes(q)) {
        score = 40;
      } else if (aliasesNorm.some((a) => a.includes(q))) {
        score = 30;
      }

      if (score > 0) {
        if (guessedCodes.has(flag.code)) score -= 50;
        scored.push({ flag, score });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.flag.name.localeCompare(b.flag.name));
    return scored.slice(0, 10).map((s) => s.flag);
  }, [flags, guessedCodes, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function commitSelection(flag: FlagEntry) {
    if (guessedCodes.has(flag.code)) return;
    onSelect(flag);
    setQuery('');
    setIsOpen(false);
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) =>
        matches.length ? (prev - 1 + matches.length) % matches.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = matches[activeIndex];
      if (target && !guessedCodes.has(target.code)) {
        commitSelection(target);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className="w-full rounded-xl border border-zinc-300 bg-white py-3 pl-10 pr-4 text-sm text-zinc-900 shadow-xs placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/25 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:disabled:bg-zinc-900/50 dark:disabled:text-zinc-600"
        />
      </div>

      {isOpen && !disabled && (
        <div className="absolute z-30 mt-1.5 max-h-72 w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          {matches.length === 0 ? (
            <div className="px-4 py-3 text-sm text-zinc-500 dark:text-zinc-400">
              {claudeMode
                ? "Great question! That nation doesn't appear to exist in our curated sovereign tapestry — let's pivot and try another."
                : 'No matching country or territory found.'}
            </div>
          ) : (
            <ul role="listbox" className="py-1">
              {matches.map((flag, idx) => {
                const alreadyGuessed = guessedCodes.has(flag.code);
                const isActive = idx === activeIndex;
                return (
                  <li key={flag.code} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      disabled={alreadyGuessed}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitSelection(flag)}
                      className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition-colors ${
                        alreadyGuessed
                          ? 'cursor-not-allowed text-zinc-400 dark:text-zinc-500'
                          : isActive
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'text-zinc-800 hover:bg-zinc-50 dark:text-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      <div className="flex flex-col">
                        <span className="font-medium">{flag.name}</span>
                        {flag.aliases.length > 0 && query.trim().length > 0 && (
                          <span className="text-xs text-zinc-400 dark:text-zinc-500">
                            {flag.aliases.slice(0, 2).join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-400 dark:text-zinc-500">{flag.continent}</span>
                        {alreadyGuessed && (
                          <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                            <Check className="h-3 w-3" />
                            {claudeMode ? 'Already Unpacked' : 'Guessed'}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
