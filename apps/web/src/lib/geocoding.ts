export interface GeocodedPlace {
  id: string;
  primaryName: string;
  secondaryText: string;
  lat: number;
  lng: number;
}

interface NominatimAddress {
  amenity?: string;
  shop?: string;
  tourism?: string;
  leisure?: string;
  building?: string;
  road?: string;
  house_number?: string;
  neighbourhood?: string;
  suburb?: string;
  city_district?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  state?: string;
}

interface NominatimSearchItem {
  place_id?: number | string;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

export interface SearchPlacesOptions {
  signal?: AbortSignal;
  proximity?: { lat: number; lng: number } | null;
}

function buildPlaceLabels(item: NominatimSearchItem): { primaryName: string; secondaryText: string } {
  const addr = item.address;
  const venueCandidate =
    item.name?.trim() ||
    addr?.amenity?.trim() ||
    addr?.shop?.trim() ||
    addr?.tourism?.trim() ||
    addr?.leisure?.trim() ||
    addr?.building?.trim() ||
    '';

  const streetLine = addr?.road ? (addr.house_number ? `${addr.road}, ${addr.house_number}` : addr.road) : '';

  const district = addr?.neighbourhood || addr?.suburb || addr?.city_district || '';
  const city = addr?.city || addr?.town || addr?.village || addr?.municipality || '';
  const state = addr?.state || '';

  const primaryName = venueCandidate || streetLine || (item.display_name?.split(',')[0]?.trim() ?? 'Local selecionado');

  const parts: string[] = [];
  if (streetLine && streetLine !== primaryName) {
    parts.push(streetLine);
  }
  if (district && district !== primaryName) {
    parts.push(district);
  }
  if (city && city !== primaryName) {
    parts.push(state ? `${city} — ${state}` : city);
  } else if (state) {
    parts.push(state);
  }

  const secondaryText =
    parts.length > 0 ? parts.join(' · ') : (item.display_name?.split(',').slice(1, 4).join(',').trim() ?? '');

  return { primaryName, secondaryText };
}

/**
 * Busca estabelecimentos, restaurantes, praças ou endereços via OpenStreetMap Nominatim (HTTPS),
 * priorizando resultados próximos à coordenada atual do usuário quando disponível.
 */
export async function searchPlaces(query: string, options: SearchPlacesOptions = {}): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    q: trimmed,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '5',
    'accept-language': 'pt-BR',
  });

  if (options.proximity && Number.isFinite(options.proximity.lat) && Number.isFinite(options.proximity.lng)) {
    const delta = 0.35; // ~38 km de preferência regional sem restringir buscas nacionais
    const left = Math.max(-180, options.proximity.lng - delta).toFixed(4);
    const top = Math.min(90, options.proximity.lat + delta).toFixed(4);
    const right = Math.min(180, options.proximity.lng + delta).toFixed(4);
    const bottom = Math.max(-90, options.proximity.lat - delta).toFixed(4);
    params.set('viewbox', `${left},${top},${right},${bottom}`);
  }

  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    signal: options.signal,
  });

  if (!response.ok) {
    throw new Error('Não foi possível consultar endereços neste momento.');
  }

  const raw: unknown = await response.json();
  if (!Array.isArray(raw)) {
    return [];
  }

  const places: GeocodedPlace[] = [];
  for (const entry of raw as NominatimSearchItem[]) {
    const lat = Number(entry.lat);
    const lng = Number(entry.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      continue;
    }

    const { primaryName, secondaryText } = buildPlaceLabels(entry);
    places.push({
      id: String(entry.place_id ?? `${lat.toFixed(6)}:${lng.toFixed(6)}`),
      primaryName: primaryName.slice(0, 200),
      secondaryText: secondaryText.slice(0, 240),
      lat,
      lng,
    });
  }

  return places;
}
