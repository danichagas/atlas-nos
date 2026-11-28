import { useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { Crosshair, Lock, Minus, Plus, Sparkles, X } from 'lucide-react';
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
import { ProfileModal } from '../profile/ProfileModal.tsx';
import { CreateMemoryModal } from './CreateMemoryModal.tsx';
import { createMemoryPinIcon, createSimulatedGpsIcon, getPinVisualKind } from './map-pins.ts';
import { type ActivePosition, MemoryDrawer } from './MemoryDrawer.tsx';
import { type BasemapStyle, type MapFilter, TopAtlasBar } from './TopAtlasBar.tsx';

const DEFAULT_CENTER: [number, number] = [-23.55052, -46.633308]; // São Paulo

// Camadas Google Maps (Roadmap & Satélite Híbrido em pt-BR) + Esri Nocturne + OSM Ruas
const GOOGLE_ROADMAP_URL = 'https://mt{s}.google.com/vt/lyrs=m&hl=pt-BR&x={x}&y={y}&z={z}';
const GOOGLE_HYBRID_URL = 'https://mt{s}.google.com/vt/lyrs=y&hl=pt-BR&x={x}&y={y}&z={z}';
const ESRI_DARK_BASE_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const ESRI_DARK_LABELS_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}';
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

interface MapInteractionsProps {
  pickingPoint: boolean;
  onMapRightClick: (lat: number, lng: number) => void;
  onPointPicked: (lat: number, lng: number) => void;
  onViewportChanged: (lat: number, lng: number, zoom: number) => void;
  onCursorMoved: (lat: number, lng: number) => void;
}

function MapInteractions({
  pickingPoint,
  onMapRightClick,
  onPointPicked,
  onViewportChanged,
  onCursorMoved,
}: MapInteractionsProps) {
  useMapEvents({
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
}: {
  target: { lat: number; lng: number; zoom?: number; seq: number } | null;
  mapRef: React.RefObject<L.Map | null>;
}) {
  const map = useMap();

  useEffect(() => {
    mapRef.current = map;
  }, [map, mapRef]);

  useEffect(() => {
    if (!target) return;
    map.flyTo([target.lat, target.lng], target.zoom ?? Math.max(map.getZoom(), 15), {
      duration: 0.9,
    });
  }, [map, target]);

  return null;
}

export function AtlasMapPage() {
  const { user, isAuthenticated, logout } = useAuth();
  const queryClient = useQueryClient();
  const mapInstanceRef = useRef<L.Map | null>(null);

  const [filter, setFilter] = useState<MapFilter>('ALL');
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyle>('google-dark');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [justUnlockedId, setJustUnlockedId] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [emptyHintDismissed, setEmptyHintDismissed] = useState(false);

  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_CENTER[0],
    lng: DEFAULT_CENTER[1],
  });
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_CENTER[0],
    lng: DEFAULT_CENTER[1],
  });
  const [zoomLevel, setZoomLevel] = useState(13);
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lng: number; zoom?: number; seq: number } | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialType, setCreateInitialType] = useState<MemoryType>('MEMORY');
  const [pickingPointOnMap, setPickingPointOnMap] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_CENTER[0],
    lng: DEFAULT_CENTER[1],
  });

  // Simulador GPS & GPS real
  const [simulatorEnabled, setSimulatorEnabled] = useState(false);
  const [activePosition, setActivePosition] = useState<ActivePosition | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const hasCenteredInitialRef = useRef(false);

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

  useEffect(() => {
    if (hasCenteredInitialRef.current || memories.length === 0) return;
    hasCenteredInitialRef.current = true;
    const first = memories[0]!;
    setFlyTarget({ lat: first.lat, lng: first.lng, zoom: 14, seq: 1 });
  }, [memories]);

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

  const simulatedIcon = useMemo(() => createSimulatedGpsIcon(), []);

  const triggerFly = useCallback((lat: number, lng: number, zoom?: number) => {
    setFlyTarget((prev) => ({ lat, lng, zoom, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const openCreateAt = useCallback((lat: number, lng: number, preferredType: MemoryType = 'MEMORY') => {
    setDraftCoords({ lat, lng });
    setCreateInitialType(preferredType);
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
    setGpsError(null);
    if (simulatorEnabled) {
      setSimulatorEnabled(false);
      setActivePosition(null);
      return;
    }

    const anchor = selectedMemory ? { lat: selectedMemory.lat + 0.0022, lng: selectedMemory.lng + 0.0022 } : mapCenter;

    setSimulatorEnabled(true);
    setActivePosition({
      lat: anchor.lat,
      lng: anchor.lng,
      source: 'simulator',
    });
  }

  function handleEnableSimulatorNear(lat: number, lng: number, radiusMeters: number | null) {
    const offsetDegrees = ((radiusMeters ?? 150) * 1.8) / 111_320;
    const startLat = lat - offsetDegrees;
    setSimulatorEnabled(true);
    setGpsError(null);
    setActivePosition({
      lat: startLat,
      lng,
      source: 'simulator',
    });
    triggerFly(lat, lng, 16);
  }

  function handleRequestRealGps() {
    if (!('geolocation' in navigator)) {
      setGpsError('Geolocalização não suportada neste navegador.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const coords = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          source: 'browser-gps' as const,
        };
        setActivePosition(coords);
        triggerFly(coords.lat, coords.lng, 16);
      },
      () => {
        setGpsLoading(false);
        setGpsError('Permissão de localização negada. Arraste o marcador azul para simular.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function resolveCoordinatesForUnlock(memory: MemoryItem): Promise<{ lat: number; lng: number }> {
    if (activePosition) {
      return { lat: activePosition.lat, lng: activePosition.lng };
    }

    if (memory.unlockRadiusMeters !== null && 'geolocation' in navigator) {
      return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const next: ActivePosition = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              source: 'browser-gps',
            };
            setActivePosition(next);
            resolve({ lat: next.lat, lng: next.lng });
          },
          () => {
            reject(
              new Error(
                'Não foi possível ler seu GPS real. Ative a localização do navegador ou use o Modo Simulador GPS no canto inferior esquerdo.',
              ),
            );
          },
          { enableHighAccuracy: true, timeout: 8000 },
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
          openCreateAt(activePosition?.lat ?? mapCenter.lat, activePosition?.lng ?? mapCenter.lng, 'MEMORY')
        }
        onRequestLogout={() => setLogoutModalOpen(true)}
      />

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
                  onClick={() => openCreateAt(mapCenter.lat, mapCenter.lng, 'MEMORY')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-400/12 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-400/20"
                >
                  <Sparkles className="size-3.5 text-rose-400" />
                  Registrar memória
                </button>
                <button
                  type="button"
                  onClick={() => openCreateAt(mapCenter.lat, mapCenter.lng, 'CAPSULE')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/12 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-400/20"
                >
                  <Lock className="size-3.5 text-amber-400" />
                  Selar cápsula
                </button>
              </div>
            </section>
          </div>
        )}

      {/* Mapa Tela Cheia 100vw x 100vh */}
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={13}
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
        />
        <MapControllerBridge target={flyTarget} mapRef={mapInstanceRef} />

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

        {simulatorEnabled && activePosition && (
          <Marker
            position={[activePosition.lat, activePosition.lng]}
            draggable
            icon={simulatedIcon}
            zIndexOffset={1000}
            eventHandlers={{
              drag(event) {
                const marker = event.target as L.Marker;
                const pos = marker.getLatLng();
                setActivePosition({ lat: pos.lat, lng: pos.lng, source: 'simulator' });
              },
              dragend(event) {
                const marker = event.target as L.Marker;
                const pos = marker.getLatLng();
                setActivePosition({ lat: pos.lat, lng: pos.lng, source: 'simulator' });
              },
            }}
          />
        )}
      </MapContainer>

      {/* Vinheta periférica (suavizada caso o usuário escolha o Google Padrão claro) */}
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

      {/* Telemetria cartográfica viva + Controles de Zoom */}
      {!selectedMemory && (
        <div className="fixed right-5 bottom-7 z-[910] flex items-center gap-2">
          <div className="atlas-glass-subtle hidden items-center gap-2.5 rounded-xl px-3 py-1.5 font-mono text-[11px] text-zinc-400 sm:flex">
            <span>{formatDmsCoordinates(cursorCoords.lat, cursorCoords.lng)}</span>
            <span className="text-zinc-700">|</span>
            <span className="text-zinc-300">Z{zoomLevel}</span>
          </div>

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
      )}

      <GpsSimulatorPanel
        enabled={simulatorEnabled}
        coords={activePosition ? { lat: activePosition.lat, lng: activePosition.lng } : null}
        usingRealGps={activePosition?.source === 'browser-gps'}
        gpsLoading={gpsLoading}
        gpsError={gpsError}
        onToggleSimulator={handleToggleSimulator}
        onCenterMarkerOnView={() =>
          setActivePosition({
            lat: mapCenter.lat,
            lng: mapCenter.lng,
            source: 'simulator',
          })
        }
        onRequestRealGps={handleRequestRealGps}
      />

      <MemoryDrawer
        memory={selectedMemory}
        activePosition={activePosition}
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
        key={`${draftCoords.lat.toFixed(6)}:${draftCoords.lng.toFixed(6)}:${createInitialType}`}
        isOpen={createModalOpen}
        initialCoords={draftCoords}
        initialType={createInitialType}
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
          triggerFly(created.lat, created.lng, 16);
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
