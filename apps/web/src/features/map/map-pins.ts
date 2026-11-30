import L from 'leaflet';
import type { MemoryItem, MemoryType } from '../../types/api.ts';

export type PinVisualKind = 'memory' | 'capsule-locked' | 'capsule-unlocked';

export function getPinVisualKind(item: Pick<MemoryItem, 'type' | 'isUnlocked'>): PinVisualKind {
  if (item.type === 'MEMORY') return 'memory';
  return item.isUnlocked ? 'capsule-unlocked' : 'capsule-locked';
}

export function createMemoryPinIcon(kind: PinVisualKind, isSelected: boolean): L.DivIcon {
  const palette: Record<PinVisualKind, { fill: string; core: string; ring: string; glow: string }> = {
    memory: {
      fill: '#FB7185',
      core: '#09090B',
      ring: '#FFE4E6',
      glow: 'rgba(251, 113, 133, 0.58)',
    },
    'capsule-locked': {
      fill: '#FBBF24',
      core: '#09090B',
      ring: '#FEF3C7',
      glow: 'rgba(251, 191, 36, 0.62)',
    },
    'capsule-unlocked': {
      fill: '#34D399',
      core: '#09090B',
      ring: '#D1FAE5',
      glow: 'rgba(52, 211, 153, 0.58)',
    },
  };

  const { fill, core, ring, glow } = palette[kind];
  const scale = isSelected ? 'scale(1.18) translateY(-2px)' : 'scale(1)';

  const innerGlyph =
    kind === 'capsule-locked'
      ? `<path d="M19.5 17.2V15.6a2.5 2.5 0 0 1 5 0v1.6" stroke="${core}" stroke-width="1.75" stroke-linecap="round"/><rect x="18" y="17.2" width="8" height="6.2" rx="1.5" fill="${core}"/>`
      : kind === 'capsule-unlocked'
        ? `<path d="M22 13.6l1.3 2.95 3.15.33-2.38 2.1.7 3.1-2.77-1.62-2.77 1.62.7-3.1-2.38-2.1 3.15-.33L22 13.6z" fill="${core}"/>`
        : `<path d="M22 22.8s-4.4-2.68-4.4-5.45a2.55 2.55 0 0 1 4.4-1.74 2.55 2.55 0 0 1 4.4 1.74c0 2.77-4.4 5.45-4.4 5.45Z" fill="${core}"/>`;

  const pulseHalo =
    kind === 'capsule-locked' ? `<circle cx="22" cy="19" r="15" fill="${fill}" class="animate-capsule-pulse" />` : '';

  const selectedOrbit = isSelected
    ? `<circle cx="22" cy="19" r="17.5" fill="none" stroke="${ring}" stroke-width="1.35" stroke-opacity="0.9" />`
    : '';

  const html = `
    <div style="width:44px;height:50px;display:flex;align-items:center;justify-content:center;transform:${scale};transition:transform 200ms cubic-bezier(0.16,1,0.3,1);">
      <svg width="44" height="50" viewBox="0 0 44 50" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 6px 14px rgba(0,0,0,0.65)) drop-shadow(0 0 11px ${glow});">
        ${pulseHalo}
        ${selectedOrbit}
        <path d="M22 4.5C13.99 4.5 7.5 10.99 7.5 19c0 9.85 11.98 22.18 13.62 23.82a1.25 1.25 0 0 0 1.76 0C24.52 41.18 36.5 28.85 36.5 19c0-8.01-6.49-14.5-14.5-14.5Z" fill="${fill}" stroke="${ring}" stroke-width="1.4"/>
        <circle cx="22" cy="18.6" r="9.2" fill="rgba(255,255,255,0.16)" />
        ${innerGlyph}
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [44, 50],
    iconAnchor: [22, 44],
  });
}

/** Ponto azul suave com pulso discreto indicando a localização real do usuário. */
export function createRealUserLocationIcon(): L.DivIcon {
  const html = `
    <div style="width:32px;height:32px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;">
        <circle cx="16" cy="16" r="9" fill="#60A5FA" class="animate-user-location-pulse" />
        <circle cx="16" cy="16" r="6.5" fill="#3B82F6" stroke="#F4F4F5" stroke-width="2" style="filter:drop-shadow(0 0 8px rgba(59,130,246,0.75));" />
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

export function createSimulatedGpsIcon(): L.DivIcon {
  const html = `
    <div style="width:42px;height:42px;display:flex;align-items:center;justify-content:center;cursor:grab;" title="Arraste para simular sua posição GPS">
      <svg width="42" height="42" viewBox="0 0 42 42" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 0 14px rgba(56,189,248,0.8));">
        <circle cx="21" cy="21" r="17" fill="rgba(56,189,248,0.16)" stroke="#38BDF8" stroke-width="1.2" stroke-dasharray="3 3"/>
        <circle cx="21" cy="21" r="8.5" fill="#38BDF8" stroke="#F4F4F5" stroke-width="2.2"/>
        <circle cx="21" cy="21" r="2.6" fill="#09090B"/>
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  });
}

/** Pin arrastável de check-in / ajuste fino ao criar uma nova memória ou cápsula. */
export function createDraftCreationPinIcon(type: MemoryType): L.DivIcon {
  const fill = type === 'CAPSULE' ? '#FBBF24' : '#FB7185';
  const ring = type === 'CAPSULE' ? '#FEF3C7' : '#FFE4E6';
  const glow = type === 'CAPSULE' ? 'rgba(251, 191, 36, 0.72)' : 'rgba(251, 113, 133, 0.72)';

  const html = `
    <div style="width:48px;height:54px;display:flex;align-items:center;justify-content:center;cursor:grab;" title="Arraste para ajustar o ponto exato">
      <svg width="48" height="54" viewBox="0 0 48 54" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 8px 16px rgba(0,0,0,0.72)) drop-shadow(0 0 14px ${glow});">
        <circle cx="24" cy="21" r="19" fill="none" stroke="${fill}" stroke-width="1.25" stroke-dasharray="3 3" stroke-opacity="0.85" />
        <path d="M24 5.5C15.44 5.5 8.5 12.44 8.5 21c0 10.45 12.78 23.56 14.56 25.32a1.35 1.35 0 0 0 1.88 0C26.72 44.56 39.5 31.45 39.5 21c0-8.56-6.94-15.5-15.5-15.5Z" fill="${fill}" stroke="${ring}" stroke-width="1.7"/>
        <circle cx="24" cy="21" r="6.5" fill="#09090B" />
        <circle cx="24" cy="21" r="2.5" fill="${ring}" />
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [48, 54],
    iconAnchor: [24, 47],
  });
}
