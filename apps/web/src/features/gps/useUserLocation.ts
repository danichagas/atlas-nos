import { useCallback, useEffect, useRef, useState } from 'react';
import { calculateDistanceMeters } from '../../lib/geo.ts';

export interface UserCoordinates {
  lat: number;
  lng: number;
  accuracy: number;
}

export type GeolocationStatus = 'locating' | 'refining' | 'precise' | 'low_accuracy' | 'error';

export interface UseUserLocationOptions {
  enabled?: boolean;
  paused?: boolean;
}

export interface UseUserLocationResult {
  coords: UserCoordinates | null;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  status: GeolocationStatus;
  errorMessage: string | null;
  isLocating: boolean;
  isRefining: boolean;
  isPrecise: boolean;
  isLowAccuracy: boolean;
  hasError: boolean;
  requestLocation: (onSuccess?: (coords: UserCoordinates) => void, onFailure?: (message: string) => void) => void;
}

const WATCH_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

const PRECISE_THRESHOLD_METERS = 50;
const LOW_ACCURACY_THRESHOLD_METERS = 150;
const LOW_ACCURACY_GRACE_MS = 10_000;
const MIN_SIGNIFICANT_MOVE_METERS = 20;

function isBrowserGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

function mapGeolocationErrorMessage(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'A localização está desativada para este site.';
    case error.TIMEOUT:
      return 'Não foi possível obter o sinal de GPS a tempo.';
    default:
      return 'Sua localização atual não pôde ser determinada.';
  }
}

export function useUserLocation(options: UseUserLocationOptions = {}): UseUserLocationResult {
  const { enabled = true, paused = false } = options;
  const supported = isBrowserGeolocationSupported();

  const [coords, setCoords] = useState<UserCoordinates | null>(null);
  const [status, setStatus] = useState<GeolocationStatus>(() => (supported ? 'locating' : 'error'));
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    supported ? null : 'Seu navegador não suporta geolocalização.',
  );

  const mountedRef = useRef(true);
  const pausedRef = useRef(paused);
  const requestSeqRef = useRef(0);
  const watchIdRef = useRef<number | null>(null);
  const graceTimerRef = useRef<number | null>(null);
  const graceElapsedRef = useRef(false);
  const currentFixRef = useRef<UserCoordinates | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const stopWatcher = useCallback(() => {
    if (watchIdRef.current !== null && isBrowserGeolocationSupported()) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (graceTimerRef.current !== null) {
      window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  }, []);

  const startContinuousWatch = useCallback(
    (seq: number, onSuccess?: (resolved: UserCoordinates) => void, onFailure?: (message: string) => void) => {
      if (!isBrowserGeolocationSupported() || pausedRef.current) return;

      stopWatcher();
      graceElapsedRef.current = false;

      let notifiedCaller = false;
      let bestNotifiedAccuracy = Number.POSITIVE_INFINITY;

      graceTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current || pausedRef.current || seq !== requestSeqRef.current) return;
        graceElapsedRef.current = true;

        const latest = currentFixRef.current;
        if (!latest) return;

        if (latest.accuracy > LOW_ACCURACY_THRESHOLD_METERS) {
          setStatus('low_accuracy');
        } else if (latest.accuracy > PRECISE_THRESHOLD_METERS) {
          // Leituras intermediárias (51m–150m) encerram o aviso de refinamento após 10s mantendo o watcher ativo
          setStatus('precise');
        }
      }, LOW_ACCURACY_GRACE_MS);

      const watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (!mountedRef.current || pausedRef.current || seq !== requestSeqRef.current) return;

          const nextAccuracy = Math.max(1, Math.round(position.coords.accuracy));
          const nextCoords: UserCoordinates = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracy: nextAccuracy,
          };

          const prev = currentFixRef.current;
          const isFirstReading = prev === null;
          const isMorePrecise = prev !== null && nextAccuracy < prev.accuracy;
          const movedDistance =
            prev !== null ? calculateDistanceMeters(prev.lat, prev.lng, nextCoords.lat, nextCoords.lng) : 0;
          const hasMovedSignificantly =
            prev !== null && movedDistance >= Math.max(MIN_SIGNIFICANT_MOVE_METERS, nextAccuracy * 0.5);

          if (isFirstReading || isMorePrecise || hasMovedSignificantly) {
            currentFixRef.current = nextCoords;
            setCoords(nextCoords);
            setErrorMessage(null);

            if (nextAccuracy <= PRECISE_THRESHOLD_METERS) {
              setStatus('precise');
            } else if (graceElapsedRef.current) {
              setStatus(nextAccuracy > LOW_ACCURACY_THRESHOLD_METERS ? 'low_accuracy' : 'precise');
            } else {
              setStatus('refining');
            }

            const upgradedSharply =
              bestNotifiedAccuracy > PRECISE_THRESHOLD_METERS && nextAccuracy <= bestNotifiedAccuracy * 0.65;

            if (!notifiedCaller || upgradedSharply) {
              notifiedCaller = true;
              bestNotifiedAccuracy = Math.min(bestNotifiedAccuracy, nextAccuracy);
              onSuccess?.(nextCoords);
            }
          }
        },
        (err) => {
          if (!mountedRef.current || pausedRef.current || seq !== requestSeqRef.current) return;

          // Se já possuímos uma coordenada válida, preservamos a última posição conhecida sem quebrar a sessão
          if (currentFixRef.current !== null) {
            if (currentFixRef.current.accuracy > LOW_ACCURACY_THRESHOLD_METERS) {
              setStatus('low_accuracy');
            }
            return;
          }

          stopWatcher();
          const msg = mapGeolocationErrorMessage(err);
          setStatus('error');
          setErrorMessage(msg);
          onFailure?.(msg);
        },
        WATCH_OPTIONS,
      );

      watchIdRef.current = watchId;
    },
    [stopWatcher],
  );

  useEffect(() => {
    mountedRef.current = true;

    if (!enabled || paused || !supported) {
      stopWatcher();
      return () => {
        mountedRef.current = false;
        stopWatcher();
      };
    }

    const seq = ++requestSeqRef.current;
    startContinuousWatch(seq);

    return () => {
      mountedRef.current = false;
      stopWatcher();
    };
  }, [enabled, paused, supported, startContinuousWatch, stopWatcher]);

  const requestLocation = useCallback(
    (onSuccess?: (resolved: UserCoordinates) => void, onFailure?: (message: string) => void) => {
      if (!isBrowserGeolocationSupported()) {
        const msg = 'Seu navegador não suporta geolocalização.';
        setStatus('error');
        setErrorMessage(msg);
        onFailure?.(msg);
        return;
      }

      if (pausedRef.current) return;

      const seq = ++requestSeqRef.current;
      if (currentFixRef.current === null) {
        setStatus('locating');
      } else if (currentFixRef.current.accuracy > PRECISE_THRESHOLD_METERS) {
        setStatus('refining');
      }
      setErrorMessage(null);

      // Se já temos uma leitura muito precisa em mãos, entrega imediatamente enquanto continua refinando
      if (currentFixRef.current && currentFixRef.current.accuracy <= PRECISE_THRESHOLD_METERS) {
        onSuccess?.(currentFixRef.current);
      }

      startContinuousWatch(seq, onSuccess, onFailure);
    },
    [startContinuousWatch],
  );

  return {
    coords,
    lat: coords?.lat ?? null,
    lng: coords?.lng ?? null,
    accuracy: coords?.accuracy ?? null,
    status,
    errorMessage,
    isLocating: !paused && status === 'locating',
    isRefining: !paused && status === 'refining',
    isPrecise: !paused && status === 'precise',
    isLowAccuracy: !paused && status === 'low_accuracy',
    hasError: !paused && status === 'error',
    requestLocation,
  };
}
