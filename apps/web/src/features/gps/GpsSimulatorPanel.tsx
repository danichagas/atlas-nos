import { Crosshair, LocateFixed, Navigation2, X } from 'lucide-react';

interface GpsSimulatorPanelProps {
  enabled: boolean;
  coords: { lat: number; lng: number } | null;
  usingRealGps: boolean;
  gpsLoading: boolean;
  gpsError: string | null;
  onToggleSimulator: () => void;
  onCenterMarkerOnView: () => void;
  onRequestRealGps: () => void;
}

export function GpsSimulatorPanel({
  enabled,
  coords,
  usingRealGps,
  gpsLoading,
  gpsError,
  onToggleSimulator,
  onCenterMarkerOnView,
  onRequestRealGps,
}: GpsSimulatorPanelProps) {
  if (!enabled) {
    return (
      <div className="fixed bottom-5 left-5 z-[920]">
        <button
          type="button"
          onClick={onToggleSimulator}
          className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3.5 py-2 text-xs font-medium text-zinc-300 shadow-xl backdrop-blur-md transition hover:border-sky-400/40 hover:text-zinc-100"
        >
          <Navigation2 className="size-3.5 text-sky-400" />
          Modo Simulador GPS
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 left-5 z-[920] w-[300px] rounded-2xl border border-sky-400/30 bg-zinc-900/85 p-3.5 shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.9)]" />
          <span className="text-xs font-semibold text-zinc-100">Modo Simulador GPS</span>
        </div>
        <button
          type="button"
          onClick={onToggleSimulator}
          aria-label="Desativar simulador GPS"
          className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
        Arraste o marcador azul até o círculo âmbar de uma cápsula para simular sua chegada ao local.
      </p>

      {coords && (
        <div className="mt-2.5 flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/85 px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
          <span>
            {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
          </span>
          <span className="text-[10px] text-zinc-500">{usingRealGps ? 'GPS real' : 'Simulado'}</span>
        </div>
      )}

      {gpsError && <p className="mt-2 text-[11px] text-rose-300">{gpsError}</p>}

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onCenterMarkerOnView}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
        >
          <Crosshair className="size-3 text-sky-400" />
          Trazer ao centro
        </button>
        <button
          type="button"
          disabled={gpsLoading}
          onClick={onRequestRealGps}
          className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-60"
        >
          <LocateFixed className="size-3 text-emerald-400" />
          {gpsLoading ? 'Obtendo…' : 'Usar GPS real'}
        </button>
      </div>
    </div>
  );
}
