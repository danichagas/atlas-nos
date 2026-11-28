import { Check, Copy, Lock, LogOut, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { CoupleMeResponse } from '../../types/api.ts';

export type MapFilter = 'ALL' | 'MEMORY' | 'CAPSULE';

interface TopAtlasBarProps {
  couple: CoupleMeResponse | undefined;
  memoriesOnlyCount: number;
  capsulesCount: number;
  lockedCapsulesCount: number;
  filter: MapFilter;
  onFilterChange: (next: MapFilter) => void;
  onNewMemoryClick: () => void;
  onLogout: () => void;
}

export function TopAtlasBar({
  couple,
  memoriesOnlyCount,
  capsulesCount,
  lockedCapsulesCount,
  filter,
  onFilterChange,
  onNewMemoryClick,
  onLogout,
}: TopAtlasBarProps) {
  const [copiedCode, setCopiedCode] = useState(false);

  async function handleCopyInvite() {
    if (!couple?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(couple.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  }

  const waitingPartner = couple ? couple.members.length < 2 : false;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-4 z-[900] flex justify-center px-4">
      <div className="pointer-events-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 shadow-2xl backdrop-blur-md">
        {/* Identidade do casal + contadores */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-serif text-lg font-medium text-zinc-100 sm:text-xl">
                {couple?.name ?? 'Nosso Atlas'}
              </h1>
              {couple && (
                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  title="Copiar código de convite do casal"
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] transition ${
                    waitingPartner
                      ? 'border-amber-400/35 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
                      : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {copiedCode ? (
                    <>
                      <Check className="size-3 text-emerald-400" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      {couple.inviteCode}
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-[#FB7185]" />
                {memoriesOnlyCount} {memoriesOnlyCount === 1 ? 'memória' : 'memórias'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3 text-[#FBBF24]" />
                {capsulesCount} {capsulesCount === 1 ? 'cápsula' : 'cápsulas'}
                {lockedCapsulesCount > 0 && (
                  <span className="text-zinc-500">
                    ({lockedCapsulesCount} selada{lockedCapsulesCount > 1 ? 's' : ''})
                  </span>
                )}
              </span>
              {couple && couple.stats.unlockedCapsules > 0 && (
                <span className="hidden items-center gap-1 text-emerald-400/90 sm:inline-flex">
                  <Sparkles className="size-3" />
                  {couple.stats.unlockedCapsules} revelada{couple.stats.unlockedCapsules > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Filtro + Ações */}
        <div className="flex flex-wrap items-center gap-2">
          <nav
            aria-label="Filtrar marcadores"
            className="flex items-center rounded-xl border border-zinc-800 bg-zinc-950/80 p-0.5 text-xs"
          >
            {(
              [
                { id: 'ALL', label: 'Todos' },
                { id: 'MEMORY', label: 'Memórias' },
                { id: 'CAPSULE', label: 'Cápsulas' },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onFilterChange(option.id)}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  filter === option.id ? 'bg-zinc-800 text-zinc-100 shadow-xs' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {option.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={onNewMemoryClick}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 shadow-[0_0_20px_rgba(251,113,133,0.28)] transition hover:bg-rose-300"
          >
            <Plus className="size-4" strokeWidth={2.2} />
            <span>Nova Lembrança</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            title="Encerrar sessão"
            aria-label="Encerrar sessão"
            className="inline-flex size-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
          >
            <LogOut className="size-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
