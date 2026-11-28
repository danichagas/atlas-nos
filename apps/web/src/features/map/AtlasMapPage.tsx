import { useQuery, useQueryClient } from '@tanstack/react-query';
import type L from 'leaflet';
import { Crosshair } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import { Navigate } from 'react-router-dom';
import { ApiError, apiRequest } from '../../lib/api.ts';
import type { CoupleMeResponse, MemoryItem } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';
import { GpsSimulatorPanel } from '../gps/GpsSimulatorPanel.tsx';
import { CreateMemoryModal } from './CreateMemoryModal.tsx';
import { createMemoryPinIcon, createSimulatedGpsIcon, getPinVisualKind } from './map-pins.ts';
import { type ActivePosition, MemoryDrawer } from './MemoryDrawer.tsx';
import { type MapFilter, TopAtlasBar } from './TopAtlasBar.tsx';

const DEFAULT_CENTER: [number, number] = [-23.55052, -46.633308]; // São Paulo
const CARTO_DARK_TILES = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

interface MapInteractionsProps {
  pickingPoint: boolean;
  onMapRightClick: (lat: number, lng: number) => void;
  onPointPicked: (lat: number, lng: number) => void;
  onCenterChanged: (lat: number, lng: number) => void;
}

function MapInteractions({ pickingPoint, onMapRightClick, onPointPicked, onCenterChanged }: MapInteractionsProps) {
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
    moveend(event) {
      const center = event.target.getCenter();
      onCenterChanged(center.lat, center.lng);
    },
  });
  return null;
}

function MapFlyController({ target }: { target: { lat: number; lng: number; zoom?: number; seq: number } | null }) {
  const map = useMap();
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

  const [filter, setFilter] = useState<MapFilter>('ALL');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [justUnlockedId, setJustUnlockedId] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_CENTER[0],
    lng: DEFAULT_CENTER[1],
  });
  const [flyTarget, setFlyTarget] = useState<{ lat: number; lng: number; zoom?: number; seq: number } | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [pickingPointOnMap, setPickingPointOnMap] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number }>({
    lat: DEFAULT_CENTER[0],
    lng: DEFAULT_CENTER[1],
  });

  // Estado do Simulador GPS & GPS real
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
    // Faz polling automático somente enquanto alguma thumbnail ainda estiver PENDING no worker RabbitMQ+Sharp
    refetchInterval: (query) => {
      const items = query.state.data ?? [];
      const hasPendingThumbnail = items.some((m) => m.media.some((med) => med.status === 'PENDING'));
      return hasPendingThumbnail ? 1500 : false;
    },
  });

  const memories = useMemo(() => memoriesQuery.data ?? [], [memoriesQuery.data]);

  // Centraliza o mapa na primeira memória do casal ao abrir o Atlas pela primeira vez
  useEffect(() => {
    if (hasCenteredInitialRef.current || memories.length === 0) return;
    hasCenteredInitialRef.current = true;
    const first = memories[0]!;
    setMapCenter({ lat: first.lat, lng: first.lng });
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

  const openCreateAt = useCallback((lat: number, lng: number) => {
    setDraftCoords({ lat, lng });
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

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!user.coupleId) {
    return <Navigate to="/onboarding" replace />;
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#09090B]">
      <TopAtlasBar
        couple={coupleQuery.data}
        memoriesOnlyCount={memoriesOnlyCount}
        capsulesCount={capsulesCount}
        lockedCapsulesCount={lockedCapsulesCount}
        filter={filter}
        onFilterChange={setFilter}
        onNewMemoryClick={() =>
          openCreateAt(activePosition?.lat ?? mapCenter.lat, activePosition?.lng ?? mapCenter.lng)
        }
        onLogout={logout}
      />

      {/* Aviso quando o usuário está escolhendo um ponto no mapa */}
      {pickingPointOnMap && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-[930] flex justify-center px-4">
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-rose-400/40 bg-zinc-900/90 px-4 py-2 text-xs text-zinc-100 shadow-xl backdrop-blur-md">
            <Crosshair className="size-3.5 text-rose-400" />
            <span>Clique em qualquer ponto do mapa para definir o local</span>
          </div>
        </div>
      )}

      {/* Convite sutil quando o Atlas ainda está vazio */}
      {!memoriesQuery.isLoading && memories.length === 0 && !createModalOpen && !pickingPointOnMap && (
        <div className="pointer-events-none fixed inset-x-0 bottom-8 z-[880] flex justify-center px-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-center text-xs text-zinc-300 shadow-xl backdrop-blur-md">
            Clique com o botão direito em qualquer lugar do mapa (ou em{' '}
            <strong className="text-zinc-100">+ Nova Lembrança</strong>) para marcar o primeiro ponto de vocês.
          </div>
        </div>
      )}

      {/* Mapa Tela Cheia 100vw x 100vh */}
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={13}
        zoomControl={false}
        className={`atlas-leaflet-map h-screen w-screen ${pickingPointOnMap ? 'cursor-crosshair' : ''}`}
      >
        <TileLayer
          url={CARTO_DARK_TILES}
          subdomains="abcd"
          maxZoom={20}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        />
        <ZoomControl position="bottomright" />

        <MapInteractions
          pickingPoint={pickingPointOnMap}
          onMapRightClick={(lat, lng) => openCreateAt(lat, lng)}
          onPointPicked={(lat, lng) => openCreateAt(lat, lng)}
          onCenterChanged={(lat, lng) => setMapCenter({ lat, lng })}
        />
        <MapFlyController target={flyTarget} />

        {/* Círculo translúcido das cápsulas trancadas com raio configurado */}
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
                  weight: isSelected ? 1.8 : 1.1,
                  dashArray: '6 6',
                  fillColor: '#FBBF24',
                  fillOpacity: isSelected ? 0.14 : 0.06,
                }}
              />
            );
          })}

        {/* Pins customizados em SVG com glow */}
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
            />
          );
        })}

        {/* Marcador azul arrastável do Simulador GPS */}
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

      {/* Botão e painel do Modo Simulador GPS no canto inferior esquerdo */}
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

      {/* Drawer deslizante lateral direito */}
      <MemoryDrawer
        memory={selectedMemory}
        activePosition={activePosition}
        isUnlocking={isUnlocking}
        unlockError={unlockError}
        justUnlocked={selectedMemory !== null && justUnlockedId === selectedMemory.id}
        onClose={() => {
          setSelectedMemoryId(null);
          setUnlockError(null);
        }}
        onAttemptUnlock={(memory) => void handleAttemptUnlock(memory)}
        onEnableSimulatorNear={handleEnableSimulatorNear}
      />

      {/* Modal de criação de Memória ou Cápsula do Tempo */}
      <CreateMemoryModal
        key={`${draftCoords.lat.toFixed(6)}:${draftCoords.lng.toFixed(6)}`}
        isOpen={createModalOpen}
        initialCoords={draftCoords}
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
    </main>
  );
}
