export interface GeocodedPlace {
  id: string;
  primaryName: string;
  secondaryText: string;
  lat: number;
  lng: number;
}

interface NominatimAddress {
  amenity?: string;
  restaurant?: string;
  cafe?: string;
  bar?: string;
  fast_food?: string;
  bakery?: string;
  shop?: string;
  tourism?: string;
  leisure?: string;
  historic?: string;
  building?: string;
  road?: string;
  pedestrian?: string;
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

interface NominatimItem {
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

function extractVenueName(item: NominatimItem): string {
  const addr = item.address;
  return (
    item.name?.trim() ||
    addr?.amenity?.trim() ||
    addr?.restaurant?.trim() ||
    addr?.cafe?.trim() ||
    addr?.bar?.trim() ||
    addr?.fast_food?.trim() ||
    addr?.bakery?.trim() ||
    addr?.shop?.trim() ||
    addr?.tourism?.trim() ||
    addr?.leisure?.trim() ||
    addr?.historic?.trim() ||
    addr?.building?.trim() ||
    ''
  );
}

function extractStreetLine(addr?: NominatimAddress): string {
  const street = addr?.road?.trim() || addr?.pedestrian?.trim() || '';
  if (!street) return '';
  return addr?.house_number ? `${street}, ${addr.house_number}` : street;
}

function buildPlaceLabels(item: NominatimItem): { primaryName: string; secondaryText: string } {
  const addr = item.address;
  const venueCandidate = extractVenueName(item);
  const streetLine = extractStreetLine(addr);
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
 * Busca estabelecimentos, restaurantes ou endereços via Nominatim OpenStreetMap (`format=json`),
 * priorizando resultados próximos à coordenada atual com `viewbox`.
 * Falhas de rede retornam `[]` silenciosamente para nunca bloquear a criação da memória.
 */
export async function searchPlaces(query: string, options: SearchPlacesOptions = {}): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    limit: '5',
    'accept-language': 'pt-BR',
    q: trimmed,
  });

  if (options.proximity && Number.isFinite(options.proximity.lat) && Number.isFinite(options.proximity.lng)) {
    const delta = 0.28; // ~30 km ao redor da posição atual como preferência regional
    const left = Math.max(-180, options.proximity.lng - delta).toFixed(4);
    const top = Math.min(90, options.proximity.lat + delta).toFixed(4);
    const right = Math.min(180, options.proximity.lng + delta).toFixed(4);
    const bottom = Math.max(-90, options.proximity.lat - delta).toFixed(4);
    params.set('viewbox', `${left},${top},${right},${bottom}`);
    params.set('bounded', '0');
  }

  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: options.signal,
    });

    if (!response.ok) {
      return [];
    }

    const raw: unknown = await response.json();
    if (!Array.isArray(raw)) {
      return [];
    }

    const places: GeocodedPlace[] = [];
    for (const entry of raw as NominatimItem[]) {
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
  } catch {
    return [];
  }
}

/**
 * Geocodificação reversa sob demanda via Nominatim OpenStreetMap (`format=json`),
 * sugerindo o nome do restaurante, estabelecimento ou rua para `placeName`.
 * Falhas de rede são tratadas silenciosamente retornando `null`.
 */
export async function reverseGeocodePlace(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return null;
  }

  const params = new URLSearchParams({
    format: 'json',
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
    zoom: '18',
    addressdetails: '1',
    'accept-language': 'pt-BR',
  });

  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });

    if (!response.ok) {
      return null;
    }

    const item = (await response.json()) as NominatimItem | null;
    if (!item || typeof item !== 'object') {
      return null;
    }

    const addr = item.address;
    const venue = extractVenueName(item);
    const streetLine = extractStreetLine(addr);
    const district = addr?.neighbourhood?.trim() || addr?.suburb?.trim() || '';
    const city = addr?.city?.trim() || addr?.town?.trim() || addr?.municipality?.trim() || '';

    if (venue) {
      const context = district && district !== venue ? district : city && city !== venue ? city : '';
      return (context ? `${venue} — ${context}` : venue).slice(0, 255);
    }

    if (streetLine) {
      const context = district || city;
      return (context ? `${streetLine} — ${context}` : streetLine).slice(0, 255);
    }

    const fallback = item.display_name?.split(',').slice(0, 2).join(',').trim();
    return fallback ? fallback.slice(0, 255) : null;
  } catch {
    return null;
  }
}
