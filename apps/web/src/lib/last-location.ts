export interface SavedCityLocation {
  name: string;
  lat: number;
  lng: number;
}

const LAST_LOCATION_STORAGE_KEY = 'atlas_last_location';

export function getSavedLastLocation(): SavedCityLocation | null {
  try {
    const raw = window.localStorage.getItem(LAST_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedCityLocation> | null;
    if (!parsed || typeof parsed !== 'object') return null;

    const lat = Number(parsed.lat);
    const lng = Number(parsed.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return null;
    }

    const name = typeof parsed.name === 'string' && parsed.name.trim() !== '' ? parsed.name.trim() : 'Cidade salva';
    return { name, lat, lng };
  } catch {
    return null;
  }
}

export function saveLastLocation(location: SavedCityLocation): void {
  try {
    window.localStorage.setItem(
      LAST_LOCATION_STORAGE_KEY,
      JSON.stringify({
        name: location.name.trim().slice(0, 120),
        lat: Number(location.lat.toFixed(6)),
        lng: Number(location.lng.toFixed(6)),
      }),
    );
  } catch {
    // Ambientes privados com localStorage desabilitado seguem normalmente em memória.
  }
}
