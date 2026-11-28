import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  ImageIcon,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  ShieldAlert,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  calculateDistanceMeters,
  formatDateTimeShort,
  formatDmsCoordinates,
  formatLongDate,
  getCountdownParts,
} from '../../lib/geo.ts';
import type { MemoryItem } from '../../types/api.ts';

export interface ActivePosition {
  lat: number;
  lng: number;
  source: 'simulator' | 'browser-gps';
}

interface MemoryDrawerProps {
  memory: MemoryItem | null;
  activePosition: ActivePosition | null;
  isUnlocking: boolean;
  unlockError: string | null;
  justUnlocked: boolean;
  onClose: () => void;
  onAttemptUnlock: (memory: MemoryItem) => void;
  onEnableSimulatorNear: (lat: number, lng: number, radiusMeters: number | null) => void;
}

export function MemoryDrawer({
  memory,
  activePosition,
  isUnlocking,
  unlockError,
  justUnlocked,
  onClose,
  onAttemptUnlock,
  onEnableSimulatorNear,
}: MemoryDrawerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loadedImageId, setLoadedImageId] = useState<string | null>(null);
  const [photoSelection, setPhotoSelection] = useState<{ memoryId: string; index: number } | null>(null);

  const isOpen = memory !== null;
  const isLockedCapsule = memory?.type === 'CAPSULE' && !memory.isUnlocked;
  const activePhotoIndex = memory && photoSelection?.memoryId === memory.id ? photoSelection.index : 0;

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isLockedCapsule || !memory?.unlockAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isLockedCapsule, memory?.unlockAt]);

  const countdown = memory?.unlockAt ? getCountdownParts(memory.unlockAt, nowMs) : null;

  const liveDistanceMeters =
    memory && activePosition
      ? Math.round(calculateDistanceMeters(activePosition.lat, activePosition.lng, memory.lat, memory.lng))
      : null;

  const isInsideRadius =
    memory?.unlockRadiusMeters != null && liveDistanceMeters !== null
      ? liveDistanceMeters <= memory.unlockRadiusMeters
      : null;

  const currentMedia = memory?.media[activePhotoIndex] ?? null;
  const isMediaPending = currentMedia?.status === 'PENDING';
  const displayPhotoUrl = currentMedia ? (currentMedia.thumbnailUrl ?? currentMedia.originalUrl) : null;
  const isImageReady = currentMedia ? loadedImageId === currentMedia.id && !isMediaPending : false;

  return (
    <aside
      aria-hidden={!isOpen}
      className={`fixed top-0 right-0 z-[960] flex h-full w-full max-w-[420px] flex-col border-l border-zinc-800 bg-zinc-900/85 shadow-2xl backdrop-blur-md transition-transform duration-300 ease-out ${
        isOpen ? 'translate-x-0' : 'pointer-events-none translate-x-full'
      }`}
    >
      {memory && (
        <>
          {/* Cabeçalho do Drawer */}
          <div className="flex items-start justify-between gap-3 border-b border-zinc-800/90 px-6 py-5">
            <div className="min-w-0">
              <div className="mb-1.5 flex items-center gap-2 text-xs">
                {isLockedCapsule ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 font-medium text-amber-300">
                    <Lock className="size-3" />
                    Cofre selado
                  </span>
                ) : memory.type === 'CAPSULE' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 font-medium text-emerald-300">
                    <Unlock className="size-3" />
                    Cápsula revelada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-2.5 py-0.5 font-medium text-rose-300">
                    <Sparkles className="size-3" />
                    Memória
                  </span>
                )}
              </div>

              <h2 className="font-serif text-2xl leading-snug font-medium text-zinc-100">{memory.title}</h2>
              <p className="mt-1 font-mono text-[11px] text-zinc-500">{formatDmsCoordinates(memory.lat, memory.lng)}</p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Corpo do Drawer */}
          <div className="flex-1 overflow-y-auto px-6 py-6">
            {isLockedCapsule ? (
              /* === VISUAL DE COFRE SELADO === */
              <div className="space-y-5">
                <div className="relative overflow-hidden rounded-2xl border border-amber-400/25 bg-gradient-to-b from-amber-500/[0.08] via-zinc-950/90 to-zinc-950 p-6 text-center">
                  <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full border border-amber-400/35 bg-amber-400/10 text-amber-300 shadow-[0_0_32px_rgba(251,191,36,0.22)]">
                    <Lock className="size-6" strokeWidth={1.8} />
                  </div>
                  <p className="font-serif text-lg text-zinc-100">Conteúdo guardado a sete chaves</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    Nem a carta nem as fotografias desta cápsula trafegam pela rede enquanto os selos abaixo não forem
                    cumpridos.
                  </p>
                </div>

                {/* Regra 1: Contagem Regressiva de Tempo */}
                {memory.unlockAt && countdown && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                        <Clock className="size-3.5 text-amber-400" />
                        Selo temporal
                      </span>
                      <span>{formatDateTimeShort(memory.unlockAt)}</span>
                    </div>

                    {countdown.expired ? (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="size-4" />
                        Data de abertura já alcançada
                      </p>
                    ) : (
                      <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                        {[
                          { value: countdown.days, unit: 'dias' },
                          { value: countdown.hours, unit: 'horas' },
                          { value: countdown.minutes, unit: 'min' },
                          { value: countdown.seconds, unit: 'seg' },
                        ].map((slot) => (
                          <div key={slot.unit} className="rounded-lg border border-zinc-800/90 bg-zinc-900/80 py-2">
                            <div className="font-mono text-lg font-medium text-amber-300">
                              {String(slot.value).padStart(2, '0')}
                            </div>
                            <div className="text-[10px] text-zinc-500">{slot.unit}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Regra 2: Raio Geográfico PostGIS */}
                {memory.unlockRadiusMeters !== null && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                        <Navigation className="size-3.5 text-amber-400" />
                        Presença no local
                      </span>
                      <span className="font-mono text-amber-300">Raio de {memory.unlockRadiusMeters} m</span>
                    </div>

                    <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                      O círculo âmbar no mapa delimita o perímetro onde a cápsula pode ser aberta.
                    </p>

                    {liveDistanceMeters !== null ? (
                      <div
                        className={`mt-3 flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                          isInsideRadius
                            ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                            : 'border-amber-400/25 bg-amber-400/5 text-amber-200'
                        }`}
                      >
                        <span>
                          {activePosition?.source === 'simulator' ? 'Posição simulada' : 'Seu GPS'}:{' '}
                          <strong className="font-mono">{liveDistanceMeters} m</strong> do ponto
                        </span>
                        <span>{isInsideRadius ? 'Dentro do raio' : 'Fora do raio'}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onEnableSimulatorNear(memory.lat, memory.lng, memory.unlockRadiusMeters)}
                        className="mt-3 text-xs font-medium text-sky-400 underline-offset-4 hover:underline"
                      >
                        Testar aproximação com o Simulador GPS
                      </button>
                    )}
                  </div>
                )}

                {unlockError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs leading-relaxed text-rose-200"
                  >
                    <ShieldAlert className="mt-0.5 size-4 shrink-0 text-rose-400" />
                    <span>{unlockError}</span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isUnlocking}
                  onClick={() => onAttemptUnlock(memory)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-[0_0_24px_rgba(251,191,36,0.28)] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isUnlocking ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Verificando coordenadas…
                    </>
                  ) : (
                    <>
                      <Unlock className="size-4" />
                      Tentar Desbloquear Agora
                    </>
                  )}
                </button>
              </div>
            ) : (
              /* === MEMÓRIA ABERTA OU CÁPSULA REVELADA === */
              <div
                key={`${memory.id}-${String(justUnlocked)}`}
                className={`space-y-6 ${justUnlocked ? 'animate-vault-reveal' : ''}`}
              >
                {justUnlocked && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-400/10 px-4 py-3 text-xs text-emerald-200">
                    <Sparkles className="size-4 shrink-0 text-emerald-300" />
                    <span>Selo rompido! A carta e as fotografias desta cápsula foram reveladas.</span>
                  </div>
                )}

                {/* Galeria / Fotografia com Skeleton enquanto processa thumbnail */}
                {memory.media.length > 0 && currentMedia && (
                  <div className="space-y-2.5">
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
                      {!isImageReady && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-800/60 animate-pulse">
                          <ImageIcon className="size-6 text-zinc-500" />
                          <span className="text-xs text-zinc-400">
                            {isMediaPending ? 'Revelando miniatura em segundo plano…' : 'Carregando fotografia…'}
                          </span>
                        </div>
                      )}

                      {displayPhotoUrl && !isMediaPending && (
                        <img
                          src={displayPhotoUrl}
                          alt={memory.title}
                          onLoad={() => setLoadedImageId(currentMedia.id)}
                          className={`h-full w-full object-cover transition-opacity duration-500 ${
                            isImageReady ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                      )}

                      {currentMedia.originalUrl && (
                        <a
                          href={currentMedia.originalUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Abrir fotografia original em alta resolução"
                          className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-200 backdrop-blur-md transition hover:bg-zinc-900"
                        >
                          <ExternalLink className="size-3" />
                          Original
                        </a>
                      )}
                    </div>

                    {memory.media.length > 1 && (
                      <div className="flex items-center gap-2">
                        {memory.media.map((item, idx) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPhotoSelection({ memoryId: memory.id, index: idx })}
                            className={`h-1.5 flex-1 rounded-full transition ${
                              idx === activePhotoIndex ? 'bg-rose-400' : 'bg-zinc-800 hover:bg-zinc-700'
                            }`}
                            aria-label={`Ver foto ${idx + 1}`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Metadados de Data e Lugar */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-800/80 pb-4 text-xs text-zinc-400">
                  {memory.memoryDate && (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-rose-400/90" />
                      {formatLongDate(memory.memoryDate)}
                    </span>
                  )}
                  {memory.placeName && (
                    <span className="inline-flex items-center gap-1.5 text-zinc-300">
                      <MapPin className="size-3.5 text-rose-400/90" />
                      {memory.placeName}
                    </span>
                  )}
                </div>

                {/* Carta / Relato */}
                <article className="font-serif text-[17px] leading-[1.75] whitespace-pre-line text-zinc-200">
                  {memory.content}
                </article>

                {memory.type === 'CAPSULE' && memory.unlockedAt && (
                  <p className="border-t border-zinc-800/70 pt-4 text-[11px] text-zinc-500">
                    Desbloqueada em {formatDateTimeShort(memory.unlockedAt)}
                  </p>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
