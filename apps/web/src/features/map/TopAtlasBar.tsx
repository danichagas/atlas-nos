import {
  BookOpen,
  Check,
  Copy,
  Layers,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Plus,
  Search,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { BASEMAP_OPTIONS, type BasemapStyle } from '../../lib/basemap-style.ts';
import { formatLongDate } from '../../lib/geo.ts';
import { type GeocodedPlace, searchCitiesAndDistricts } from '../../lib/geocoding.ts';
import type { SavedCityLocation } from '../../lib/last-location.ts';
import type { CoupleMeResponse, MemoryItem } from '../../types/api.ts';

export type MapFilter = 'ALL' | 'MEMORY' | 'CAPSULE';

const CITY_SEARCH_DEBOUNCE_MS = 450;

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
  mapCenter: { lat: number; lng: number };
  activeCityName?: string | null;
  onFilterChange: (next: MapFilter) => void;
  onBasemapStyleChange: (next: BasemapStyle) => void;
  onSelectMemoryFromIndex: (item: MemoryItem) => void;
  onJumpToCity: (city: SavedCityLocation) => void;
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
  mapCenter,
  activeCityName = null,
  onFilterChange,
  onBasemapStyleChange,
  onSelectMemoryFromIndex,
  onJumpToCity,
  onOpenProfileClick,
  onNewMemoryClick,
  onRequestLogout,
}: TopAtlasBarProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [citySearchOpen, setCitySearchOpen] = useState(false);

  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<GeocodedPlace[]>([]);
  const [isSearchingCity, setIsSearchingCity] = useState(false);
  const [citySearchCompleted, setCitySearchCompleted] = useState(false);

  const citySearchContainerRef = useRef<HTMLDivElement | null>(null);
  const cityInputRef = useRef<HTMLInputElement | null>(null);
  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  const cancelPendingCitySearch = useCallback(() => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
  }, []);

  const resetCitySearch = useCallback(() => {
    cancelPendingCitySearch();
    setCityQuery('');
    setCityResults([]);
    setIsSearchingCity(false);
    setCitySearchCompleted(false);
  }, [cancelPendingCitySearch]);

  useEffect(() => {
    return () => {
      cancelPendingCitySearch();
    };
  }, [cancelPendingCitySearch]);

  useEffect(() => {
    if (!citySearchOpen) return;

    const handleOutsidePointer = (event: MouseEvent | PointerEvent) => {
      if (citySearchContainerRef.current && !citySearchContainerRef.current.contains(event.target as Node)) {
        resetCitySearch();
        setCitySearchOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        resetCitySearch();
        setCitySearchOpen(false);
      }
    };

    document.addEventListener('pointerdown', handleOutsidePointer, true);
    document.addEventListener('mousedown', handleOutsidePointer, true);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      document.removeEventListener('mousedown', handleOutsidePointer, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [citySearchOpen, resetCitySearch]);

  function handleToggleCitySearch() {
    const nextOpen = !citySearchOpen;
    setIndexOpen(false);
    setLayersOpen(false);
    setCitySearchOpen(nextOpen);
    if (nextOpen) {
      window.setTimeout(() => cityInputRef.current?.focus(), 40);
    } else {
      resetCitySearch();
    }
  }

  function handleCityQueryChange(value: string) {
    setCityQuery(value);
    setCitySearchCompleted(false);
    cancelPendingCitySearch();

    if (value.trim().length < 2) {
      setCityResults([]);
      setIsSearchingCity(false);
      return;
    }

    setIsSearchingCity(true);
    const refCenter = { lat: mapCenter.lat, lng: mapCenter.lng };

    searchTimerRef.current = window.setTimeout(() => {
      const controller = new AbortController();
      searchAbortRef.current = controller;

      void searchCitiesAndDistricts(value, {
        signal: controller.signal,
        reference: refCenter,
      }).then((items) => {
        if (controller.signal.aborted) return;
        setCityResults(items);
        setIsSearchingCity(false);
        setCitySearchCompleted(true);
      });
    }, CITY_SEARCH_DEBOUNCE_MS);
  }

  function handleSelectCity(place: GeocodedPlace) {
    resetCitySearch();
    setCitySearchOpen(false);
    onJumpToCity({
      name: place.primaryName,
      lat: place.lat,
      lng: place.lng,
    });
  }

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
      {/* Cluster Esquerdo: Identidade do Casal + Avatar clicável com ícone Settings */}
      <div className="atlas-glass pointer-events-auto flex items-center gap-3 rounded-2xl px-3.5 py-2.5">
        <div
          role="button"
          tabIndex={0}
          onClick={onOpenProfileClick}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onOpenProfileClick();
            }
          }}
          title="Abrir configurações do perfil e casal"
          className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl focus:outline-none"
        >
          <div className="flex -space-x-2 rounded-full">
            {members.map((member) => {
              const avatarUrl = member.id === currentUserId ? currentUserAvatarUrl : member.avatarUrl;
              const memberNickname = member.nickname?.trim() || null;
              const primaryName = memberNickname || member.name;
              const hoverTitle =
                memberNickname && memberNickname !== member.name ? `${memberNickname} (${member.name})` : member.name;
              return (
                <UserAvatar
                  key={member.id}
                  name={primaryName}
                  title={hoverTitle}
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
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-serif text-lg leading-tight font-medium text-zinc-100 transition group-hover:text-rose-200">
                {couple?.name ?? 'Nosso Atlas'}
              </span>
              <Settings className="size-3.5 shrink-0 text-zinc-500 transition group-hover:rotate-45 group-hover:text-zinc-200" />
            </div>

            {members.length > 0 && (
              <p className="mt-0.5 max-w-[220px] truncate text-[11px] text-zinc-400 sm:max-w-[280px]">
                {members.map((member, idx) => {
                  const nick = member.nickname?.trim() || null;
                  return (
                    <span key={member.id}>
                      {idx > 0 && <span className="text-zinc-600"> · </span>}
                      <span className="text-zinc-300">{nick || member.name}</span>
                      {nick && nick !== member.name && <span className="text-zinc-500"> ({member.name})</span>}
                    </span>
                  );
                })}
              </p>
            )}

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

        {couple && waitingPartner && (
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            title="Copiar código de convite"
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 font-mono text-[10.5px] text-amber-300 transition hover:bg-amber-400/20"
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

      {/* Cluster Central: Lentes de Filtro + Índice Rápido + Ir para cidade */}
      <div className="relative flex flex-wrap items-center gap-2">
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
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition ${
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

        {/* Navegação rápida por cidade / bairro (ideal para PCs sem GPS) */}
        <div ref={citySearchContainerRef} className="pointer-events-auto relative">
          <button
            type="button"
            onClick={handleToggleCitySearch}
            title="Navegar rapidamente para uma cidade ou bairro"
            className={`atlas-glass inline-flex cursor-pointer items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-medium transition ${
              citySearchOpen ? 'border-zinc-600 text-zinc-100' : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            <Search className="size-3.5 text-zinc-400" />
            <MapPin className="size-3.5 text-rose-400" />
            <span className="max-w-[130px] truncate">{activeCityName ?? 'Ir para cidade...'}</span>
          </button>

          {citySearchOpen && (
            <div className="atlas-glass animate-vault-reveal fixed inset-x-4 top-28 z-[950] max-w-[calc(100vw-2rem)] rounded-2xl p-2.5 sm:absolute sm:inset-x-auto sm:top-12 sm:left-0 sm:w-80">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  ref={cityInputRef}
                  type="text"
                  value={cityQuery}
                  onChange={(e) => handleCityQueryChange(e.target.value)}
                  placeholder="Ir para cidade ou bairro..."
                  aria-label="Ir para cidade ou bairro"
                  className="w-full rounded-xl border border-zinc-700/80 bg-zinc-950/95 py-2 pr-8 pl-8.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                />
                {isSearchingCity && (
                  <Loader2 className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-zinc-400" />
                )}
                {!isSearchingCity && cityQuery && (
                  <button
                    type="button"
                    onClick={resetCitySearch}
                    aria-label="Limpar busca de cidade"
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {cityResults.length > 0 && (
                <ul className="mt-2 max-h-56 divide-y divide-zinc-800/80 overflow-y-auto rounded-xl border border-zinc-800/80 bg-zinc-950/85">
                  {cityResults.map((place) => (
                    <li key={place.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectCity(place)}
                        className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-2 text-left transition hover:bg-zinc-800/85"
                      >
                        <MapPin className="mt-0.5 size-3.5 shrink-0 text-rose-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-zinc-100">
                            {place.primaryName}
                          </span>
                          {place.secondaryText && (
                            <span className="block truncate text-[11px] text-zinc-400">{place.secondaryText}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {citySearchCompleted && !isSearchingCity && cityResults.length === 0 && cityQuery.trim().length >= 2 && (
                <p className="mt-2 px-1 text-[11px] text-zinc-400">Nenhuma cidade ou bairro encontrado no Brasil.</p>
              )}
            </div>
          )}
        </div>

        {memories.length > 0 && (
          <div className="pointer-events-auto relative">
            <button
              type="button"
              onClick={() => {
                setLayersOpen(false);
                setCitySearchOpen(false);
                setIndexOpen((prev) => !prev);
              }}
              className="atlas-glass inline-flex cursor-pointer items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:text-zinc-100"
            >
              <BookOpen className="size-3.5 text-rose-400" />
              <span className="hidden sm:inline">Índice</span>
            </button>

            {indexOpen && (
              <div className="atlas-glass animate-vault-reveal fixed inset-x-4 top-28 z-[950] max-w-[calc(100vw-2rem)] rounded-2xl p-2 sm:absolute sm:inset-x-auto sm:top-12 sm:left-0 sm:w-72">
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
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-zinc-800/70"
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

      {/* Cluster Direito: Seletor de Temas Responsivo + Nova Lembrança + Sair */}
      <div className="pointer-events-auto flex items-center gap-2">
        <div className="relative">
          <button
            type="button"
            aria-expanded={layersOpen}
            aria-haspopup="menu"
            onClick={() => {
              setIndexOpen(false);
              setCitySearchOpen(false);
              setLayersOpen((prev) => !prev);
            }}
            title="Escolher estilo do mapa"
            className={`atlas-glass inline-flex cursor-pointer items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-medium transition ${
              layersOpen ? 'border-zinc-600 text-zinc-100' : 'text-zinc-300 hover:text-zinc-100'
            }`}
          >
            <Layers className="size-3.5 text-rose-400" />
            <span className="hidden md:inline">{activeLayerLabel}</span>
          </button>

          {layersOpen && (
            <>
              <div
                aria-hidden="true"
                onClick={() => setLayersOpen(false)}
                className="pointer-events-auto fixed inset-0 z-[940] bg-black/50 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none"
              />
              <div
                role="menu"
                aria-label="Camada cartográfica"
                className="atlas-glass animate-vault-reveal pointer-events-auto fixed inset-x-4 bottom-6 z-[950] w-auto max-w-[calc(100vw-2rem)] rounded-2xl p-2.5 sm:inset-x-auto sm:top-28 sm:right-6 sm:bottom-auto sm:w-72 sm:max-w-[calc(100vw-3rem)] lg:absolute lg:top-12 lg:right-0 lg:w-68"
              >
                <div className="mb-1 flex items-center justify-between px-2.5 py-1">
                  <span className="text-[11px] font-medium text-zinc-400">Camada cartográfica</span>
                  <button
                    type="button"
                    onClick={() => setLayersOpen(false)}
                    aria-label="Fechar menu de camadas"
                    className="cursor-pointer rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 sm:hidden"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  {BASEMAP_OPTIONS.map((opt) => {
                    const selected = opt.id === basemapStyle;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          onBasemapStyleChange(opt.id);
                          setLayersOpen(false);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                          selected
                            ? 'border-rose-400/35 bg-zinc-800/95 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                            : 'border-transparent text-zinc-300 hover:bg-zinc-800/60 hover:text-zinc-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium">{opt.label}</div>
                          <div className="truncate text-[10.5px] text-zinc-500">{opt.hint}</div>
                        </div>
                        {selected && <Check className="size-3.5 shrink-0 text-rose-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={onNewMemoryClick}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl bg-rose-400 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_0_24px_rgba(251,113,133,0.32)] transition hover:bg-rose-300"
        >
          <Plus className="size-4" strokeWidth={2.25} />
          <span>Nova Lembrança</span>
        </button>

        <button
          type="button"
          onClick={onRequestLogout}
          title="Encerrar sessão"
          aria-label="Encerrar sessão"
          className="atlas-glass inline-flex size-9 cursor-pointer items-center justify-center rounded-2xl text-zinc-400 transition hover:text-zinc-100"
        >
          <LogOut className="size-3.5" />
        </button>
      </div>
    </header>
  );
}
