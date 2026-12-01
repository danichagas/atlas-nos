export interface FramedPhotoProps {
  src: string;
  alt: string;
  positionX?: number;
  positionY?: number;
  zoom?: number;
  className?: string;
  onLoad?: () => void;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

/**
 * Renderiza uma fotografia com enquadramento (positionX/positionY em %) e zoom (1x–2x)
 * idênticos entre o editor de criação e a visualização final no Drawer.
 */
export function FramedPhoto({
  src,
  alt,
  positionX = 50,
  positionY = 50,
  zoom = 1,
  className = '',
  onLoad,
}: FramedPhotoProps) {
  const safeX = clamp(positionX, 0, 100);
  const safeY = clamp(positionY, 0, 100);
  const safeZoom = Number.isFinite(zoom) ? Math.min(2, Math.max(1, zoom)) : 1;

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <img
        src={src}
        alt={alt}
        draggable={false}
        onLoad={onLoad}
        className="h-full w-full object-cover select-none"
        style={{
          objectPosition: `${safeX}% ${safeY}%`,
          transform: `scale(${safeZoom})`,
          transformOrigin: `${safeX}% ${safeY}%`,
        }}
      />
    </div>
  );
}
