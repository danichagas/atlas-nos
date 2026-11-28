import L from 'leaflet';
import type { MemoryItem } from '../../types/api.ts';

export type PinVisualKind = 'memory' | 'capsule-locked' | 'capsule-unlocked';

export function getPinVisualKind(item: Pick<MemoryItem, 'type' | 'isUnlocked'>): PinVisualKind {
  if (item.type === 'MEMORY') return 'memory';
  return item.isUnlocked ? 'capsule-unlocked' : 'capsule-locked';
}

export function createMemoryPinIcon(kind: PinVisualKind, isSelected: boolean): L.DivIcon {
  const palette: Record<PinVisualKind, { fill: string; stroke: string; glow: string }> = {
    memory: {
      fill: '#FB7185',
      stroke: '#FFE4E6',
      glow: 'rgba(251, 113, 133, 0.62)',
    },
    'capsule-locked': {
      fill: '#FBBF24',
      stroke: '#FEF3C7',
      glow: 'rgba(251, 191, 36, 0.62)',
    },
    'capsule-unlocked': {
      fill: '#34D399',
      stroke: '#D1FAE5',
      glow: 'rgba(52, 211, 153, 0.58)',
    },
  };

  const { fill, stroke, glow } = palette[kind];
  const scale = isSelected ? 'scale(1.16)' : 'scale(1)';

  const innerGlyph =
    kind === 'capsule-locked'
      ? `<path d="M17.5 16.5V15a2.5 2.5 0 0 1 5 0v1.5" stroke="#09090B" stroke-width="1.7" stroke-linecap="round"/><rect x="16" y="16.5" width="8" height="6.2" rx="1.4" fill="#09090B"/>`
      : kind === 'capsule-unlocked'
        ? `<path d="M20 13.2l1.25 2.85 3.05.32-2.3 2.04.68 3-2.68-1.56-2.68 1.56.68-3-2.3-2.04 3.05-.32L20 13.2z" fill="#09090B"/>`
        : `<circle cx="20" cy="18" r="3.6" fill="#09090B"/>`;

  const pulseHalo =
    kind === 'capsule-locked' ? `<circle cx="20" cy="18" r="14" fill="${fill}" class="animate-capsule-pulse" />` : '';

  const selectedRing = isSelected
    ? `<circle cx="20" cy="18" r="16.5" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-opacity="0.85" />`
    : '';

  const html = `
    <div style="width:40px;height:46px;display:flex;align-items:center;justify-content:center;transform:${scale};transition:transform 180ms cubic-bezier(0.16,1,0.3,1);">
      <svg width="40" height="46" viewBox="0 0 40 46" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 0 10px ${glow});">
        ${pulseHalo}
        ${selectedRing}
        <path d="M20 4C12.268 4 6 10.268 6 18c0 9.45 11.55 21.35 13.14 22.95a1.22 1.22 0 0 0 1.72 0C22.45 39.35 34 27.45 34 18c0-7.732-6.268-14-14-14Z" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        ${innerGlyph}
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [40, 46],
    iconAnchor: [20, 42],
  });
}

export function createSimulatedGpsIcon(): L.DivIcon {
  const html = `
    <div style="width:38px;height:38px;display:flex;align-items:center;justify-content:center;cursor:grab;" title="Arraste para simular sua posição GPS">
      <svg width="38" height="38" viewBox="0 0 38 38" fill="none" xmlns="http://www.w3.org/2000/svg" style="overflow:visible;filter:drop-shadow(0 0 12px rgba(56,189,248,0.75));">
        <circle cx="19" cy="19" r="15" fill="rgba(56,189,248,0.20)" stroke="#38BDF8" stroke-width="1.2" stroke-dasharray="3 3"/>
        <circle cx="19" cy="19" r="8" fill="#38BDF8" stroke="#F4F4F5" stroke-width="2.2"/>
        <circle cx="19" cy="19" r="2.5" fill="#09090B"/>
      </svg>
    </div>
  `;

  return L.divIcon({
    className: 'atlas-custom-pin',
    html,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}
