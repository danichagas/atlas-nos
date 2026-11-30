import { useCallback, useEffect, useRef, useState } from 'react';

export interface UserCoordinates {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export type GeolocationStatus = 'idle' | 'loading' | 'granted' | 'denied' | 'timeout' | 'unavailable' | 'unsupported';

export interface UseUserLocationResult {
  coords: UserCoordinates | null;
  status: GeolocationStatus;
  errorMessage: string | null;
  isLoading: boolean;
  isRefining: boolean;
  isApproximate: boolean;
  hasError: boolean;
  requestLocation: (onSuccess?: (coords: UserCoordinates) => void, onFailure?: (message: string) => void) => void;
}

const HIGH_ACCURACY_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

const TARGET_EXACT_ACCURACY_METERS = 22;
const REFINEMENT_WINDOW_MS = 12_000;
const APPROXIMATE_THRESHOLD_METERS = 150;

function isBrowserGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

function mapGeolocationError(error: GeolocationPositionError): {
  status: GeolocationStatus;
  message: string;
} {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return {
        status: 'denied',
        message: 'A localização está desativada para este site.',
      };
    case error.TIMEOUT:
      return {
        status: 'timeout',
        message: 'Não foi possível obter o sinal de GPS a tempo.',
      };
    default:
      return {
        status: 'unavailable',
        message: 'Sua localização atual não pôde ser determinada.',
      };
  }
}

export function useUserLocation(autoRequestOnMount = true): UseUserLocationResult {
  const supported = isBrowserGeolocationSupported();

  const [coords, setCoords] = useState<UserCoordinates | null>(null);
  const [status, setStatus] = useState<GeolocationStatus>(() => {
    if (!supported) return 'unsupported';
    return autoRequestOnMount ? 'loading' : 'idle';
  });
  const [isRefining, setIsRefining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    supported ? null : 'Seu navegador não suporta geolocalização.',
  );

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const watchIdRef = useRef<number | null>(null);
  const refineTimerRef = useRef<number | null>(null);

  const stopActiveWatch = useCallback(() => {
    if (watchIdRef.current !== null && isBrowserGeolocationSupported()) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (refineTimerRef.current !== null) {
      window.clearTimeout(refineTimerRef.current);
      refineTimerRef.current = null;
    }
  }, []);

  const executeHighPrecisionWatch = useCallback(
    (seq: number, onSuccess?: (resolved: UserCoordinates) => void, onFailure?: (message: string) => void) => {
      if (!isBrowserGeolocationSupported()) return;

      stopActiveWatch();

      let receivedAnyFix = false;
      let bestAccuracy = Number.POSITIVE_INFINITY;
      let lastNotifiedAccuracy = Number.POSITIVE_INFINITY;

      const finishRefinement = () => {
        if (!mountedRef.current || seq !== requestSeqRef.current) return;
        stopActiveWatch();
        setIsRefining(false);
      };

      const watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (!mountedRef.current || seq !== requestSeqRef.current) return;

          const accuracyMeters = Math.max(1, Math.round(position.coords.accuracy));
          const nextCoords: UserCoordinates = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracyMeters,
          };

          const isFirstFix = !receivedAnyFix;
          const isBetterAccuracy = accuracyMeters < bestAccuracy;

          if (isFirstFix || isBetterAccuracy) {
            receivedAnyFix = true;
            bestAccuracy = Math.min(bestAccuracy, accuracyMeters);
            setCoords(nextCoords);
            setStatus('granted');
            setErrorMessage(null);

            const significantUpgrade = lastNotifiedAccuracy > 45 && accuracyMeters <= lastNotifiedAccuracy * 0.65;

            if (isFirstFix || significantUpgrade) {
              lastNotifiedAccuracy = accuracyMeters;
              onSuccess?.(nextCoords);
            }
          }

          if (accuracyMeters <= TARGET_EXACT_ACCURACY_METERS) {
            finishRefinement();
          } else if (isFirstFix) {
            setIsRefining(true);
            if (refineTimerRef.current !== null) {
              window.clearTimeout(refineTimerRef.current);
            }
            refineTimerRef.current = window.setTimeout(finishRefinement, REFINEMENT_WINDOW_MS);
          }
        },
        (err) => {
          if (!mountedRef.current || seq !== requestSeqRef.current) return;

          // Se já obtivemos uma leitura válida e apenas o refinamento posterior expirou, preservamos a coordenada.
          if (receivedAnyFix) {
            finishRefinement();
            return;
          }

          stopActiveWatch();
          setIsRefining(false);
          const mapped = mapGeolocationError(err);
          setStatus(mapped.status);
          setErrorMessage(mapped.message);
          onFailure?.(mapped.message);
        },
        HIGH_ACCURACY_OPTIONS,
      );

      watchIdRef.current = watchId;
    },
    [stopActiveWatch],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (autoRequestOnMount && supported) {
      const seq = ++requestSeqRef.current;
      executeHighPrecisionWatch(seq);
    }
    return () => {
      mountedRef.current = false;
      stopActiveWatch();
    };
  }, [autoRequestOnMount, supported, executeHighPrecisionWatch, stopActiveWatch]);

  const requestLocation = useCallback(
    (onSuccess?: (resolved: UserCoordinates) => void, onFailure?: (message: string) => void) => {
      if (!isBrowserGeolocationSupported()) {
        const msg = 'Seu navegador não suporta geolocalização.';
        setStatus('unsupported');
        setErrorMessage(msg);
        onFailure?.(msg);
        return;
      }
      const seq = ++requestSeqRef.current;
      setStatus('loading');
      setIsRefining(false);
      setErrorMessage(null);
      executeHighPrecisionWatch(seq, onSuccess, onFailure);
    },
    [executeHighPrecisionWatch],
  );

  const hasError = status === 'denied' || status === 'timeout' || status === 'unavailable' || status === 'unsupported';
  const isApproximate = coords !== null && coords.accuracyMeters > APPROXIMATE_THRESHOLD_METERS;

  return {
    coords,
    status,
    errorMessage,
    isLoading: status === 'loading',
    isRefining,
    isApproximate,
    hasError,
    requestLocation,
  };
}
