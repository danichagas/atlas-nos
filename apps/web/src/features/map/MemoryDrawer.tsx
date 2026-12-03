import { useQuery } from '@tanstack/react-query';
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
  Pencil,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { FramedPhoto } from '../../components/FramedPhoto.tsx';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { apiRequest } from '../../lib/api.ts';
import {
  calculateDistanceMeters,
  formatDateTimeShort,
  formatDmsCoordinates,
  formatLongDate,
  getCountdownParts,
} from '../../lib/geo.ts';
import type { CoupleMeResponse, MemoryItem } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';

export interface ActivePosition {
  lat: number;
  lng: number;
}

interface MemoryDrawerProps {
  memory: MemoryItem | null;
  activePosition: ActivePosition | null;
  isUnlocking: boolean;
  isDeleting: boolean;
  unlockError: string | null;
  justUnlocked: boolean;
  onClose: () => void;
  onEditMemory: (memory: MemoryItem) => void;
  onAttemptUnlock: (memory: MemoryItem) => void;
  onDeleteMemory: (memory: MemoryItem) => void;
}

export function MemoryDrawer({
  memory,
  activePosition,
  isUnlocking,
  isDeleting,
  unlockError,
  justUnlocked,
  onClose,
  onEditMemory,
  onAttemptUnlock,
  onDeleteMemory,
}: MemoryDrawerProps) {
  const { user } = useAuth();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loadedImageId, setLoadedImageId] = useState<string | null>(null);
  const [photoSelection, setPhotoSelection] = useState<{ memoryId: string; index: number } | null>(null);
  const [confirmDeleteForId, setConfirmDeleteForId] = useState<string | null>(null);

  const isOpen = memory !== null;
  const isLockedCapsule = memory?.type === 'CAPSULE' && !memory.isUnlocked;
  const activePhotoIndex = memory && photoSelection?.memoryId === memory.id ? photoSelection.index : 0;
  const confirmingDelete = memory !== null && confirmDeleteForId === memory.id;

  const { data: couple } = useQuery<CoupleMeResponse>({
    queryKey: ['couples', 'me'],
    queryFn: () => apiRequest<CoupleMeResponse>('/couples/me'),
    enabled: isOpen && Boolean(user?.coupleId),
    staleTime: 60_000,
  });

  const matchedMember =
    memory?.authorId && couple?.members ? couple.members.find((member) => member.id === memory.authorId) : undefined;
  const rawAuthor = matchedMember ?? memory?.author ?? null;
  const isSelfAuthor = Boolean(rawAuthor && user && rawAuthor.id === user.id);
  const authorDisplay = rawAuthor
    ? {
        name: isSelfAuthor && user ? user.name : rawAuthor.name,
        nickname: (isSelfAuthor && user ? user.nickname : rawAuthor.nickname)?.trim() || null,
        avatarUrl: isSelfAuthor && user ? user.avatarUrl : rawAuthor.avatarUrl,
      }
    : null;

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

  const proximityFillPercent =
    memory?.unlockRadiusMeters != null && liveDistanceMeters !== null
      ? Math.min(100, Math.max(8, Math.round((memory.unlockRadiusMeters / Math.max(liveDistanceMeters, 1)) * 100)))
      : 0;

  const currentMedia = memory?.media[activePhotoIndex] ?? null;
  const isMediaPending = currentMedia?.status === 'PENDING';
  const displayPhotoUrl = currentMedia ? (currentMedia.thumbnailUrl ?? currentMedia.originalUrl) : null;
  const isImageReady = currentMedia ? loadedImageId === currentMedia.id && !isMediaPending : false;

  return (
    <aside
      aria-hidden={!isOpen}
      className={`atlas-glass fixed top-3 right-3 bottom-3 z-[960] flex w-[calc(100vw-1.5rem)] max-w-[430px] flex-col overflow-hidden rounded-3xl transition-transform duration-300 ease-out ${
        isOpen ? 'translate-x-0' : 'pointer-events-none translate-x-[110%]'
      }`}
    >
      {memory && (
        <>
          {/* Cabeçalho do Drawer */}
          <div className="flex items-start justify-between gap-3 border-b border-zinc-800/80 px-6 py-5">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2 text-xs">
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

              <h2 className="font-serif text-[26px] leading-[1.18] font-medium text-zinc-100">{memory.title}</h2>
              <p className="mt-1.5 font-mono text-[11px] text-zinc-500">
                {formatDmsCoordinates(memory.lat, memory.lng)}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteForId(null);
                  onEditMemory(memory);
                }}
                title={memory.type === 'CAPSULE' ? 'Editar cápsula' : 'Editar memória'}
                aria-label={memory.type === 'CAPSULE' ? 'Editar cápsula' : 'Editar memória'}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-900/85 px-2.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 hover:text-white"
              >
                <Pencil className="size-3.5 text-zinc-300" />
                <span>Editar</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmDeleteForId(confirmingDelete ? null : memory.id)}
                title={memory.type === 'CAPSULE' ? 'Excluir cápsula' : 'Excluir memória'}
                aria-label={memory.type === 'CAPSULE' ? 'Excluir cápsula' : 'Excluir memória'}
                className={`flex size-8 cursor-pointer items-center justify-center rounded-xl border transition ${
                  confirmingDelete
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-rose-300'
                }`}
              >
                <Trash2 className="size-3.5" />
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar painel"
                className="flex size-8 cursor-pointer items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* Confirmação em duas etapas para exclusão */}
          {confirmingDelete && (
            <div className="animate-vault-reveal border-b border-rose-500/25 bg-rose-500/[0.08] px-6 py-4">
              <p className="text-xs font-medium text-rose-200">
                Excluir {memory.type === 'CAPSULE' ? 'esta cápsula do tempo' : 'esta memória'} permanentemente?
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                O marcador no mapa e as fotografias associadas serão removidos do Atlas de vocês.
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDeleteForId(null)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => onDeleteMemory(memory)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-400 disabled:opacity-60"
                >
                  {isDeleting && <Loader2 className="size-3.5 animate-spin" />}
                  Confirmar exclusão
                </button>
              </div>
            </div>
          )}

          {/* Corpo do Drawer */}
          <div className="flex-1 overflow-y-auto px-6 py-6">
            {isLockedCapsule ? (
              <div className="space-y-5">
                <div className="relative overflow-hidden rounded-2xl border border-amber-400/25 bg-gradient-to-b from-amber-400/[0.08] via-zinc-950/90 to-zinc-950 p-6 text-center">
                  <div className="relative mx-auto mb-4 flex size-24 items-center justify-center">
                    <svg viewBox="0 0 96 96" className="absolute inset-0 size-full" aria-hidden="true">
                      <circle cx="48" cy="48" r="44" fill="none" stroke="rgba(251,191,36,0.22)" strokeWidth="1" />
                      <circle
                        cx="48"
                        cy="48"
                        r="36"
                        fill="none"
                        stroke="rgba(251,191,36,0.35)"
                        strokeWidth="1"
                        strokeDasharray="2 6"
                      />
                    </svg>
                    <div className="flex size-12 items-center justify-center rounded-full border border-amber-400/40 bg-amber-400/15 text-amber-300 shadow-[0_0_28px_rgba(251,191,36,0.28)]">
                      <Lock className="size-5" strokeWidth={1.9} />
                    </div>
                  </div>

                  <p className="font-serif text-xl text-zinc-100">Guardado sob sigilo geográfico</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                    A carta e as fotografias permanecem retidas no servidor até que todas as condições de abertura sejam
                    comprovadas.
                  </p>
                </div>

                {memory.unlockAt && countdown && (
                  <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                        <Clock className="size-3.5 text-amber-400" />
                        Data de abertura
                      </span>
                      <span>{formatDateTimeShort(memory.unlockAt)}</span>
                    </div>

                    {countdown.expired ? (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="size-4" />
                        Horário alcançado
                      </p>
                    ) : (
                      <div className="mt-3.5 grid grid-cols-4 divide-x divide-zinc-800 rounded-xl border border-zinc-800/90 bg-zinc-900/60 py-2.5 text-center">
                        {[
                          { value: countdown.days, unit: 'dias' },
                          { value: countdown.hours, unit: 'horas' },
                          { value: countdown.minutes, unit: 'min' },
                          { value: countdown.seconds, unit: 'seg' },
                        ].map((slot) => (
                          <div key={slot.unit} className="px-1">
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

                {memory.unlockRadiusMeters !== null && (
                  <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/85 p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                        <Navigation className="size-3.5 text-amber-400" />
                        Perímetro presencial
                      </span>
                      <span className="font-mono text-amber-300">Raio de {memory.unlockRadiusMeters} m</span>
                    </div>

                    {liveDistanceMeters !== null ? (
                      <div className="mt-3 space-y-2">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              isInsideRadius ? 'bg-emerald-400' : 'bg-amber-400'
                            }`}
                            style={{ width: `${isInsideRadius ? 100 : proximityFillPercent}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-zinc-400">
                            GPS atual: <strong className="font-mono text-zinc-200">{liveDistanceMeters} m</strong>
                          </span>
                          <span className={isInsideRadius ? 'font-medium text-emerald-400' : 'text-amber-300'}>
                            {isInsideRadius
                              ? 'Dentro da área de abertura'
                              : `Faltam ${Math.max(1, liveDistanceMeters - memory.unlockRadiusMeters)} m`}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                        Entre no círculo âmbar desenhado no mapa para liberar a leitura.
                      </p>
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
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_0_26px_rgba(251,191,36,0.3)] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isUnlocking ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Validando coordenadas…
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
              <div
                key={`${memory.id}-${String(justUnlocked)}`}
                className={`space-y-6 ${justUnlocked ? 'animate-vault-reveal' : ''}`}
              >
                {justUnlocked && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-emerald-400/35 bg-emerald-400/10 px-4 py-3 text-xs text-emerald-200">
                    <Sparkles className="size-4 shrink-0 text-emerald-300" />
                    <span>Cofre aberto! A carta e as fotografias guardadas foram reveladas.</span>
                  </div>
                )}

                {memory.media.length > 0 && currentMedia && (
                  <div className="space-y-2.5">
                    <div className="rounded-2xl border border-zinc-800/90 bg-zinc-950/90 p-2 shadow-inner">
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-zinc-900">
                        {!isImageReady && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-800/60 animate-pulse">
                            <ImageIcon className="size-6 text-zinc-500" />
                            <span className="text-xs text-zinc-400">
                              {isMediaPending ? 'Revelando fotografia em segundo plano…' : 'Carregando fotografia…'}
                            </span>
                          </div>
                        )}

                        {displayPhotoUrl && !isMediaPending && (
                          <FramedPhoto
                            src={displayPhotoUrl}
                            alt={memory.title}
                            positionX={currentMedia.positionX ?? 50}
                            positionY={currentMedia.positionY ?? 50}
                            zoom={currentMedia.zoom ?? 1}
                            onLoad={() => setLoadedImageId(currentMedia.id)}
                            className={`transition-opacity duration-500 ${isImageReady ? 'opacity-100' : 'opacity-0'}`}
                          />
                        )}

                        {currentMedia.originalUrl && /^https?:\/\//i.test(currentMedia.originalUrl) && (
                          <a
                            href={currentMedia.originalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Abrir original em alta resolução"
                            className="absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950/85 px-2.5 py-1 text-[11px] text-zinc-200 backdrop-blur-md transition hover:bg-zinc-900"
                          >
                            <ExternalLink className="size-3" />
                            Alta resolução
                          </a>
                        )}
                      </div>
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

                {(authorDisplay || memory.memoryDate || memory.placeName) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-800/80 pb-4 text-xs text-zinc-400">
                    {authorDisplay && (
                      <span className="inline-flex min-w-0 items-center gap-2 text-zinc-200">
                        <UserAvatar
                          name={authorDisplay.nickname || authorDisplay.name}
                          title={
                            authorDisplay.nickname && authorDisplay.nickname !== authorDisplay.name
                              ? `${authorDisplay.nickname} (${authorDisplay.name})`
                              : authorDisplay.name
                          }
                          avatarUrl={authorDisplay.avatarUrl}
                          size="xs"
                        />
                        <span className="truncate font-medium text-zinc-200">
                          {authorDisplay.nickname || authorDisplay.name}
                        </span>
                        {authorDisplay.nickname && authorDisplay.nickname !== authorDisplay.name && (
                          <span className="truncate text-zinc-500">({authorDisplay.name})</span>
                        )}
                      </span>
                    )}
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
                )}

                <article className="font-serif text-[18px] leading-[1.82] whitespace-pre-line text-zinc-200">
                  {memory.content}
                </article>

                {memory.type === 'CAPSULE' && memory.unlockedAt && (
                  <p className="border-t border-zinc-800/70 pt-4 text-[11px] text-zinc-500">
                    Selo rompido em {formatDateTimeShort(memory.unlockedAt)}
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
