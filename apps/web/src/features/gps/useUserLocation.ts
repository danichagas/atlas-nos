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
  hasError: boolean;
  requestLocation: (onSuccess?: (coords: UserCoordinates) => void, onFailure?: (message: string) => void) => void;
}

const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 8000,
  maximumAge: 60000,
};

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
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    supported ? null : 'Seu navegador não suporta geolocalização.',
  );

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  const executeGeolocationQuery = useCallback(
    (seq: number, onSuccess?: (resolved: UserCoordinates) => void, onFailure?: (message: string) => void) => {
      if (!isBrowserGeolocationSupported()) return;

      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!mountedRef.current || seq !== requestSeqRef.current) return;
          const nextCoords: UserCoordinates = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            accuracyMeters: position.coords.accuracy,
          };
          setCoords(nextCoords);
          setStatus('granted');
          setErrorMessage(null);
          onSuccess?.(nextCoords);
        },
        (err) => {
          if (!mountedRef.current || seq !== requestSeqRef.current) return;
          const mapped = mapGeolocationError(err);
          setStatus(mapped.status);
          setErrorMessage(mapped.message);
          onFailure?.(mapped.message);
        },
        GEOLOCATION_OPTIONS,
      );
    },
    [],
  );

  useEffect(() => {
    mountedRef.current = true;
    if (autoRequestOnMount && supported) {
      const seq = ++requestSeqRef.current;
      executeGeolocationQuery(seq);
    }
    return () => {
      mountedRef.current = false;
    };
  }, [autoRequestOnMount, supported, executeGeolocationQuery]);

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
      setErrorMessage(null);
      executeGeolocationQuery(seq, onSuccess, onFailure);
    },
    [executeGeolocationQuery],
  );

  const hasError = status === 'denied' || status === 'timeout' || status === 'unavailable' || status === 'unsupported';

  return {
    coords,
    status,
    errorMessage,
    isLoading: status === 'loading',
    hasError,
    requestLocation,
  };
}
