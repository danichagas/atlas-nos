import { useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { Crosshair, Loader2, LocateFixed, Lock, MapPinOff, Minus, Plus, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { Navigate } from 'react-router-dom';
import { ConfirmLogoutModal } from '../../components/ConfirmLogoutModal.tsx';
import { env } from '../../config/env.ts';
import { ApiError, apiRequest } from '../../lib/api.ts';
import { formatDmsCoordinates } from '../../lib/geo.ts';
import type { CoupleMeResponse, MemoryItem, MemoryType } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';
import { GpsSimulatorPanel } from '../gps/GpsSimulatorPanel.tsx';
import { type UserCoordinates, useUserLocation } from '../gps/useUserLocation.ts';
import { ProfileModal } from '../profile/ProfileModal.tsx';
import { CreateMemoryModal } from './CreateMemoryModal.tsx';
import {
  createMemoryPinIcon,
  createRealUserLocationIcon,
  createSimulatedGpsIcon,
  getPinVisualKind,
} from './map-pins.ts';
import { type ActivePosition, MemoryDrawer } from './MemoryDrawer.tsx';
import { type BasemapStyle, type MapFilter, TopAtlasBar } from './TopAtlasBar.tsx';

// Visão neutra do Brasil (Prioridade 2 de fallback — sem fixar em uma cidade arbitrária)
const BRAZIL_NEUTRAL_CENTER: [number, number] = [-14.235, -51.925];
const BRAZIL_NEUTRAL_ZOOM = 4;

function resolveZoomForAccuracy(accuracyMeters: number): number {
  if (accuracyMeters <= 75) return 17;
  if (accuracyMeters <= 250) return 16;
  return 15;
}

// Camadas Google Maps (Roadmap & Satélite Híbrido em pt-BR) + Esri Nocturne + OSM Ruas
const GOOGLE_ROADMAP_URL = 'https://mt{s}.google.com/vt/lyrs=m&hl=pt-BR&x={x}&y={y}&z={z}';
const GOOGLE_HYBRID_URL = 'https://mt{s}.google.com/vt/lyrs=y&hl=pt-BR&x={x}&y={y}&z={z}';
const ESRI_DARK_BASE_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const ESRI_DARK_LABELS_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

interface FlyCommand {
  lat: number;
  lng: number;
  zoom?: number;
  duration?: number;
  seq: number;
}

interface MapInteractionsProps {
  pickingPoint: boolean;
  onMapRightClick: (lat: number, lng: number) => void;
  onPointPicked: (lat: number, lng: number) => void;
  onViewportChanged: (lat: number, lng: number, zoom: number) => void;
  onCursorMoved: (lat: number, lng: number) => void;
  onUserDragged: () => void;
}

function MapInteractions({
  pickingPoint,
  onMapRightClick,
  onPointPicked,
  onViewportChanged,
  onCursorMoved,
  onUserDragged,
}: MapInteractionsProps) {
  useMapEvents({
    dragstart() {
      onUserDragged();
    },
    contextmenu(event) {
      event.originalEvent.preventDefault();
      onMapRightClick(event.latlng.lat, event.latlng.lng);
    },
    click(event) {
      if (pickingPoint) {
        onPointPicked(event.latlng.lat, event.latlng.lng);
      }
    },
    mousemove(event) {
      onCursorMoved(event.latlng.lat, event.latlng.lng);
    },
    moveend(event) {
      const center = event.target.getCenter();
      onViewportChanged(center.lat, center.lng, event.target.getZoom());
    },
    zoomend(event) {
      const center = event.target.getCenter();
      onViewportChanged(center.lat, center.lng, event.target.getZoom());
    },
  });
  return null;
}

function MapControllerBridge({
  target,
  mapRef,
  userHasDraggedRef,
  simulatorEnabled,
  locationStatus,
  locationCoords,
  locationHasError,
  memoriesLoading,
  memories,
}: {
  target: FlyCommand | null;
  mapRef: React.RefObject<L.Map | null>;
  userHasDraggedRef: React.RefObject<boolean>;
  simulatorEnabled: boolean;
  locationStatus: string;
  locationCoords: UserCoordinates | null;
  locationHasError: boolean;
  memoriesLoading: boolean;
  memories: MemoryItem[];
}) {
  const map = useMap();
  const appliedSeqRef = useRef(0);
  const hasResolvedInitialCameraRef = useRef(false);
  const bestCenteredAccuracyRef = useRef(Number.POSITIVE_INFINITY);

  useEffect(() => {
    mapRef.current = map;
  }, [map, mapRef]);

  // Centralização inicial + refinamento progressivo de alta precisão:
  // 1) Se o Simulador GPS estiver ativo -> nunca puxa o mapa de volta.
  // 2) Na primeira leitura (mesmo que seja Wi-Fi/rede) -> centraliza imediatamente; se segundos depois o
  //    watchPosition entregar um fix muito mais preciso (ex.: 1400m -> 18m) e o usuário não arrastou o mapa,
  //    aproxima suavemente para o quarteirão/estabelecimento exato (zoom 17).
  // 3) Se negou/timeout/sem suporte -> Prioridade 1: memória mais recente; Prioridade 2: Brasil [-14.235, -51.925] zoom 4.
  useEffect(() => {
    if (simulatorEnabled) {
      hasResolvedInitialCameraRef.current = true;
      return;
    }

    if (locationStatus === 'granted' && locationCoords) {
      if (!hasResolvedInitialCameraRef.current) {
        hasResolvedInitialCameraRef.current = true;
        bestCenteredAccuracyRef.current = locationCoords.accuracyMeters;
        map.flyTo([locationCoords.lat, locationCoords.lng], resolveZoomForAccuracy(locationCoords.accuracyMeters), {
          duration: 1.4,
        });
        return;
      }

      const improvedSharply =
        bestCenteredAccuracyRef.current > 45 && locationCoords.accuracyMeters <= bestCenteredAccuracyRef.current * 0.65;

      if (improvedSharply && !userHasDraggedRef.current) {
        bestCenteredAccuracyRef.current = locationCoords.accuracyMeters;
        map.flyTo([locationCoords.lat, locationCoords.lng], resolveZoomForAccuracy(locationCoords.accuracyMeters), {
          duration: 1.1,
        });
      }
      return;
    }

    if (!hasResolvedInitialCameraRef.current && locationHasError && !memoriesLoading) {
      hasResolvedInitialCameraRef.current = true;
      const latestMemory = pickMostRecentMemory(memories);
      if (latestMemory) {
        map.flyTo([latestMemory.lat, latestMemory.lng], 14, { duration: 1.2 });
      }
    }
  }, [
    map,
    userHasDraggedRef,
    simulatorEnabled,
    locationStatus,
    locationCoords,
    locationHasError,
    memoriesLoading,
    memories,
  ]);

  useEffect(() => {
    if (!target || target.seq === appliedSeqRef.current) return;
    appliedSeqRef.current = target.seq;
    map.flyTo([target.lat, target.lng], target.zoom ?? Math.max(map.getZoom(), 15), {
      duration: target.duration ?? 0.9,
    });
  }, [map, target]);

  return null;
}

function pickMostRecentMemory(items: MemoryItem[]): MemoryItem | null {
  if (items.length === 0) return null;
  let best = items[0]!;
  let bestTime = new Date(best.createdAt ?? best.memoryDate ?? 0).getTime();

  for (let i = 1; i < items.length; i++) {
    const candidate = items[i]!;
    const candidateTime = new Date(candidate.createdAt ?? candidate.memoryDate ?? 0).getTime();
    if (candidateTime > bestTime) {
      best = candidate;
      bestTime = candidateTime;
    }
  }
  return best;
}

export function AtlasMapPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const queryClient = useQueryClient();
  const mapInstanceRef = useRef<L.Map | null>(null);
  const userHasDraggedRef = useRef(false);

  const [filter, setFilter] = useState<MapFilter>('ALL');
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyle>('google-dark');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [justUnlockedId, setJustUnlockedId] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [emptyHintDismissed, setEmptyHintDismissed] = useState(false);
  const [locationNoticeDismissed, setLocationNoticeDismissed] = useState(false);

  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: BRAZIL_NEUTRAL_CENTER[0],
    lng: BRAZIL_NEUTRAL_CENTER[1],
  });
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number }>({
    lat: BRAZIL_NEUTRAL_CENTER[0],
    lng: BRAZIL_NEUTRAL_CENTER[1],
  });
  const [zoomLevel, setZoomLevel] = useState(BRAZIL_NEUTRAL_ZOOM);
  const [flyTarget, setFlyTarget] = useState<FlyCommand | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createSessionSeq, setCreateSessionSeq] = useState(0);
  const [createInitialType, setCreateInitialType] = useState<MemoryType>('MEMORY');
  const [pickingPointOnMap, setPickingPointOnMap] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number }>({
    lat: BRAZIL_NEUTRAL_CENTER[0],
    lng: BRAZIL_NEUTRAL_CENTER[1],
  });

  // Simulador GPS (totalmente isolado do GPS real)
  const [simulatorEnabled, setSimulatorEnabled] = useState(false);
  const [simulatedCoords, setSimulatedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const simulatorEnabledRef = useRef(false);

  useEffect(() => {
    simulatorEnabledRef.current = simulatorEnabled;
  }, [simulatorEnabled]);

  // Captura automática da geolocalização real do usuário ao abrir o mapa
  const userLocation = useUserLocation(Boolean(isAuthenticated && user?.coupleId));

  const coupleQuery = useQuery<CoupleMeResponse>({
    queryKey: ['couples', 'me'],
    enabled: Boolean(isAuthenticated && user?.coupleId),
    queryFn: () => apiRequest<CoupleMeResponse>('/couples/me'),
  });

  const memoriesQuery = useQuery<MemoryItem[]>({
    queryKey: ['memories'],
    enabled: Boolean(isAuthenticated && user?.coupleId),
    queryFn: () => apiRequest<MemoryItem[]>('/memories'),
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      const hasPendingThumbnail = items.some((m) => m.media.some((med) => med.status === 'PENDING'));
      return hasPendingThumbnail ? 1500 : false;
    },
  });

  const memories = useMemo(() => memoriesQuery.data ?? [], [memoriesQuery.data]);

  const triggerFly = useCallback((lat: number, lng: number, zoom?: number, duration = 0.9) => {
    setFlyTarget((prev) => ({ lat, lng, zoom, duration, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const filteredMemories = useMemo(() => {
    if (filter === 'ALL') return memories;
    return memories.filter((item) => item.type === filter);
  }, [memories, filter]);

  const selectedMemory = useMemo(
    () => memories.find((item) => item.id === selectedMemoryId) ?? null,
    [memories, selectedMemoryId],
  );

  const memoriesOnlyCount = useMemo(() => memories.filter((item) => item.type === 'MEMORY').length, [memories]);
  const capsulesCount = useMemo(() => memories.filter((item) => item.type === 'CAPSULE').length, [memories]);
  const lockedCapsulesCount = useMemo(
    () => memories.filter((item) => item.type === 'CAPSULE' && !item.isUnlocked).length,
    [memories],
  );

  const realUserIcon = useMemo(() => createRealUserLocationIcon(), []);
  const simulatedIcon = useMemo(() => createSimulatedGpsIcon(), []);

  // Posição ativa considerada para distância/desbloqueio:
  // Simulador tem prioridade absoluta quando ativo; caso contrário, usa o GPS real se disponível.
  const effectivePosition = useMemo<ActivePosition | null>(() => {
    if (simulatorEnabled && simulatedCoords) {
      return {
        lat: simulatedCoords.lat,
        lng: simulatedCoords.lng,
        source: 'simulator',
      };
    }
    if (!simulatorEnabled && userLocation.coords) {
      return {
        lat: userLocation.coords.lat,
        lng: userLocation.coords.lng,
        source: 'browser-gps',
      };
    }
    return null;
  }, [simulatorEnabled, simulatedCoords, userLocation.coords]);

  const openCreateAt = useCallback((lat: number, lng: number, preferredType: MemoryType = 'MEMORY') => {
    setDraftCoords({ lat, lng });
    setCreateInitialType(preferredType);
    setCreateSessionSeq((prev) => prev + 1);
    setPickingPointOnMap(false);
    setCreateModalOpen(true);
  }, []);

  function handleSelectPin(item: MemoryItem) {
    setSelectedMemoryId(item.id);
    setUnlockError(null);
    if (justUnlockedId !== item.id) {
      setJustUnlockedId(null);
    }
    triggerFly(item.lat, item.lng, 16);
  }

  function handleToggleSimulator() {
    if (simulatorEnabled) {
      setSimulatorEnabled(false);
      setSimulatedCoords(null);
      return;
    }

    const anchor = selectedMemory
      ? { lat: selectedMemory.lat + 0.0022, lng: selectedMemory.lng + 0.0022 }
      : (userLocation.coords ?? mapCenter);

    setSimulatorEnabled(true);
    setSimulatedCoords({
      lat: anchor.lat,
      lng: anchor.lng,
    });
    if (zoomLevel < 13) {
      triggerFly(anchor.lat, anchor.lng, 15, 1.1);
    }
  }

  function handleEnableSimulatorNear(lat: number, lng: number, radiusMeters: number | null) {
    const offsetDegrees = ((radiusMeters ?? 150) * 1.8) / 111_320;
    const startLat = lat - offsetDegrees;
    setSimulatorEnabled(true);
    setSimulatedCoords({
      lat: startLat,
      lng,
    });
    triggerFly(lat, lng, 16);
  }

  function handleExitSimulatorToRealGps() {
    setSimulatorEnabled(false);
    setSimulatedCoords(null);
    setLocationNoticeDismissed(false);

    if (userLocation.coords) {
      triggerFly(
        userLocation.coords.lat,
        userLocation.coords.lng,
        resolveZoomForAccuracy(userLocation.coords.accuracyMeters),
        1.4,
      );
      return;
    }

    userLocation.requestLocation((resolved) => {
      if (!simulatorEnabledRef.current) {
        triggerFly(resolved.lat, resolved.lng, resolveZoomForAccuracy(resolved.accuracyMeters), 1.4);
      }
    });
  }

  function handleLocateMeClick() {
    setLocationNoticeDismissed(false);
    userHasDraggedRef.current = false;

    if (userLocation.coords && !simulatorEnabledRef.current) {
      triggerFly(
        userLocation.coords.lat,
        userLocation.coords.lng,
        resolveZoomForAccuracy(userLocation.coords.accuracyMeters),
        1.2,
      );
    }

    userLocation.requestLocation((fresh) => {
      if (!simulatorEnabledRef.current) {
        triggerFly(fresh.lat, fresh.lng, resolveZoomForAccuracy(fresh.accuracyMeters), 1.2);
      }
    });
  }

  async function resolveCoordinatesForUnlock(memory: MemoryItem): Promise<{ lat: number; lng: number }> {
    if (simulatorEnabled && simulatedCoords) {
      return { lat: simulatedCoords.lat, lng: simulatedCoords.lng };
    }

    if (userLocation.coords) {
      return { lat: userLocation.coords.lat, lng: userLocation.coords.lng };
    }

    if (memory.unlockRadiusMeters !== null && 'geolocation' in navigator) {
      return new Promise((resolve, reject) => {
        userLocation.requestLocation(
          (resolved) => {
            resolve({ lat: resolved.lat, lng: resolved.lng });
          },
          () => {
            reject(
              new Error(
                'Não foi possível ler seu GPS real. Ative a localização do navegador ou use o Modo Simulador GPS no canto inferior esquerdo.',
              ),
            );
          },
        );
      });
    }

    return { lat: mapCenter.lat, lng: mapCenter.lng };
  }

  async function handleAttemptUnlock(memory: MemoryItem) {
    setUnlockError(null);
    setIsUnlocking(true);

    try {
      const coords = await resolveCoordinatesForUnlock(memory);
      const unlocked = await apiRequest<MemoryItem>(`/memories/${memory.id}/attempt-unlock`, {
        method: 'POST',
        body: {
          currentLat: coords.lat,
          currentLng: coords.lng,
        },
      });

      queryClient.setQueryData<MemoryItem[]>(['memories'], (prev) =>
        (prev ?? []).map((item) => (item.id === unlocked.id ? unlocked : item)),
      );
      void queryClient.invalidateQueries({ queryKey: ['couples', 'me'] });

      setJustUnlockedId(unlocked.id);
      setSelectedMemoryId(unlocked.id);
    } catch (err) {
      setUnlockError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Não foi possível desbloquear esta cápsula.',
      );
    } finally {
      setIsUnlocking(false);
    }
  }

  async function handleDeleteMemory(memory: MemoryItem) {
    setUnlockError(null);
    setIsDeleting(true);

    try {
      await apiRequest<void>(`/memories/${memory.id}`, { method: 'DELETE' });
      setSelectedMemoryId(null);
      setJustUnlockedId(null);
      queryClient.setQueryData<MemoryItem[]>(['memories'], (prev) =>
        (prev ?? []).filter((item) => item.id !== memory.id),
      );
      void queryClient.invalidateQueries({ queryKey: ['couples', 'me'] });
    } catch (err) {
      setUnlockError(err instanceof ApiError ? err.message : 'Não foi possível excluir esta lembrança.');
    } finally {
      setIsDeleting(false);
    }
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!user.coupleId) {
    return <Navigate to="/onboarding" replace />;
  }

  const cartoTileUrl = env.cartoApiKey
    ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(env.cartoApiKey)}`
    : null;

  const isLightMap = basemapStyle === 'google-standard';

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#09090B]">
      <TopAtlasBar
        couple={coupleQuery.data}
        currentUserId={user.id}
        currentUserAvatarUrl={user.avatarUrl}
        memories={memories}
        memoriesOnlyCount={memoriesOnlyCount}
        capsulesCount={capsulesCount}
        lockedCapsulesCount={lockedCapsulesCount}
        filter={filter}
        basemapStyle={basemapStyle}
        onFilterChange={setFilter}
        onBasemapStyleChange={setBasemapStyle}
        onSelectMemoryFromIndex={handleSelectPin}
        onOpenProfileClick={() => setProfileModalOpen(true)}
        onNewMemoryClick={() =>
          openCreateAt(effectivePosition?.lat ?? mapCenter.lat, effectivePosition?.lng ?? mapCenter.lng, 'MEMORY')
        }
        onRequestLogout={() => setLogoutModalOpen(true)}
      />

      {/* Indicador discreto enquanto aguarda ou refina o sinal GPS (sem bloquear o mapa) */}
      {(userLocation.isLoading || userLocation.isRefining) && !simulatorEnabled && !pickingPointOnMap && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-[915] flex justify-center px-4">
          <div className="atlas-glass-subtle inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs text-zinc-300">
            <Loader2 className="size-3.5 animate-spin text-sky-400" />
            <span>
              {userLocation.isLoading
                ? 'Obtendo sua localização exata…'
                : `Refinando precisão do GPS (±${userLocation.coords?.accuracyMeters ?? 0} m)…`}
            </span>
          </div>
        </div>
      )}

      {/* Aviso discreto e fechável quando a localização está desativada / indisponível */}
      {userLocation.hasError && !locationNoticeDismissed && !simulatorEnabled && !pickingPointOnMap && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-[915] flex justify-center px-4">
          <div
            role="status"
            className="atlas-glass animate-vault-reveal pointer-events-auto inline-flex max-w-lg flex-wrap items-center gap-2.5 rounded-2xl px-3.5 py-2 text-xs text-zinc-300"
          >
            <MapPinOff className="size-3.5 shrink-0 text-amber-400" />
            <span>{userLocation.errorMessage ?? 'Localização desativada.'}</span>
            <button
              type="button"
              onClick={handleLocateMeClick}
              className="rounded-lg border border-zinc-700 bg-zinc-800/90 px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-700"
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={() => setLocationNoticeDismissed(true)}
              aria-label="Fechar aviso de localização"
              className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mira ao escolher um ponto clicando no mapa */}
      {pickingPointOnMap && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-[930] flex justify-center px-4">
          <div className="atlas-glass pointer-events-auto inline-flex items-center gap-2 rounded-full border-rose-400/40 px-4 py-2 text-xs text-zinc-100">
            <Crosshair className="size-3.5 text-rose-400" />
            <span>Clique no ponto exato do mapa onde isso aconteceu</span>
          </div>
        </div>
      )}

      {/* Convite editorial quando o Atlas ainda não possui lembranças */}
      {!memoriesQuery.isLoading &&
        memories.length === 0 &&
        !createModalOpen &&
        !pickingPointOnMap &&
        !emptyHintDismissed && (
          <div className="pointer-events-none fixed inset-x-0 bottom-16 z-[890] flex justify-center px-4">
            <section className="atlas-glass animate-vault-reveal pointer-events-auto relative w-full max-w-md rounded-2xl p-5">
              <button
                type="button"
                onClick={() => setEmptyHintDismissed(true)}
                aria-label="Ocultar dica inicial"
                className="absolute top-3.5 right-3.5 rounded-lg p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
              >
                <X className="size-3.5" />
              </button>

              <h2 className="font-serif text-xl font-medium text-zinc-100">O mapa de vocês começa em branco</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                Clique com o botão direito sobre qualquer rua ou escolha abaixo como inaugurar a primeira coordenada:
              </p>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openCreateAt(
                      effectivePosition?.lat ?? mapCenter.lat,
                      effectivePosition?.lng ?? mapCenter.lng,
                      'MEMORY',
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-400/12 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-400/20"
                >
                  <Sparkles className="size-3.5 text-rose-400" />
                  Registrar memória
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openCreateAt(
                      effectivePosition?.lat ?? mapCenter.lat,
                      effectivePosition?.lng ?? mapCenter.lng,
                      'CAPSULE',
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/12 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-400/20"
                >
                  <Lock className="size-3.5 text-amber-400" />
                  Selar cápsula
                </button>
              </div>
            </section>
          </div>
        )}

      {/* Mapa Tela Cheia 100vw x 100vh (inicia em visão neutra do Brasil antes do GPS resolver) */}
      <MapContainer
        center={BRAZIL_NEUTRAL_CENTER}
        zoom={BRAZIL_NEUTRAL_ZOOM}
        zoomControl={false}
        className={`atlas-leaflet-map h-screen w-screen ${pickingPointOnMap ? 'cursor-crosshair' : ''}`}
      >
        {basemapStyle === 'google-dark' ? (
          <TileLayer
            key="google-dark"
            url={GOOGLE_ROADMAP_URL}
            subdomains={['0', '1', '2', '3']}
            maxZoom={21}
            className="atlas-tiles-google-dark"
            attribution="Map data &copy; Google"
          />
        ) : basemapStyle === 'google-standard' ? (
          <TileLayer
            key="google-standard"
            url={GOOGLE_ROADMAP_URL}
            subdomains={['0', '1', '2', '3']}
            maxZoom={21}
            attribution="Map data &copy; Google"
          />
        ) : basemapStyle === 'google-hybrid' ? (
          <TileLayer
            key="google-hybrid"
            url={GOOGLE_HYBRID_URL}
            subdomains={['0', '1', '2', '3']}
            maxZoom={21}
            attribution="Imagery &amp; Map data &copy; Google"
          />
        ) : basemapStyle === 'streets' ? (
          <TileLayer
            key="osm-nocturne"
            url={OSM_URL}
            maxNativeZoom={19}
            maxZoom={20}
            className="atlas-tiles-osm-nocturne"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
        ) : cartoTileUrl ? (
          <TileLayer
            key="carto-dark"
            url={cartoTileUrl}
            subdomains="abcd"
            maxZoom={20}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
          />
        ) : (
          <>
            <TileLayer
              key="esri-dark-base"
              url={ESRI_DARK_BASE_URL}
              maxNativeZoom={16}
              maxZoom={20}
              className="atlas-tiles-esri-base"
              attribution="Tiles &copy; Esri &mdash; Esri, DeLorme, HERE, MapmyIndia"
            />
            <TileLayer
              key="esri-dark-labels"
              url={ESRI_DARK_LABELS_URL}
              maxNativeZoom={16}
              maxZoom={20}
              className="atlas-tiles-esri-labels"
            />
          </>
        )}

        <MapInteractions
          pickingPoint={pickingPointOnMap}
          onMapRightClick={(lat, lng) => openCreateAt(lat, lng, 'MEMORY')}
          onPointPicked={(lat, lng) => openCreateAt(lat, lng, createInitialType)}
          onViewportChanged={(lat, lng, zoom) => {
            setMapCenter({ lat, lng });
            setZoomLevel(zoom);
          }}
          onCursorMoved={(lat, lng) => setCursorCoords({ lat, lng })}
          onUserDragged={() => {
            userHasDraggedRef.current = true;
          }}
        />
        <MapControllerBridge
          target={flyTarget}
          mapRef={mapInstanceRef}
          userHasDraggedRef={userHasDraggedRef}
          simulatorEnabled={simulatorEnabled}
          locationStatus={userLocation.status}
          locationCoords={userLocation.coords}
          locationHasError={userLocation.hasError}
          memoriesLoading={memoriesQuery.isLoading}
          memories={memories}
        />

        {/* Halo de precisão e indicador discreto da posição real do usuário (ocultos no Simulador GPS) */}
        {!simulatorEnabled && userLocation.coords && (
          <>
            <Circle
              center={[userLocation.coords.lat, userLocation.coords.lng]}
              radius={Math.max(userLocation.coords.accuracyMeters, 8)}
              interactive={false}
              pathOptions={{
                color: '#38BDF8',
                weight: 1,
                opacity: 0.35,
                fillColor: '#38BDF8',
                fillOpacity: 0.08,
              }}
            />
            <Marker
              position={[userLocation.coords.lat, userLocation.coords.lng]}
              icon={realUserIcon}
              interactive={false}
              zIndexOffset={850}
            />
          </>
        )}

        {filteredMemories
          .filter((item) => item.type === 'CAPSULE' && !item.isUnlocked && item.unlockRadiusMeters !== null)
          .map((capsule) => {
            const isSelected = capsule.id === selectedMemoryId;
            return (
              <Circle
                key={`radius-${capsule.id}`}
                center={[capsule.lat, capsule.lng]}
                radius={capsule.unlockRadiusMeters!}
                pathOptions={{
                  color: '#FBBF24',
                  weight: isSelected ? 2 : 1.25,
                  dashArray: '6 6',
                  fillColor: '#FBBF24',
                  fillOpacity: isSelected ? 0.16 : 0.08,
                }}
              />
            );
          })}

        {filteredMemories.map((item) => {
          const kind = getPinVisualKind(item);
          const isSelected = item.id === selectedMemoryId;
          return (
            <Marker
              key={`${item.id}-${kind}-${String(isSelected)}`}
              position={[item.lat, item.lng]}
              icon={createMemoryPinIcon(kind, isSelected)}
              eventHandlers={{
                click: () => handleSelectPin(item),
              }}
            >
              <Tooltip direction="top" offset={[0, -38]} className="atlas-pin-tooltip">
                <span className="font-medium">{item.title}</span>
              </Tooltip>
            </Marker>
          );
        })}

        {/* Marcador arrastável do Simulador GPS */}
        {simulatorEnabled && simulatedCoords && (
          <Marker
            position={[simulatedCoords.lat, simulatedCoords.lng]}
            draggable
            icon={simulatedIcon}
            zIndexOffset={1000}
            eventHandlers={{
              drag(event) {
                const marker = event.target as L.Marker;
                const pos = marker.getLatLng();
                setSimulatedCoords({ lat: pos.lat, lng: pos.lng });
              },
              dragend(event) {
                const marker = event.target as L.Marker;
                const pos = marker.getLatLng();
                setSimulatedCoords({ lat: pos.lat, lng: pos.lng });
              },
            }}
          />
        )}
      </MapContainer>

      {/* Vinheta periférica */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[800]"
        style={{
          background: isLightMap
            ? 'radial-gradient(ellipse at center, transparent 74%, rgba(9, 9, 11, 0.22) 100%)'
            : 'radial-gradient(ellipse at center, transparent 58%, rgba(9, 9, 11, 0.65) 100%)',
        }}
      />
      <div aria-hidden="true" className="atlas-grain pointer-events-none fixed inset-0 z-[801]" />

      {/* Telemetria + Botão flutuante "Minha localização" (LocateFixed) + Controles de Zoom no canto inferior direito */}
      <div
        className={`fixed bottom-7 z-[910] flex items-center gap-2 transition-all duration-300 ${
          selectedMemory ? 'right-5 hidden sm:right-[454px] sm:flex' : 'right-5 flex'
        }`}
      >
        <div className="atlas-glass-subtle hidden items-center gap-2.5 rounded-xl px-3 py-1.5 font-mono text-[11px] text-zinc-400 md:flex">
          <span>{formatDmsCoordinates(cursorCoords.lat, cursorCoords.lng)}</span>
          <span className="text-zinc-700">|</span>
          <span className="text-zinc-300">Z{zoomLevel}</span>
        </div>

        <button
          type="button"
          disabled={simulatorEnabled || userLocation.isLoading}
          onClick={handleLocateMeClick}
          title={
            simulatorEnabled
              ? 'Desative o Modo Simulador GPS para centralizar na sua localização real'
              : userLocation.coords
                ? `Minha localização (±${userLocation.coords.accuracyMeters} m)`
                : 'Minha localização'
          }
          aria-label="Minha localização"
          className={`atlas-glass-subtle flex size-8 items-center justify-center rounded-xl transition ${
            simulatorEnabled
              ? 'cursor-not-allowed text-zinc-600 opacity-60'
              : userLocation.coords
                ? 'text-sky-400 hover:bg-zinc-800/80 hover:text-sky-300'
                : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-zinc-100'
          }`}
        >
          {userLocation.isLoading ? (
            <Loader2 className="size-3.5 animate-spin text-sky-400" />
          ) : (
            <LocateFixed className="size-3.5" />
          )}
        </button>

        <div className="atlas-glass-subtle flex overflow-hidden rounded-xl">
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomIn()}
            aria-label="Aproximar mapa"
            className="flex size-8 items-center justify-center border-r border-zinc-800 text-zinc-300 transition hover:bg-zinc-800/80 hover:text-zinc-100"
          >
            <Plus className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomOut()}
            aria-label="Afastar mapa"
            className="flex size-8 items-center justify-center text-zinc-300 transition hover:bg-zinc-800/80 hover:text-zinc-100"
          >
            <Minus className="size-3.5" />
          </button>
        </div>
      </div>

      <GpsSimulatorPanel
        enabled={simulatorEnabled}
        coords={simulatedCoords}
        gpsLoading={userLocation.isLoading}
        onToggleSimulator={handleToggleSimulator}
        onCenterMarkerOnView={() =>
          setSimulatedCoords({
            lat: mapCenter.lat,
            lng: mapCenter.lng,
          })
        }
        onExitToRealGps={handleExitSimulatorToRealGps}
      />

      <MemoryDrawer
        memory={selectedMemory}
        activePosition={effectivePosition}
        isUnlocking={isUnlocking}
        isDeleting={isDeleting}
        unlockError={unlockError}
        justUnlocked={selectedMemory !== null && justUnlockedId === selectedMemory.id}
        onClose={() => {
          setSelectedMemoryId(null);
          setUnlockError(null);
        }}
        onAttemptUnlock={(memory) => void handleAttemptUnlock(memory)}
        onDeleteMemory={(memory) => void handleDeleteMemory(memory)}
        onEnableSimulatorNear={handleEnableSimulatorNear}
      />

      <CreateMemoryModal
        key={`create-${createSessionSeq}`}
        isOpen={createModalOpen}
        initialCoords={draftCoords}
        initialType={createInitialType}
        userCoords={simulatorEnabled ? null : userLocation.coords}
        isLocatingUser={userLocation.isLoading || userLocation.isRefining}
        onRequestFreshGps={
          simulatorEnabled
            ? undefined
            : (onSuccess, onFailure) => {
                userLocation.requestLocation(onSuccess, onFailure);
              }
        }
        onPreviewLocation={(lat, lng) => {
          triggerFly(lat, lng, 17, 1.0);
        }}
        onClose={() => setCreateModalOpen(false)}
        onRequestPickOnMap={() => {
          setCreateModalOpen(false);
          setPickingPointOnMap(true);
        }}
        onCreated={(created) => {
          setCreateModalOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['memories'] });
          void queryClient.invalidateQueries({ queryKey: ['couples', 'me'] });
          setSelectedMemoryId(created.id);
          triggerFly(created.lat, created.lng, 17);
        }}
      />

      <ProfileModal
        isOpen={profileModalOpen}
        couple={coupleQuery.data}
        onClose={() => setProfileModalOpen(false)}
        onProfileUpdated={() => {
          void queryClient.invalidateQueries({ queryKey: ['couples', 'me'] });
        }}
      />

      <ConfirmLogoutModal
        isOpen={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={() => {
          setLogoutModalOpen(false);
          logout();
        }}
      />
    </main>
  );
}
