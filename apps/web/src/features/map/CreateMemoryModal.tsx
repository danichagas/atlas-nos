import type L from 'leaflet';
import {
  Crosshair,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Minus,
  Move,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { FramedPhoto } from '../../components/FramedPhoto.tsx';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import { formatDistance, type GeocodedPlace, reverseGeocodePlace, searchPlaces } from '../../lib/geocoding.ts';
import type {
  AllowedMediaMimeType,
  CreateMemoryPayload,
  MemoryItem,
  MemoryType,
  PresignedUrlResponse,
  UpdateMemoryPayload,
} from '../../types/api.ts';
import type { UserCoordinates } from '../gps/useUserLocation.ts';
import { createDraftCreationPinIcon } from './map-pins.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB
const RADIUS_PRESETS = [50, 150, 300, 1000] as const;
const SEARCH_DEBOUNCE_MS = 500;
const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '© OpenStreetMap contributors';

interface CreateMemoryModalProps {
  isOpen: boolean;
  isAdjustingOnFullMap: boolean;
  editingMemory?: MemoryItem | null;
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
  onUpdated?: (updated: MemoryItem) => void;
}

function todayIsoDate(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

function isoToLocalDateInput(iso?: string | null): string {
  if (!iso) return todayIsoDate();
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return todayIsoDate();
  const offsetMs = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 10);
}

function isoToLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  const offsetMs = parsed.getTimezoneOffset() * 60_000;
  return new Date(parsed.getTime() - offsetMs).toISOString().slice(0, 16);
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
  editingMemory = null,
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
  onUpdated,
}: CreateMemoryModalProps) {
  const initialExistingMedia = editingMemory?.media[0] ?? null;
  const isEditMode = editingMemory !== null;
  const isEditingLockedCapsule = Boolean(
    editingMemory && editingMemory.type === 'CAPSULE' && !editingMemory.isUnlocked,
  );
  const requiresCapsuleUnlockRule = type === 'CAPSULE' && (!editingMemory || !editingMemory.isUnlocked);

  const [title, setTitle] = useState(() => editingMemory?.title ?? '');
  const [placeName, setPlaceName] = useState(() => editingMemory?.placeName ?? '');
  const [isSuggestingPlace, setIsSuggestingPlace] = useState(false);
  const [memoryDate, setMemoryDate] = useState(() => isoToLocalDateInput(editingMemory?.memoryDate));
  const [content, setContent] = useState(() => editingMemory?.content ?? '');
  const [checkingInGps, setCheckingInGps] = useState(false);

  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodedPlace[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [hasCompletedSearch, setHasCompletedSearch] = useState(false);

  const [unlockAtLocal, setUnlockAtLocal] = useState(() => isoToLocalDateTimeInput(editingMemory?.unlockAt));
  const [unlockRadius, setUnlockRadius] = useState<string>(() =>
    editingMemory ? (editingMemory.unlockRadiusMeters !== null ? String(editingMemory.unlockRadiusMeters) : '') : '150',
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [existingMediaId, setExistingMediaId] = useState<string | null>(() => initialExistingMedia?.id ?? null);
  const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(() =>
    initialExistingMedia ? initialExistingMedia.originalUrl || initialExistingMedia.thumbnailUrl : null,
  );
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [photoPositionX, setPhotoPositionX] = useState<number>(() => initialExistingMedia?.positionX ?? 50);
  const [photoPositionY, setPhotoPositionY] = useState<number>(() => initialExistingMedia?.positionY ?? 50);
  const [photoZoom, setPhotoZoom] = useState<number>(() => initialExistingMedia?.zoom ?? 1);
  const [isDraggingPhoto, setIsDraggingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoDragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);
  const miniMapInstanceRef = useRef<L.Map | null>(null);
  const userEditedPlaceRef = useRef(false);
  const dateEditedRef = useRef(false);
  const placeNameRef = useRef(placeName);
  const coordsRef = useRef(coords);
  const searchTimerRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const reverseAbortRef = useRef<AbortController | null>(null);

  const hasHighPrecisionGps = Boolean(userCoords && userCoords.accuracy <= 300);
  const referencePoint = useMemo(
    () =>
      hasHighPrecisionGps && userCoords
        ? { lat: userCoords.lat, lng: userCoords.lng }
        : { lat: mapCenter.lat, lng: mapCenter.lng },
    [hasHighPrecisionGps, userCoords, mapCenter.lat, mapCenter.lng],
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

  function resetPhotoFraming() {
    setPhotoPositionX(50);
    setPhotoPositionY(50);
    setPhotoZoom(1);
    setIsDraggingPhoto(false);
    photoDragStateRef.current = null;
  }

  function stepPhotoZoom(delta: number) {
    setPhotoZoom((prev) => {
      const next = Math.round((prev + delta) * 20) / 20;
      return Math.min(2, Math.max(1, next));
    });
  }

  function handlePhotoPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (submitting) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    photoDragStateRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPosX: photoPositionX,
      startPosY: photoPositionY,
    };
    setIsDraggingPhoto(true);
  }

  function handlePhotoPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const activeDrag = photoDragStateRef.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;

    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const deltaX = event.clientX - activeDrag.startClientX;
    const deltaY = event.clientY - activeDrag.startClientY;
    const sensitivity = 100 / Math.max(1, photoZoom * 0.85);

    const nextX = Math.min(
      100,
      Math.max(0, Math.round((activeDrag.startPosX - (deltaX / rect.width) * sensitivity) * 100) / 100),
    );
    const nextY = Math.min(
      100,
      Math.max(0, Math.round((activeDrag.startPosY - (deltaY / rect.height) * sensitivity) * 100) / 100),
    );

    setPhotoPositionX(nextX);
    setPhotoPositionY(nextY);
  }

  function handlePhotoPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const activeDrag = photoDragStateRef.current;
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    photoDragStateRef.current = null;
    setIsDraggingPhoto(false);
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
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
    setExistingMediaId(null);
    setExistingPhotoUrl(null);
    setPhotoRemoved(false);
    resetPhotoFraming();
    setError(null);
  }

  function clearSelectedFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setExistingMediaId(null);
    setExistingPhotoUrl(null);
    setPhotoRemoved(true);
    resetPhotoFraming();
    setUploadProgress(null);
  }

  function resetForm() {
    clearSearchDropdown();
    reverseAbortRef.current?.abort();
    userEditedPlaceRef.current = false;
    dateEditedRef.current = false;
    setTitle('');
    setPlaceName('');
    setContent('');
    setMemoryDate(todayIsoDate());
    setUnlockAtLocal('');
    setUnlockRadius('150');
    clearSelectedFile();
    setPhotoRemoved(false);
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
    if (requiresCapsuleUnlockRule) {
      if (!unlockAtLocal && (parsedRadius === undefined || !Number.isFinite(parsedRadius) || parsedRadius < 1)) {
        setError('Defina uma data futura, um raio em metros ou ambos para trancar a cápsula.');
        return;
      }
    }

    setSubmitting(true);

    try {
      let uploadedMedia: CreateMemoryPayload['media'] = undefined;

      if (selectedFile && !isEditingLockedCapsule) {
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
            positionX: Number(photoPositionX.toFixed(2)),
            positionY: Number(photoPositionY.toFixed(2)),
            zoom: Number(photoZoom.toFixed(2)),
          },
        ];
      }

      if (editingMemory) {
        const updatePayload: UpdateMemoryPayload = {
          title: title.trim(),
          lat: Number(coords.lat.toFixed(6)),
          lng: Number(coords.lng.toFixed(6)),
        };

        if (isEditingLockedCapsule) {
          if (userEditedPlaceRef.current || placeName.trim() !== '') {
            updatePayload.placeName = placeName.trim() ? placeName.trim() : null;
          }
          if (editingMemory.memoryDate || dateEditedRef.current) {
            updatePayload.memoryDate = new Date(`${memoryDate}T12:00:00`).toISOString();
          }
          updatePayload.unlockAt = unlockAtLocal ? new Date(unlockAtLocal).toISOString() : null;
          updatePayload.unlockRadiusMeters =
            parsedRadius !== undefined && Number.isInteger(parsedRadius) && parsedRadius >= 1 ? parsedRadius : null;
        } else {
          updatePayload.content = content.trim();
          updatePayload.placeName = placeName.trim() ? placeName.trim() : null;
          updatePayload.memoryDate = new Date(`${memoryDate}T12:00:00`).toISOString();

          if (uploadedMedia) {
            updatePayload.media = uploadedMedia;
          } else if (photoRemoved) {
            updatePayload.removeMedia = true;
            updatePayload.media = [];
          } else if (existingMediaId) {
            updatePayload.media = [
              {
                id: existingMediaId,
                positionX: Number(photoPositionX.toFixed(2)),
                positionY: Number(photoPositionY.toFixed(2)),
                zoom: Number(photoZoom.toFixed(2)),
              },
            ];
          }
        }

        const updated = await apiRequest<MemoryItem>(`/memories/${editingMemory.id}`, {
          method: 'PATCH',
          body: updatePayload,
        });

        onUpdated?.(updated);
        return;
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
  const activePreviewUrl = previewUrl ?? (!photoRemoved ? existingPhotoUrl : null);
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
            {isEditMode ? (type === 'CAPSULE' ? 'Editar cápsula do tempo' : 'Editar memória') : 'Guardar neste ponto'}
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
          {!isEditMode && (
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
          )}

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
                  className="atlas-leaflet-map h-full w-full cursor-crosshair"
                >
                  <TileLayer
                    url={OSM_TILE_URL}
                    attribution={OSM_ATTRIBUTION}
                    maxZoom={19}
                    className="atlas-dark-tiles"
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
                onChange={(e) => {
                  dateEditedRef.current = true;
                  setMemoryDate(e.target.value);
                }}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2 text-sm text-zinc-100 focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>

          {requiresCapsuleUnlockRule && (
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

          {isEditingLockedCapsule ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-3.5 py-3 text-xs leading-relaxed text-amber-200/90">
              <Lock className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <span>
                A carta secreta e a fotografia permanecem seladas e protegidas até que a cápsula seja desbloqueada.
              </span>
            </div>
          ) : (
            <>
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

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={submitting}
                  onChange={handleFileChange}
                  className="sr-only"
                />

                {activePreviewUrl ? (
                  <div className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-950/90 shadow-inner">
                    <div className="p-2">
                      <div
                        onPointerDown={handlePhotoPointerDown}
                        onPointerMove={handlePhotoPointerMove}
                        onPointerUp={handlePhotoPointerEnd}
                        onPointerCancel={handlePhotoPointerEnd}
                        className={`relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-zinc-900 touch-none select-none ${
                          isDraggingPhoto ? 'cursor-grabbing' : 'cursor-grab active:cursor-grabbing'
                        }`}
                      >
                        <FramedPhoto
                          src={activePreviewUrl}
                          alt="Pré-visualização do enquadramento"
                          positionX={photoPositionX}
                          positionY={photoPositionY}
                          zoom={photoZoom}
                        />

                        <div className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-950/80 px-2.5 py-1 text-[11px] text-zinc-200 backdrop-blur-md">
                          <Move className="size-3.5 text-zinc-300" />
                          <span>Arraste a foto para ajustar o enquadramento</span>
                        </div>
                      </div>
                    </div>

                    {/* Controles discretos de zoom, centralização e troca/remoção */}
                    <div className="space-y-2.5 border-t border-zinc-800/90 bg-zinc-900/65 px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={submitting || photoZoom <= 1}
                          onClick={() => stepPhotoZoom(-0.05)}
                          aria-label="Diminuir zoom da foto"
                          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <ZoomOut className="size-3.5" />
                        </button>

                        <input
                          type="range"
                          min={1}
                          max={2}
                          step={0.05}
                          disabled={submitting}
                          value={photoZoom}
                          aria-label="Zoom da fotografia"
                          onChange={(e) => setPhotoZoom(Number(e.target.value))}
                          className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-800 accent-zinc-200 disabled:cursor-not-allowed"
                        />

                        <button
                          type="button"
                          disabled={submitting || photoZoom >= 2}
                          onClick={() => stepPhotoZoom(0.05)}
                          aria-label="Aumentar zoom da foto"
                          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <ZoomIn className="size-3.5" />
                        </button>

                        <span className="w-11 shrink-0 text-right font-mono text-[11px] text-zinc-300">
                          {photoZoom.toFixed(2)}x
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={submitting || (photoPositionX === 50 && photoPositionY === 50 && photoZoom === 1)}
                          onClick={resetPhotoFraming}
                          className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          Centralizar
                        </button>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-700/90 bg-zinc-950/90 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <ImagePlus className="size-3.5 text-zinc-300" />
                            Trocar foto
                          </button>

                          <button
                            type="button"
                            disabled={submitting}
                            onClick={clearSelectedFile}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1 text-xs font-medium text-rose-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="size-3.5 text-rose-400" />
                            Remover
                          </button>
                        </div>
                      </div>
                    </div>

                    {uploadProgress !== null && (
                      <div className="border-t border-zinc-800 bg-zinc-950/95 px-3.5 py-2">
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
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 px-4 py-4 text-xs text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200 disabled:cursor-not-allowed"
                  >
                    <ImagePlus className="size-4 text-zinc-400" />
                    <span>Selecionar fotografia do dispositivo</span>
                  </button>
                )}
              </div>
            </>
          )}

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
              {isEditMode ? 'Salvar Alterações' : type === 'CAPSULE' ? 'Selar Cápsula no Mapa' : 'Salvar Memória'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
