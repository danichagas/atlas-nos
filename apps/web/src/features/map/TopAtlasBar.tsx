import { BookOpen, Check, Copy, Layers, Lock, LogOut, MapPin, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { formatLongDate } from '../../lib/geo.ts';
import type { CoupleMeResponse, MemoryItem } from '../../types/api.ts';

export type MapFilter = 'ALL' | 'MEMORY' | 'CAPSULE';
export type BasemapStyle = 'google-dark' | 'google-standard' | 'google-hybrid' | 'nocturne' | 'streets';

const BASEMAP_OPTIONS: ReadonlyArray<{ id: BasemapStyle; label: string; hint: string }> = [
  { id: 'google-dark', label: 'Google Escuro', hint: 'Google Maps completo em modo noturno' },
  { id: 'google-standard', label: 'Google Padrão', hint: 'Google Maps clássico colorido' },
  { id: 'google-hybrid', label: 'Google Satélite', hint: 'Satélite + ruas e lugares do Google' },
  { id: 'nocturne', label: 'Nocturne', hint: 'Cartografia minimalista escura (Esri)' },
  { id: 'streets', label: 'Ruas', hint: 'OpenStreetMap calibrado escuro' },
];

interface TopAtlasBarProps {
  couple: CoupleMeResponse | undefined;
  currentUserId: string;
  currentUserAvatarUrl: string | null;
  memories: MemoryItem[];
  memoriesOnlyCount: number;
  capsulesCount: number;
  lockedCapsulesCount: number;
  filter: MapFilter;
  basemapStyle: BasemapStyle;
  onFilterChange: (next: MapFilter) => void;
  onBasemapStyleChange: (next: BasemapStyle) => void;
  onSelectMemoryFromIndex: (item: MemoryItem) => void;
  onOpenProfileClick: () => void;
  onNewMemoryClick: () => void;
  onRequestLogout: () => void;
}

export function TopAtlasBar({
  couple,
  currentUserId,
  currentUserAvatarUrl,
  memories,
  memoriesOnlyCount,
  capsulesCount,
  lockedCapsulesCount,
  filter,
  basemapStyle,
  onFilterChange,
  onBasemapStyleChange,
  onSelectMemoryFromIndex,
  onOpenProfileClick,
  onNewMemoryClick,
  onRequestLogout,
}: TopAtlasBarProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);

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

  const members = couple?.members ?? [];
  const waitingPartner = couple ? members.length < 2 : false;
  const totalCount = memoriesOnlyCount + capsulesCount;
  const activeLayerLabel = BASEMAP_OPTIONS.find((opt) => opt.id === basemapStyle)?.label ?? 'Mapa';

  return (
    <header className="pointer-events-none fixed inset-x-0 top-4 z-[900] mx-auto flex max-w-[1440px] flex-wrap items-start justify-between gap-3 px-4 sm:px-6">
      {/* Cluster Esquerdo: Identidade do Casal + Fotos de Perfil */}
      <div className="atlas-glass pointer-events-auto flex items-center gap-3.5 rounded-2xl px-4 py-2.5">
        <button
          type="button"
          onClick={onOpenProfileClick}
          title="Editar foto de perfil e ver membros do casal"
          className="group flex -space-x-2 rounded-full focus:outline-none"
        >
          {members.map((member) => {
            const avatarUrl = member.id === currentUserId ? currentUserAvatarUrl : member.avatarUrl;
            return (
              <UserAvatar
                key={member.id}
                name={member.name}
                avatarUrl={avatarUrl}
                size="sm"
                className="ring-2 ring-[#09090B] transition group-hover:border-rose-400/60"
              />
            );
          })}
          {waitingPartner && (
            <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-amber-400/50 bg-amber-400/10 text-xs font-medium text-amber-300 ring-2 ring-[#09090B]">
              +1
            </span>
          )}
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenProfileClick}
              className="truncate font-serif text-lg leading-tight font-medium text-zinc-100 transition hover:text-rose-200"
            >
              {couple?.name ?? 'Nosso Atlas'}
            </button>
            {couple && (
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                title="Copiar código de convite"
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] transition ${
                  waitingPartner
                    ? 'border-amber-400/35 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20'
                    : 'border-zinc-800 bg-zinc-950/75 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {copiedCode ? (
                  <>
                    <Check className="size-2.5 text-emerald-400" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="size-2.5" />
                    {couple.inviteCode}
                  </>
                )}
              </button>
            )}
          </div>

          <div className="mt-0.5 flex items-center gap-3 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-[#FB7185]" />
              {memoriesOnlyCount} {memoriesOnlyCount === 1 ? 'memória' : 'memórias'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Lock className="size-2.5 text-[#FBBF24]" />
              {capsulesCount} {capsulesCount === 1 ? 'cápsula' : 'cápsulas'}
              {lockedCapsulesCount > 0 && (
                <span className="text-zinc-500">
                  ({lockedCapsulesCount} selada{lockedCapsulesCount > 1 ? 's' : ''})
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Cluster Central: Lentes de Filtro + Índice Rápido */}
      <div className="relative flex items-center gap-2">
        <nav
          aria-label="Filtrar marcadores"
          className="atlas-glass pointer-events-auto flex items-center gap-0.5 rounded-2xl p-1 text-xs"
        >
          {(
            [
              { id: 'ALL', label: 'Todos', count: totalCount },
              { id: 'MEMORY', label: 'Memórias', count: memoriesOnlyCount },
              { id: 'CAPSULE', label: 'Cápsulas', count: capsulesCount },
            ] as const
          ).map((option) => {
            const active = filter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onFilterChange(option.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition ${
                  active
                    ? 'bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span>{option.label}</span>
                <span className={`font-mono text-[10px] ${active ? 'text-zinc-300' : 'text-zinc-500'}`}>
                  {option.count}
                </span>
              </button>
            );
          })}
        </nav>

        {memories.length > 0 && (
          <div className="pointer-events-auto relative">
            <button
              type="button"
              onClick={() => {
                setLayersOpen(false);
                setIndexOpen((prev) => !prev);
              }}
              className="atlas-glass inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:text-zinc-100"
            >
              <BookOpen className="size-3.5 text-rose-400" />
              <span className="hidden sm:inline">Índice</span>
            </button>

            {indexOpen && (
              <div className="atlas-glass animate-vault-reveal absolute top-12 right-0 w-72 rounded-2xl p-2 sm:left-0 sm:right-auto">
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-zinc-400">
                  Lugares marcados ({memories.length})
                </div>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {memories.map((item) => {
                    const locked = item.type === 'CAPSULE' && !item.isUnlocked;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setIndexOpen(false);
                          onSelectMemoryFromIndex(item);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-zinc-800/70"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-zinc-100">{item.title}</div>
                          <div className="truncate text-[10.5px] text-zinc-500">
                            {locked
                              ? 'Cofre selado'
                              : (item.placeName ??
                                (item.memoryDate ? formatLongDate(item.memoryDate) : 'Coordenada salva'))}
                          </div>
                        </div>
                        {locked ? (
                          <Lock className="size-3.5 shrink-0 text-amber-400" />
                        ) : item.type === 'CAPSULE' ? (
                          <Sparkles className="size-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <MapPin className="size-3.5 shrink-0 text-rose-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cluster Direito: Seletor de Mapa (Google / Nocturne / Ruas) + Nova Lembrança + Sair */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setIndexOpen(false);
              setLayersOpen((prev) => !prev);
            }}
            title="Escolher estilo do mapa"
            className="atlas-glass inline-flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-medium text-zinc-300 transition hover:text-zinc-100"
          >
            <Layers className="size-3.5 text-rose-400" />
            <span className="hidden md:inline">{activeLayerLabel}</span>
          </button>

          {layersOpen && (
            <div className="atlas-glass animate-vault-reveal absolute top-12 right-0 w-64 rounded-2xl p-2">
              <div className="px-2.5 py-1.5 text-[11px] font-medium text-zinc-400">Camada cartográfica</div>
              <div className="space-y-1">
                {BASEMAP_OPTIONS.map((opt) => {
                  const selected = opt.id === basemapStyle;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        onBasemapStyleChange(opt.id);
                        setLayersOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        selected ? 'bg-zinc-800/90 text-zinc-100' : 'text-zinc-300 hover:bg-zinc-800/50'
                      }`}
                    >
                      <div>
                        <div className="font-medium">{opt.label}</div>
                        <div className="text-[10.5px] text-zinc-500">{opt.hint}</div>
                      </div>
                      {selected && <Check className="size-3.5 shrink-0 text-rose-400" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onNewMemoryClick}
          className="inline-flex items-center gap-1.5 rounded-2xl bg-rose-400 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(251,113,133,0.32)] transition hover:bg-rose-300"
        >
          <Plus className="size-4" strokeWidth={2.25} />
          <span>Nova Lembrança</span>
        </button>

        <button
          type="button"
          onClick={onRequestLogout}
          title="Encerrar sessão"
          aria-label="Encerrar sessão"
          className="atlas-glass inline-flex size-9 items-center justify-center rounded-2xl text-zinc-400 transition hover:text-zinc-100"
        >
          <LogOut className="size-3.5" />
        </button>
      </div>
    </header>
  );
}
