import type L from 'leaflet';
import { Crosshair, ImagePlus, Loader2, Lock, MapPin, Minus, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import { formatDistance, type GeocodedPlace, reverseGeocodePlace, searchPlaces } from '../../lib/geocoding.ts';
import type {
  AllowedMediaMimeType,
  CreateMemoryPayload,
  MemoryItem,
  MemoryType,
  PresignedUrlResponse,
} from '../../types/api.ts';
import type { UserCoordinates } from '../gps/useUserLocation.ts';
import { createDraftCreationPinIcon } from './map-pins.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB
const RADIUS_PRESETS = [50, 150, 300, 1000] as const;
const SEARCH_DEBOUNCE_MS = 500;
const MINI_MAP_TILE_URL = 'https://mt{s}.google.com/vt/lyrs=m&hl=pt-BR&x={x}&y={y}&z={z}';

interface CreateMemoryModalProps {
  isOpen: boolean;
  isAdjustingOnFullMap: boolean;
  coords: { lat: number; lng: number };
  mapCenter: { lat: number; lng: number };
  type: MemoryType;
  reverseLookupRequest: { seq: number; overwrite: boolean };
  userCoords?: UserCoordinates | null;
  isLocatingUser?: boolean;
  onTypeChange: (nextType: MemoryType) => void;
  onCoordsChange: (lat: number, lng: number) => void;
  onRequestFreshGps: (onSuccess: (coords: UserCoordinates) => void, onFailure?: (message: string) => void) => void;
  onPreviewLocation?: (lat: number, lng: number) => void;
  onEnterFullMapAdjust: () => void;
  onClose: () => void;
  onCreated: (created: MemoryItem) => void;
}

function todayIsoDate(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

function MiniMapSync({
  lat,
  lng,
  mapRef,
  onPickPoint,
}: {
  lat: number;
  lng: number;
  mapRef: React.RefObject<L.Map | null>;
  onPickPoint: (lat: number, lng: number) => void;
}) {
  const map = useMap();

  useEffect(() => {
    mapRef.current = map;
    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);
    return () => {
      window.clearTimeout(timer);
      mapRef.current = null;
    };
  }, [map, mapRef]);

  useEffect(() => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    map.panTo([lat, lng], { animate: true });
  }, [map, lat, lng]);

  useMapEvents({
    click(event) {
      onPickPoint(event.latlng.lat, event.latlng.lng);
    },
  });

  return null;
}

export function CreateMemoryModal({
  isOpen,
  isAdjustingOnFullMap,
  coords,
  mapCenter,
  type,
  reverseLookupRequest,
  userCoords = null,
  isLocatingUser = false,
  onTypeChange,
  onCoordsChange,
  onRequestFreshGps,
  onPreviewLocation,
  onEnterFullMapAdjust,
  onClose,
  onCreated,
}: CreateMemoryModalProps) {
  const [title, setTitle] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [isSuggestingPlace, setIsSuggestingPlace] = useState(false);
  const [memoryDate, setMemoryDate] = useState(todayIsoDate);
  const [content, setContent] = useState('');
  const [checkingInGps, setCheckingInGps] = useState(false);

  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodedPlace[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [hasCompletedSearch, setHasCompletedSearch] = useState(false);

  const [unlockAtLocal, setUnlockAtLocal] = useState('');
  const [unlockRadius, setUnlockRadius] = useState<string>('150');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const miniMapInstanceRef = useRef<L.Map | null>(null);
  const userEditedPlaceRef = useRef(false);
  const placeNameRef = useRef(placeName);
  const coordsRef = useRef(coords);
  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);

  const referencePoint = useMemo(
    () => (userCoords ? { lat: userCoords.lat, lng: userCoords.lng } : { lat: mapCenter.lat, lng: mapCenter.lng }),
    [userCoords, mapCenter.lat, mapCenter.lng],
  );

  useEffect(() => {
    placeNameRef.current = placeName;
  }, [placeName]);

  useEffect(() => {
    coordsRef.current = coords;
  }, [coords]);

  const draftPinIcon = useMemo(() => createDraftCreationPinIcon(type), [type]);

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
      reverseAbortRef.current?.abort();
    };
  }, []);

  // Geocodificação reversa sob demanda ao abrir o modal ou confirmar o ajuste no mapa em tela cheia
  // (também popula automaticamente o cache de cidade + UF para a busca local-first)
  useEffect(() => {
    if (!isOpen || reverseLookupRequest.seq === 0) return;

    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    const target = coordsRef.current;
    const shouldOverwrite = reverseLookupRequest.overwrite;

    void reverseGeocodePlace(target.lat, target.lng, controller.signal).then((suggested) => {
      if (controller.signal.aborted || !suggested) return;
      if (shouldOverwrite || !userEditedPlaceRef.current || !placeNameRef.current.trim()) {
        userEditedPlaceRef.current = false;
        setPlaceName(suggested);
      }
    });

    return () => {
      controller.abort();
    };
  }, [isOpen, reverseLookupRequest.seq, reverseLookupRequest.overwrite]);

  if (!isOpen || isAdjustingOnFullMap) return null;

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

  function clearSearchDropdown() {
    cancelPendingPlaceSearch();
    setPlaceQuery('');
    setPlaceResults([]);
    setIsSearchingPlaces(false);
    setHasCompletedSearch(false);
  }

  function runReverseLookupOnDemand(targetLat: number, targetLng: number, overwriteUserText: boolean) {
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;
    setIsSuggestingPlace(true);

    void reverseGeocodePlace(targetLat, targetLng, controller.signal).then((suggested) => {
      if (controller.signal.aborted) return;
      setIsSuggestingPlace(false);
      if (!suggested) return;

      if (overwriteUserText || !userEditedPlaceRef.current || !placeNameRef.current.trim()) {
        userEditedPlaceRef.current = false;
        setPlaceName(suggested);
      }
    });
  }

  function handleUseCurrentLocation() {
    setError(null);

    if (userCoords) {
      onCoordsChange(userCoords.lat, userCoords.lng);
      onPreviewLocation?.(userCoords.lat, userCoords.lng);
      runReverseLookupOnDemand(userCoords.lat, userCoords.lng, true);
    }

    setCheckingInGps(true);
    onRequestFreshGps(
      (fresh) => {
        setCheckingInGps(false);
        onCoordsChange(fresh.lat, fresh.lng);
        onPreviewLocation?.(fresh.lat, fresh.lng);
        runReverseLookupOnDemand(fresh.lat, fresh.lng, true);
      },
      (message) => {
        setCheckingInGps(false);
        if (!userCoords) {
          setError(message);
        }
      },
    );
  }

  function handlePlaceQueryChange(nextValue: string) {
    setPlaceQuery(nextValue);
    setHasCompletedSearch(false);
    cancelPendingPlaceSearch();

    if (nextValue.trim().length < 2) {
      setPlaceResults([]);
      setIsSearchingPlaces(false);
      return;
    }

    setIsSearchingPlaces(true);

    searchTimerRef.current = window.setTimeout(() => {
      const controller = new AbortController();
      searchAbortRef.current = controller;

      void searchPlaces(nextValue, {
        signal: controller.signal,
        reference: referencePoint,
      }).then((items) => {
        if (controller.signal.aborted) return;
        setPlaceResults(items);
        setIsSearchingPlaces(false);
        setHasCompletedSearch(true);
      });
    }, SEARCH_DEBOUNCE_MS);
  }

  function handleSelectPlaceResult(place: GeocodedPlace) {
    clearSearchDropdown();
    reverseAbortRef.current?.abort();
    setIsSuggestingPlace(false);
    userEditedPlaceRef.current = true;
    setPlaceName(place.primaryName);
    onCoordsChange(place.lat, place.lng);
    onPreviewLocation?.(place.lat, place.lng);
  }

  function handleMiniMapPinAdjusted(nextLat: number, nextLng: number) {
    onCoordsChange(nextLat, nextLng);
    onPreviewLocation?.(nextLat, nextLng);
    // Ao clicar ou arrastar no minimapa, atualiza o campo de endereço/local imediatamente
    runReverseLookupOnDemand(nextLat, nextLng, true);
  }

  function handleTriggerFullMapAdjust() {
    clearSearchDropdown();
    onEnterFullMapAdjust();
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
    clearSearchDropdown();
    reverseAbortRef.current?.abort();
    userEditedPlaceRef.current = false;
    setTitle('');
    setPlaceName('');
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

    if (!Number.isFinite(coords.lat) || coords.lat < -90 || coords.lat > 90) {
      setError('Latitude inválida (deve estar entre -90 e 90).');
      return;
    }
    if (!Number.isFinite(coords.lng) || coords.lng < -180 || coords.lng > 180) {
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
        lat: Number(coords.lat.toFixed(6)),
        lng: Number(coords.lng.toFixed(6)),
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

  const busyLocating = checkingInGps || isLocatingUser;
  const accuracyBadge = userCoords ? `±${userCoords.accuracy}m` : busyLocating ? 'GPS…' : null;
  const showDropdown =
    placeResults.length > 0 || (hasCompletedSearch && !isSearchingPlaces && placeQuery.trim().length >= 2);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-memory-title"
      className="fixed inset-0 z-[1050] flex items-center justify-center bg-black/75 px-4 py-5 backdrop-blur-xs"
    >
      <div className="atlas-glass animate-vault-reveal flex max-h-[93vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-6 py-4">
          <h2 id="create-memory-title" className="font-serif text-2xl font-medium text-zinc-100">
            Guardar neste ponto
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="flex size-8 cursor-pointer items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/85 p-1">
            <button
              type="button"
              onClick={() => onTypeChange('MEMORY')}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'MEMORY'
                  ? 'bg-rose-400/15 text-rose-300 ring-1 ring-rose-400/40'
                  : 'text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="size-3.5" />
              Memória aberta
            </button>
            <button
              type="button"
              onClick={() => onTypeChange('CAPSULE')}
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'CAPSULE'
                  ? 'bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/40'
                  : 'text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200'
              }`}
            >
              <Lock className="size-3.5" />
              Cápsula do Tempo
            </button>
          </div>

          {/* Estágio de Localização: Check-in + Busca Local-First + Minimapa h-48 + Barra "Ajustar no mapa" */}
          <div className="space-y-3 rounded-2xl border border-zinc-800/90 bg-zinc-950/70 p-3.5">
            <button
              type="button"
              disabled={busyLocating && !userCoords}
              onClick={handleUseCurrentLocation}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-sky-400/30 bg-sky-400/[0.09] px-3.5 py-2.5 text-left transition hover:border-sky-400/55 hover:bg-sky-400/[0.15] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex min-w-0 items-center gap-2.5">
                {busyLocating ? (
                  <Loader2 className="size-4 shrink-0 animate-spin text-sky-400" />
                ) : (
                  <Crosshair className="size-4 shrink-0 text-sky-400" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-zinc-100">
                    Usar minha localização atual
                  </span>
                  <span className="block truncate text-[11px] text-zinc-400">
                    Cravar coordenada atual e sugerir nome do estabelecimento
                  </span>
                </span>
              </span>

              {accuracyBadge && (
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium ${
                    userCoords && userCoords.accuracy <= 50
                      ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-300'
                      : 'border-amber-400/35 bg-amber-400/10 text-amber-200'
                  }`}
                >
                  {accuracyBadge}
                </span>
              )}
            </button>

            {/* Busca rápida de local priorizando a cidade e proximidade do usuário */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={placeQuery}
                  onChange={(e) => handlePlaceQueryChange(e.target.value)}
                  placeholder="Buscar restaurante, estabelecimento ou endereço..."
                  aria-label="Buscar restaurante, estabelecimento ou endereço"
                  className="w-full rounded-xl border border-zinc-700/80 bg-zinc-900/95 py-2.5 pr-8 pl-9 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
                />
                {isSearchingPlaces && (
                  <Loader2 className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-zinc-400" />
                )}
                {!isSearchingPlaces && placeQuery && (
                  <button
                    type="button"
                    onClick={clearSearchDropdown}
                    aria-label="Limpar busca"
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              {showDropdown && (
                <div className="overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-950 shadow-xl">
                  {placeResults.length > 0 && (
                    <ul className="max-h-48 divide-y divide-zinc-800/80 overflow-y-auto">
                      {placeResults.map((place) => {
                        const distanceLabel = place.distanceMeters !== null ? formatDistance(place.distanceMeters) : '';
                        return (
                          <li key={place.id}>
                            <button
                              type="button"
                              onClick={() => handleSelectPlaceResult(place)}
                              className="group flex w-full cursor-pointer items-start justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-zinc-800/85"
                            >
                              <span className="flex min-w-0 items-start gap-2.5">
                                <MapPin
                                  className={`mt-0.5 size-3.5 shrink-0 transition ${
                                    type === 'CAPSULE'
                                      ? 'text-amber-400 group-hover:text-amber-300'
                                      : 'text-rose-400 group-hover:text-rose-300'
                                  }`}
                                />
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-semibold text-zinc-100 group-hover:text-white">
                                    {place.primaryName}
                                  </span>
                                  {place.secondaryText && (
                                    <span className="mt-0.5 block truncate text-[11px] text-zinc-400 group-hover:text-zinc-300">
                                      {place.secondaryText}
                                    </span>
                                  )}
                                </span>
                              </span>

                              {distanceLabel && (
                                <span className="mt-0.5 shrink-0 rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300 group-hover:border-zinc-700 group-hover:text-zinc-100">
                                  {distanceLabel}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <button
                    type="button"
                    onClick={handleTriggerFullMapAdjust}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 border-t border-zinc-800/90 bg-zinc-900/75 px-3.5 py-2.5 text-left text-[11px] text-zinc-300 transition hover:bg-zinc-800/90 hover:text-zinc-100"
                  >
                    <span>
                      Não encontrou? Clique em{' '}
                      <strong className="font-semibold text-zinc-100">&apos;Ajustar no mapa&apos;</strong> para marcar o
                      ponto exato.
                    </span>
                    <Crosshair className="size-3.5 shrink-0 text-zinc-300" />
                  </button>
                </div>
              )}
            </div>

            {/* Minimapa h-48 com clique direto, pin arrastável, controles de zoom e barra dedicada de alto contraste */}
            <div className="overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-inner">
              <div className="relative h-48 w-full">
                <MapContainer
                  center={[coords.lat, coords.lng]}
                  zoom={18}
                  zoomControl={false}
                  attributionControl={false}
                  className="h-full w-full cursor-crosshair"
                >
                  <TileLayer
                    url={MINI_MAP_TILE_URL}
                    subdomains={['0', '1', '2', '3']}
                    maxZoom={21}
                    className="atlas-tiles-google-dark"
                  />
                  <MiniMapSync
                    lat={coords.lat}
                    lng={coords.lng}
                    mapRef={miniMapInstanceRef}
                    onPickPoint={(pickedLat, pickedLng) => handleMiniMapPinAdjusted(pickedLat, pickedLng)}
                  />
                  <Marker
                    position={[coords.lat, coords.lng]}
                    draggable
                    icon={draftPinIcon}
                    eventHandlers={{
                      dragend(event) {
                        const marker = event.target as L.Marker;
                        const pos = marker.getLatLng();
                        handleMiniMapPinAdjusted(pos.lat, pos.lng);
                      },
                    }}
                  />
                </MapContainer>

                {/* Controles discretos de zoom (+ e -) com cursor-pointer */}
                <div
                  className="absolute top-2.5 right-2.5 z-[500] flex flex-col overflow-hidden rounded-xl border border-zinc-700/90 bg-zinc-950/90 shadow-md backdrop-blur-md"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => miniMapInstanceRef.current?.zoomIn()}
                    aria-label="Aproximar minimapa"
                    className="flex size-7 cursor-pointer items-center justify-center border-b border-zinc-800 text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                  >
                    <Plus className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => miniMapInstanceRef.current?.zoomOut()}
                    aria-label="Afastar minimapa"
                    className="flex size-7 cursor-pointer items-center justify-center text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
                  >
                    <Minus className="size-3.5" />
                  </button>
                </div>
              </div>

              {/* Barra inferior dedicada com coordenadas e botão "Ajustar no mapa" de alto contraste */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-700/80 bg-zinc-950 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-zinc-300">Clique no mapa ou arraste o pin</p>
                  <p className="font-mono text-[11px] text-zinc-400">
                    {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleTriggerFullMapAdjust}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 shadow-lg shadow-black/40 transition duration-150 hover:scale-[1.02] hover:bg-white active:scale-[0.98]"
                >
                  <Crosshair className={`size-3.5 ${type === 'CAPSULE' ? 'text-amber-600' : 'text-rose-600'}`} />
                  Ajustar no mapa
                </button>
              </div>
            </div>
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
              placeholder={type === 'CAPSULE' ? 'Ex.: Leia quando voltarmos aqui' : 'Ex.: Nosso jantar de sexta'}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="mem-place"
                className="mb-1 flex items-center justify-between text-xs font-medium text-zinc-300"
              >
                <span>
                  Local <span className="text-zinc-500">(editável)</span>
                </span>
                {isSuggestingPlace && <Loader2 className="size-3 animate-spin text-sky-400" />}
              </label>
              <input
                id="mem-place"
                type="text"
                maxLength={255}
                value={placeName}
                onChange={(e) => {
                  userEditedPlaceRef.current = true;
                  setPlaceName(e.target.value);
                }}
                placeholder="Ex.: Restaurante Fasano"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
              />
            </div>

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
                    className={`cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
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
                  className="cursor-pointer rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] text-zinc-500 transition hover:text-zinc-300"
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
                  className="absolute top-2 right-2 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950/85 px-2.5 py-1 text-xs text-zinc-200 backdrop-blur-md transition hover:bg-zinc-900 disabled:cursor-not-allowed"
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
              className="cursor-pointer rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:cursor-not-allowed"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-950 transition duration-150 hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 ${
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
