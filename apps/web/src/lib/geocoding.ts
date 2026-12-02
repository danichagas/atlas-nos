import { calculateDistanceMeters } from './geo.ts';

export interface GeocodedPlace {
  id: string;
  primaryName: string;
  secondaryText: string;
  lat: number;
  lng: number;
  /** Distância em metros até o ponto de referência da busca (null quando não há referência). */
  distanceMeters: number | null;
}

export interface GeoReference {
  lat: number;
  lng: number;
}

export interface RegionContext {
  city: string;
  state: string;
  stateCode: string | null;
}

export interface SearchPlacesOptions {
  signal?: AbortSignal;
  reference?: GeoReference | null;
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
  country_code?: string;
  'ISO3166-2-lvl4'?: string;
}

interface NominatimItem {
  place_id?: number | string;
  osm_type?: string;
  osm_id?: number | string;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  address?: NominatimAddress;
}

interface PhotonProperties {
  osm_id?: number | string;
  osm_type?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  district?: string;
  locality?: string;
  city?: string;
  county?: string;
  state?: string;
  countrycode?: string;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: PhotonProperties;
}

/** Candidato interno antes da deduplicação/ordenação. */
interface PlaceCandidate {
  osmKey: string | null;
  name: string;
  district: string;
  street: string;
  city: string;
  stateCode: string;
  lat: number;
  lng: number;
}

const NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';
const PHOTON_BASE_URL = 'https://photon.komoot.io/api/';

const LOCAL_VIEWBOX_RADIUS_KM = 35;
const LOCAL_REGION_RADIUS_METERS = 30_000;
const MIN_LOCAL_RESULTS = 3;
const FAR_RESULT_CUTOFF_METERS = 300_000;
const MAX_RESULTS = 8;
const DUPLICATE_PROXIMITY_METERS = 60;

const BRAZIL_STATE_CODES: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isValidCoordinate(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function resolveStateCode(stateName: string | undefined, isoCode?: string): string {
  if (isoCode && /^BR-[A-Z]{2}$/.test(isoCode)) {
    return isoCode.slice(3);
  }
  if (!stateName) return '';
  return BRAZIL_STATE_CODES[normalizeText(stateName)] ?? stateName.trim();
}

function normalizeOsmType(osmType: string | undefined): string {
  if (!osmType) return '';
  return osmType.trim().charAt(0).toUpperCase();
}

function buildViewbox(reference: GeoReference, radiusKm: number): string {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.2, Math.cos((reference.lat * Math.PI) / 180)));
  const left = Math.max(-180, reference.lng - lngDelta).toFixed(5);
  const top = Math.min(90, reference.lat + latDelta).toFixed(5);
  const right = Math.min(180, reference.lng + lngDelta).toFixed(5);
  const bottom = Math.max(-90, reference.lat - latDelta).toFixed(5);
  return `${left},${top},${right},${bottom}`;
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

/** Formata a distância de forma legível (ex.: `850 m`, `3,4 km`, `128 km`). */
export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) {
    return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  }
  const km = meters / 1000;
  const fractionDigits = km < 100 ? 1 : 0;
  return `${km.toLocaleString('pt-BR', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })} km`;
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    // Falhas de rede/aborto são silenciosas: o usuário continua podendo digitar o local manualmente.
    return null;
  }
}

// ---------------------------------------------------------------------------
// Contexto regional (cidade + UF) com cache em memória por área (~1 km)
// ---------------------------------------------------------------------------

const regionContextCache = new Map<string, Promise<RegionContext | null>>();
const resolvedRegionMap = new Map<string, RegionContext>();

function buildRegionKey(lat: number, lng: number): string {
  return `${lat.toFixed(2)}:${lng.toFixed(2)}`;
}

function extractRegionFromAddress(addr?: NominatimAddress): RegionContext | null {
  if (!addr) return null;
  const city = addr.city?.trim() || addr.town?.trim() || addr.municipality?.trim() || addr.village?.trim() || '';
  const state = addr.state?.trim() || '';
  if (!city && !state) return null;

  const stateCode = resolveStateCode(state, addr['ISO3166-2-lvl4']);
  return { city, state, stateCode: stateCode || null };
}

function cacheResolvedRegion(lat: number, lng: number, context: RegionContext): void {
  const key = buildRegionKey(lat, lng);
  resolvedRegionMap.set(key, context);
  regionContextCache.set(key, Promise.resolve(context));
}

async function fetchRegionContext(reference: GeoReference): Promise<RegionContext | null> {
  const params = new URLSearchParams({
    format: 'json',
    lat: reference.lat.toFixed(5),
    lon: reference.lng.toFixed(5),
    zoom: '10',
    addressdetails: '1',
    'accept-language': 'pt-BR',
  });

  const raw = (await fetchJson(`${NOMINATIM_BASE_URL}/reverse?${params.toString()}`)) as NominatimItem | null;
  const context = extractRegionFromAddress(raw?.address);
  if (context) {
    resolvedRegionMap.set(buildRegionKey(reference.lat, reference.lng), context);
  }
  return context;
}

/**
 * Obtém (e mantém em cache) a cidade e o estado do ponto de referência.
 * Chaves arredondadas em 2 casas decimais evitam novas consultas a cada pequeno deslocamento.
 */
export function getRegionContext(reference: GeoReference): Promise<RegionContext | null> {
  if (!isValidCoordinate(reference.lat, reference.lng)) {
    return Promise.resolve(null);
  }

  const key = buildRegionKey(reference.lat, reference.lng);
  const cached = regionContextCache.get(key);
  if (cached) return cached;

  const pending = fetchRegionContext(reference).then((context) => {
    if (!context) {
      regionContextCache.delete(key);
    }
    return context;
  });
  regionContextCache.set(key, pending);
  return pending;
}

// ---------------------------------------------------------------------------
// Fontes de busca
// ---------------------------------------------------------------------------

async function searchPhoton(query: string, reference: GeoReference, signal?: AbortSignal): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({
    q: query,
    lat: reference.lat.toFixed(5),
    lon: reference.lng.toFixed(5),
    limit: '10',
    location_bias_scale: '0.8',
  });

  const raw = (await fetchJson(`${PHOTON_BASE_URL}?${params.toString()}`, signal)) as {
    features?: PhotonFeature[];
  } | null;
  if (!raw || !Array.isArray(raw.features)) return [];

  const candidates: PlaceCandidate[] = [];
  for (const feature of raw.features) {
    const props = feature.properties;
    const coordinates = feature.geometry?.coordinates;
    if (!props || !coordinates || props.countrycode?.toUpperCase() !== 'BR') continue;

    const [lng, lat] = coordinates;
    if (!isValidCoordinate(lat, lng)) continue;

    const street = props.street?.trim()
      ? props.housenumber
        ? `${props.street.trim()}, ${props.housenumber}`
        : props.street.trim()
      : '';
    const name = props.name?.trim() || street;
    if (!name) continue;

    candidates.push({
      osmKey:
        props.osm_id !== undefined && props.osm_type ? `${normalizeOsmType(props.osm_type)}${props.osm_id}` : null,
      name,
      district: props.district?.trim() || props.locality?.trim() || '',
      street: name === street ? '' : street,
      city: props.city?.trim() || props.county?.trim() || '',
      stateCode: resolveStateCode(props.state),
      lat,
      lng,
    });
  }
  return candidates;
}

async function searchNominatim(
  query: string,
  options: { signal?: AbortSignal; viewbox?: string | null; bounded?: boolean },
): Promise<PlaceCandidate[]> {
  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    limit: '10',
    countrycodes: 'br',
    'accept-language': 'pt-BR',
    q: query,
  });
  if (options.viewbox) {
    params.set('viewbox', options.viewbox);
    params.set('bounded', options.bounded ? '1' : '0');
  }

  const raw = await fetchJson(`${NOMINATIM_BASE_URL}/search?${params.toString()}`, options.signal);
  if (!Array.isArray(raw)) return [];

  const candidates: PlaceCandidate[] = [];
  for (const entry of raw as NominatimItem[]) {
    const lat = Number(entry.lat);
    const lng = Number(entry.lon);
    if (!isValidCoordinate(lat, lng)) continue;

    const addr = entry.address;
    const venue = extractVenueName(entry);
    const streetLine = extractStreetLine(addr);
    const name = venue || streetLine || entry.display_name?.split(',')[0]?.trim() || '';
    if (!name) continue;

    candidates.push({
      osmKey:
        entry.osm_id !== undefined && entry.osm_type ? `${normalizeOsmType(entry.osm_type)}${entry.osm_id}` : null,
      name,
      district: addr?.neighbourhood?.trim() || addr?.suburb?.trim() || addr?.city_district?.trim() || '',
      street: name === streetLine ? '' : streetLine,
      city: addr?.city?.trim() || addr?.town?.trim() || addr?.village?.trim() || addr?.municipality?.trim() || '',
      stateCode: resolveStateCode(addr?.state, addr?.['ISO3166-2-lvl4']),
      lat,
      lng,
    });
  }
  return candidates;
}

function dedupeCandidates(candidates: PlaceCandidate[]): PlaceCandidate[] {
  const seenOsmKeys = new Set<string>();
  const unique: PlaceCandidate[] = [];

  for (const candidate of candidates) {
    if (candidate.osmKey) {
      if (seenOsmKeys.has(candidate.osmKey)) continue;
      seenOsmKeys.add(candidate.osmKey);
    }

    const normalizedName = normalizeText(candidate.name);
    const isNearDuplicate = unique.some(
      (existing) =>
        normalizeText(existing.name) === normalizedName &&
        calculateDistanceMeters(existing.lat, existing.lng, candidate.lat, candidate.lng) <= DUPLICATE_PROXIMITY_METERS,
    );
    if (isNearDuplicate) continue;

    unique.push(candidate);
  }
  return unique;
}

function buildSecondaryText(candidate: PlaceCandidate): string {
  const neighbourhood = candidate.district || candidate.street;
  const cityWithState = candidate.city
    ? candidate.stateCode
      ? `${candidate.city} - ${candidate.stateCode}`
      : candidate.city
    : candidate.stateCode;

  return [neighbourhood, cityWithState].filter((part) => part && part !== candidate.name).join(' / ');
}

/**
 * Busca local-first de restaurantes, estabelecimentos e endereços no Brasil:
 * 1. Photon (viés geográfico real em torno do ponto de referência) + Nominatim restrito a ~35 km (`bounded=1`).
 * 2. Se houver menos de 3 resultados locais, busca complementar "{consulta}, {cidade}, {UF}" sem `bounded`.
 * 3. Remove duplicatas e ordena pela distância Haversine até o ponto de referência.
 * Falhas de rede retornam `[]` silenciosamente.
 */
export async function searchPlaces(query: string, options: SearchPlacesOptions = {}): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const { signal } = options;
  const reference =
    options.reference && isValidCoordinate(options.reference.lat, options.reference.lng) ? options.reference : null;

  const [photonResults, boundedResults] = await Promise.all([
    reference ? searchPhoton(trimmed, reference, signal) : Promise.resolve([]),
    searchNominatim(trimmed, {
      signal,
      viewbox: reference ? buildViewbox(reference, LOCAL_VIEWBOX_RADIUS_KM) : null,
      bounded: Boolean(reference),
    }),
  ]);
  if (signal?.aborted) return [];

  let candidates = dedupeCandidates([...photonResults, ...boundedResults]);
  let resolvedRegion: RegionContext | null = reference
    ? (resolvedRegionMap.get(buildRegionKey(reference.lat, reference.lng)) ?? null)
    : null;

  const localCount = reference
    ? candidates.filter(
        (candidate) =>
          calculateDistanceMeters(reference.lat, reference.lng, candidate.lat, candidate.lng) <=
          LOCAL_VIEWBOX_RADIUS_KM * 1000,
      ).length
    : candidates.length;

  if (localCount < MIN_LOCAL_RESULTS) {
    if (reference && !resolvedRegion) {
      resolvedRegion = await getRegionContext(reference);
      if (signal?.aborted) return [];
    }

    const cityScopedQuery = resolvedRegion
      ? [trimmed, resolvedRegion.city, resolvedRegion.stateCode ?? resolvedRegion.state].filter(Boolean).join(', ')
      : trimmed;

    const fallbackResults = await searchNominatim(cityScopedQuery, {
      signal,
      viewbox: reference ? buildViewbox(reference, LOCAL_VIEWBOX_RADIUS_KM * 1.5) : null,
      bounded: false,
    });
    if (signal?.aborted) return [];

    candidates = dedupeCandidates([...candidates, ...fallbackResults]);
  }

  const normalizedRefCity = resolvedRegion?.city ? normalizeText(resolvedRegion.city) : '';

  const withDistance = candidates.map((candidate) => {
    const distanceMeters = reference
      ? calculateDistanceMeters(reference.lat, reference.lng, candidate.lat, candidate.lng)
      : null;
    const inLocalPriorityZone =
      (distanceMeters !== null && distanceMeters <= LOCAL_REGION_RADIUS_METERS) ||
      (normalizedRefCity !== '' && normalizeText(candidate.city) === normalizedRefCity);
    return {
      candidate,
      distanceMeters,
      inLocalPriorityZone,
    };
  });

  if (reference) {
    withDistance.sort((a, b) => {
      if (a.inLocalPriorityZone !== b.inLocalPriorityZone) {
        return a.inLocalPriorityZone ? -1 : 1;
      }
      return (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0);
    });
  }

  // Havendo resultados na região do usuário, descarta pontos muito distantes (outros estados).
  const hasRegionalResult = withDistance.some(
    (item) => item.distanceMeters !== null && item.distanceMeters <= LOCAL_REGION_RADIUS_METERS,
  );
  const filtered = hasRegionalResult
    ? withDistance.filter((item) => item.distanceMeters === null || item.distanceMeters <= FAR_RESULT_CUTOFF_METERS)
    : withDistance;

  return filtered.slice(0, MAX_RESULTS).map(({ candidate, distanceMeters }) => ({
    id: candidate.osmKey ?? `${candidate.lat.toFixed(6)}:${candidate.lng.toFixed(6)}`,
    primaryName: candidate.name.slice(0, 200),
    secondaryText: buildSecondaryText(candidate).slice(0, 240),
    lat: candidate.lat,
    lng: candidate.lng,
    distanceMeters,
  }));
}

/**
 * Geocodificação reversa sob demanda via Nominatim OpenStreetMap (`format=json`),
 * sugerindo o nome do restaurante, estabelecimento ou rua para `placeName`.
 * Falhas de rede são tratadas silenciosamente retornando `null`.
 */
export async function reverseGeocodePlace(lat: number, lng: number, signal?: AbortSignal): Promise<string | null> {
  if (!isValidCoordinate(lat, lng)) {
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

  const item = (await fetchJson(`${NOMINATIM_BASE_URL}/reverse?${params.toString()}`, signal)) as NominatimItem | null;
  if (!item || typeof item !== 'object') {
    return null;
  }

  const regionFromItem = extractRegionFromAddress(item.address);
  if (regionFromItem) {
    cacheResolvedRegion(lat, lng, regionFromItem);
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
}

/**
 * Busca rápida de cidades, municípios e bairros no Brasil (`BR`) usando Photon + Nominatim
 * com viés regional leve, permitindo navegar para qualquer cidade do país em PCs sem GPS.
 */
export async function searchCitiesAndDistricts(
  query: string,
  options: SearchPlacesOptions = {},
): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const { signal } = options;
  const reference =
    options.reference && isValidCoordinate(options.reference.lat, options.reference.lng) ? options.reference : null;

  const photonParams = new URLSearchParams({
    q: trimmed,
    limit: '10',
  });
  if (reference) {
    photonParams.set('lat', reference.lat.toFixed(4));
    photonParams.set('lon', reference.lng.toFixed(4));
    photonParams.set('location_bias_scale', '0.25');
  }

  const [photonRaw, nominatimItems] = await Promise.all([
    fetchJson(`${PHOTON_BASE_URL}?${photonParams.toString()}`, signal) as Promise<{
      features?: PhotonFeature[];
    } | null>,
    searchNominatim(trimmed, {
      signal,
      viewbox: reference ? buildViewbox(reference, 120) : null,
      bounded: false,
    }),
  ]);
  if (signal?.aborted) return [];

  const photonCandidates: PlaceCandidate[] = [];
  if (photonRaw && Array.isArray(photonRaw.features)) {
    for (const feature of photonRaw.features) {
      const props = feature.properties;
      const coordinates = feature.geometry?.coordinates;
      if (!props || !coordinates || props.countrycode?.toUpperCase() !== 'BR') continue;

      const [lng, lat] = coordinates;
      if (!isValidCoordinate(lat, lng)) continue;

      const name = props.name?.trim() || props.city?.trim() || props.district?.trim() || '';
      if (!name) continue;

      photonCandidates.push({
        osmKey:
          props.osm_id !== undefined && props.osm_type ? `${normalizeOsmType(props.osm_type)}${props.osm_id}` : null,
        name,
        district: props.district?.trim() || props.locality?.trim() || '',
        street: '',
        city: props.city?.trim() || props.county?.trim() || '',
        stateCode: resolveStateCode(props.state),
        lat,
        lng,
      });
    }
  }

  const deduped = dedupeCandidates([...photonCandidates, ...nominatimItems]);

  return deduped.slice(0, 7).map((candidate) => ({
    id: candidate.osmKey ?? `${candidate.lat.toFixed(6)}:${candidate.lng.toFixed(6)}`,
    primaryName: candidate.name.slice(0, 200),
    secondaryText: buildSecondaryText(candidate).slice(0, 240),
    lat: candidate.lat,
    lng: candidate.lng,
    distanceMeters: reference
      ? calculateDistanceMeters(reference.lat, reference.lng, candidate.lat, candidate.lng)
      : null,
  }));
}
