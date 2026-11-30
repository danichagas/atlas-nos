import { Crosshair, ImagePlus, Loader2, LocateFixed, Lock, MapPin, Search, Sparkles, Trash2, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import { type GeocodedPlace, searchPlaces } from '../../lib/geocoding.ts';
import type {
  AllowedMediaMimeType,
  CreateMemoryPayload,
  MemoryItem,
  MemoryType,
  PresignedUrlResponse,
} from '../../types/api.ts';
import type { UserCoordinates } from '../gps/useUserLocation.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB
const RADIUS_PRESETS = [50, 150, 300, 1000] as const;

interface CreateMemoryModalProps {
  isOpen: boolean;
  initialCoords: { lat: number; lng: number };
  initialType?: MemoryType;
  userCoords?: UserCoordinates | null;
  isLocatingUser?: boolean;
  onRequestFreshGps?: (onSuccess: (coords: UserCoordinates) => void, onFailure: (message: string) => void) => void;
  onPreviewLocation?: (lat: number, lng: number) => void;
  onClose: () => void;
  onRequestPickOnMap: () => void;
  onCreated: (created: MemoryItem) => void;
}

function todayIsoDate(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function CreateMemoryModal({
  isOpen,
  initialCoords,
  initialType = 'MEMORY',
  userCoords = null,
  isLocatingUser = false,
  onRequestFreshGps,
  onPreviewLocation,
  onClose,
  onRequestPickOnMap,
  onCreated,
}: CreateMemoryModalProps) {
  const [type, setType] = useState<MemoryType>(initialType);
  const [title, setTitle] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [memoryDate, setMemoryDate] = useState(todayIsoDate);
  const [content, setContent] = useState('');
  const [lat, setLat] = useState(() => initialCoords.lat.toFixed(6));
  const [lng, setLng] = useState(() => initialCoords.lng.toFixed(6));
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(() => userCoords?.accuracyMeters ?? null);
  const [locatingInModal, setLocatingInModal] = useState(false);

  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodedPlace[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState<string | null>(null);

  const [unlockAtLocal, setUnlockAtLocal] = useState('');
  const [unlockRadius, setUnlockRadius] = useState<string>('150');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
      searchAbortRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  function cancelPendingPlaceSearch() {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }
  }

  function handlePlaceQueryChange(nextValue: string) {
    setPlaceQuery(nextValue);
    setPlaceSearchError(null);
    cancelPendingPlaceSearch();

    if (nextValue.trim().length < 2) {
      setPlaceResults([]);
      setIsSearchingPlaces(false);
      return;
    }

    setIsSearchingPlaces(true);
    const proximity = userCoords
      ? { lat: userCoords.lat, lng: userCoords.lng }
      : { lat: Number(lat) || initialCoords.lat, lng: Number(lng) || initialCoords.lng };

    searchTimerRef.current = window.setTimeout(() => {
      const controller = new AbortController();
      searchAbortRef.current = controller;

      void searchPlaces(nextValue, {
        signal: controller.signal,
        proximity,
      })
        .then((items) => {
          if (controller.signal.aborted) return;
          setPlaceResults(items);
          setIsSearchingPlaces(false);
          if (items.length === 0) {
            setPlaceSearchError('Nenhum estabelecimento ou endereço encontrado para essa busca.');
          }
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setIsSearchingPlaces(false);
          setPlaceResults([]);
          setPlaceSearchError(err instanceof Error ? err.message : 'Não foi possível buscar locais neste momento.');
        });
    }, 350);
  }

  function handleSelectPlaceResult(place: GeocodedPlace) {
    cancelPendingPlaceSearch();
    setLat(place.lat.toFixed(6));
    setLng(place.lng.toFixed(6));
    setPlaceName(place.primaryName);
    setPlaceQuery('');
    setPlaceResults([]);
    setPlaceSearchError(null);
    setGpsAccuracyMeters(null);
    onPreviewLocation?.(place.lat, place.lng);
  }

  function handleUseExactGps() {
    if (!onRequestFreshGps) return;
    setError(null);
    setLocatingInModal(true);

    onRequestFreshGps(
      (resolved) => {
        setLocatingInModal(false);
        setLat(resolved.lat.toFixed(6));
        setLng(resolved.lng.toFixed(6));
        setGpsAccuracyMeters(resolved.accuracyMeters);
        onPreviewLocation?.(resolved.lat, resolved.lng);
      },
      (message) => {
        setLocatingInModal(false);
        setError(message);
      },
    );
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type as AllowedMediaMimeType)) {
      setError('Escolha uma imagem nos formatos JPEG, PNG ou WebP.');
      return;
    }

    if (file.size > MAX_MEDIA_BYTES) {
      setError('A fotografia deve ter no máximo 10 MB.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError(null);
  }

  function clearSelectedFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadProgress(null);
  }

  function resetForm() {
    cancelPendingPlaceSearch();
    setTitle('');
    setPlaceName('');
    setPlaceQuery('');
    setPlaceResults([]);
    setPlaceSearchError(null);
    setContent('');
    setMemoryDate(todayIsoDate());
    setUnlockAtLocal('');
    setUnlockRadius('150');
    clearSelectedFile();
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      setError('Latitude inválida (deve estar entre -90 e 90).');
      return;
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      setError('Longitude inválida (deve estar entre -180 e 180).');
      return;
    }

    const parsedRadius = unlockRadius.trim() !== '' ? Number(unlockRadius) : undefined;
    if (type === 'CAPSULE') {
      if (!unlockAtLocal && (parsedRadius === undefined || !Number.isFinite(parsedRadius) || parsedRadius < 1)) {
        setError('Defina uma data futura, um raio em metros ou ambos para trancar a cápsula.');
        return;
      }
    }

    setSubmitting(true);

    try {
      let uploadedMedia: CreateMemoryPayload['media'] = undefined;

      if (selectedFile) {
        setUploadProgress(0);
        const presigned = await apiRequest<PresignedUrlResponse>('/media/presigned-url', {
          method: 'POST',
          body: {
            filename: selectedFile.name,
            mimeType: selectedFile.type as AllowedMediaMimeType,
            fileSize: selectedFile.size,
          },
        });

        await uploadFileToPresignedUrl(presigned.uploadUrl, selectedFile, (percent) => {
          setUploadProgress(percent);
        });

        uploadedMedia = [
          {
            fileKey: presigned.fileKey,
            mimeType: selectedFile.type as AllowedMediaMimeType,
          },
        ];
      }

      const payload: CreateMemoryPayload = {
        title: title.trim(),
        content: content.trim(),
        type,
        lat: parsedLat,
        lng: parsedLng,
        memoryDate: new Date(`${memoryDate}T12:00:00`).toISOString(),
        ...(placeName.trim() ? { placeName: placeName.trim() } : {}),
        ...(uploadedMedia ? { media: uploadedMedia } : {}),
      };

      if (type === 'CAPSULE') {
        if (unlockAtLocal) {
          payload.unlockAt = new Date(unlockAtLocal).toISOString();
        }
        if (parsedRadius !== undefined && Number.isInteger(parsedRadius) && parsedRadius >= 1) {
          payload.unlockRadiusMeters = parsedRadius;
        }
      }

      const created = await apiRequest<MemoryItem>('/memories', {
        method: 'POST',
        body: payload,
      });

      resetForm();
      onCreated(created);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Erro ao salvar lembrança.',
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  const busyLocating = locatingInModal || isLocatingUser;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-memory-title"
      className="fixed inset-0 z-[1050] flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
    >
      <div className="atlas-glass animate-vault-reveal flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-6 py-4">
          <h2 id="create-memory-title" className="font-serif text-2xl font-medium text-zinc-100">
            Guardar neste ponto
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="flex size-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/85 p-1">
            <button
              type="button"
              onClick={() => setType('MEMORY')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'MEMORY'
                  ? 'bg-rose-400/15 text-rose-300 ring-1 ring-rose-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="size-3.5" />
              Memória aberta
            </button>
            <button
              type="button"
              onClick={() => setType('CAPSULE')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'CAPSULE'
                  ? 'bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Lock className="size-3.5" />
              Cápsula do Tempo
            </button>
          </div>

          <div>
            <label htmlFor="mem-title" className="mb-1 block text-xs font-medium text-zinc-300">
              Título
            </label>
            <input
              id="mem-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === 'CAPSULE' ? 'Ex.: Leia quando voltarmos aqui' : 'Ex.: Aquele jantar especial'}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          {/* Busca rápida de restaurante / estabelecimento / endereço exato + GPS de alta precisão */}
          <div className="space-y-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/65 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-zinc-300">Localização exata</span>
              <div className="flex flex-wrap items-center gap-2.5">
                {onRequestFreshGps && (
                  <button
                    type="button"
                    disabled={busyLocating}
                    onClick={handleUseExactGps}
                    className="inline-flex items-center gap-1 font-medium text-sky-400 transition hover:text-sky-300 disabled:opacity-60"
                  >
                    {busyLocating ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="size-3.5" />
                    )}
                    Usar meu GPS exato
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRequestPickOnMap}
                  className="inline-flex items-center gap-1 font-medium text-rose-300 transition hover:text-rose-200"
                >
                  <Crosshair className="size-3.5" />
                  Apontar no mapa
                </button>
              </div>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={placeQuery}
                onChange={(e) => handlePlaceQueryChange(e.target.value)}
                placeholder="Buscar restaurante, café, praça ou endereço…"
                aria-label="Buscar restaurante ou endereço"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900/95 py-2 pr-8 pl-8.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-600 focus:outline-none"
              />
              {isSearchingPlaces && (
                <Loader2 className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-zinc-400" />
              )}
              {!isSearchingPlaces && placeQuery && (
                <button
                  type="button"
                  onClick={() => {
                    cancelPendingPlaceSearch();
                    setPlaceQuery('');
                    setPlaceResults([]);
                    setPlaceSearchError(null);
                  }}
                  aria-label="Limpar busca de local"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {placeResults.length > 0 && (
              <ul className="max-h-44 divide-y divide-zinc-800/80 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950/95">
                {placeResults.map((place) => (
                  <li key={place.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectPlaceResult(place)}
                      className="flex w-full items-start gap-2 px-3 py-2 text-left transition hover:bg-zinc-900"
                    >
                      <MapPin className="mt-0.5 size-3.5 shrink-0 text-rose-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-zinc-100">{place.primaryName}</span>
                        {place.secondaryText && (
                          <span className="block truncate text-[11px] text-zinc-400">{place.secondaryText}</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {placeSearchError && <p className="text-[11px] text-zinc-400">{placeSearchError}</p>}

            {gpsAccuracyMeters !== null && (
              <p className={`text-[11px] ${gpsAccuracyMeters <= 60 ? 'text-emerald-400' : 'text-amber-300/90'}`}>
                {gpsAccuracyMeters <= 60
                  ? `Sinal GPS preciso (±${gpsAccuracyMeters} m)`
                  : `Sinal de rede aproximado (±${gpsAccuracyMeters} m) — digite o nome do local acima para cravar o endereço exato.`}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                aria-label="Latitude"
                value={lat}
                onChange={(e) => {
                  setLat(e.target.value);
                  setGpsAccuracyMeters(null);
                }}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:outline-none"
              />
              <input
                type="number"
                step="any"
                aria-label="Longitude"
                value={lng}
                onChange={(e) => {
                  setLng(e.target.value);
                  setGpsAccuracyMeters(null);
                }}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mem-date" className="mb-1 block text-xs font-medium text-zinc-300">
                Data do momento
              </label>
              <input
                id="mem-date"
                type="date"
                required
                value={memoryDate}
                onChange={(e) => setMemoryDate(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 focus:border-zinc-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="mem-place" className="mb-1 block text-xs font-medium text-zinc-300">
                Nome do lugar <span className="text-zinc-500">(opcional)</span>
              </label>
              <input
                id="mem-place"
                type="text"
                maxLength={255}
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="Ex.: Bistrô Parigi"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>

          {type === 'CAPSULE' && (
            <div className="space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.05] p-3.5">
              <p className="text-xs font-medium text-amber-200">Condições de abertura do cofre</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cap-unlock-at" className="mb-1 block text-[11px] text-zinc-400">
                    Liberar a partir da data
                  </label>
                  <input
                    id="cap-unlock-at"
                    type="datetime-local"
                    value={unlockAtLocal}
                    onChange={(e) => setUnlockAtLocal(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cap-radius" className="mb-1 block text-[11px] text-zinc-400">
                    Raio presencial (metros)
                  </label>
                  <input
                    id="cap-radius"
                    type="number"
                    min={1}
                    max={100000}
                    step={1}
                    value={unlockRadius}
                    onChange={(e) => setUnlockRadius(e.target.value)}
                    placeholder="Ex.: 150"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {RADIUS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUnlockRadius(String(preset))}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                      unlockRadius === String(preset)
                        ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                        : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {preset} m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setUnlockRadius('')}
                  className="rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-300"
                >
                  Sem raio
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="mem-content" className="mb-1 block text-xs font-medium text-zinc-300">
              {type === 'CAPSULE' ? 'Carta secreta' : 'Relato'}
            </label>
            <textarea
              id="mem-content"
              required
              maxLength={10000}
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                type === 'CAPSULE'
                  ? 'Escreva o que só poderá ser lido quando o cofre se abrir…'
                  : 'Registre os detalhes que vocês nunca querem esquecer…'
              }
              className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 font-serif text-base text-zinc-100 placeholder:font-sans placeholder:text-sm placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-300">
              Fotografia <span className="text-zinc-500">(JPEG, PNG ou WebP · máx. 10 MB)</span>
            </span>

            {previewUrl && selectedFile ? (
              <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                <img src={previewUrl} alt="Pré-visualização" className="h-40 w-full object-cover" />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearSelectedFile}
                  className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950/85 px-2.5 py-1 text-xs text-zinc-200 backdrop-blur-md hover:bg-zinc-900"
                >
                  <Trash2 className="size-3.5 text-rose-400" />
                  Remover
                </button>

                {uploadProgress !== null && (
                  <div className="border-t border-zinc-800 bg-zinc-950/95 px-3 py-2">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                      <span>Enviando diretamente ao cofre de mídia…</span>
                      <span className="font-mono">{uploadProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-rose-400 transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 px-4 py-4 text-xs text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200">
                <ImagePlus className="size-4 text-zinc-400" />
                <span>Selecionar fotografia do dispositivo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-950 transition disabled:opacity-60 ${
                type === 'CAPSULE'
                  ? 'bg-amber-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_0_20px_rgba(251,191,36,0.28)] hover:bg-amber-300'
                  : 'bg-rose-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_0_20px_rgba(251,113,133,0.28)] hover:bg-rose-300'
              }`}
            >
              {submitting && <Loader2 className="size-3.5 animate-spin" />}
              {type === 'CAPSULE' ? 'Selar Cápsula no Mapa' : 'Salvar Memória'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
