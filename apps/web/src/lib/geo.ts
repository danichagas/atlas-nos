const EARTH_RADIUS_METERS = 6_371_008.8;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Distância geodésica aproximada em metros (Haversine) para feedback visual imediato no cliente. */
export function calculateDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

function toDms(value: number, positiveHemisphere: string, negativeHemisphere: string): string {
  const hemisphere = value >= 0 ? positiveHemisphere : negativeHemisphere;
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = Math.round((minutesFloat - minutes) * 60);
  const safeSeconds = seconds === 60 ? 59 : seconds;
  return `${degrees}°${String(minutes).padStart(2, '0')}'${String(safeSeconds).padStart(2, '0')}"${hemisphere}`;
}

export function formatDmsCoordinates(lat: number, lng: number): string {
  return `${toDms(lat, 'N', 'S')}  ${toDms(lng, 'E', 'W')}`;
}

export interface CountdownParts {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function getCountdownParts(targetIso: string, nowMs = Date.now()): CountdownParts {
  const diff = new Date(targetIso).getTime() - nowMs;
  if (diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { expired: false, days, hours, minutes, seconds };
}

export function formatLongDate(iso: string | undefined | null): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

export function formatDateTimeShort(iso: string | undefined | null): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function extractCalendarParts(iso: string): { year: number; month: number; day: number } | null {
  const trimmed = iso.trim();
  if (!trimmed) return null;

  const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})(?:$|T00:00:00)/.exec(trimmed);
  if (isoPrefix) {
    return {
      year: Number(isoPrefix[1]),
      month: Number(isoPrefix[2]) - 1,
      day: Number(isoPrefix[3]),
    };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    year: parsed.getFullYear(),
    month: parsed.getMonth(),
    day: parsed.getDate(),
  };
}

export function isoToDateInputValue(iso: string | undefined | null): string {
  if (!iso) return '';
  const parts = extractCalendarParts(iso);
  if (!parts) return '';
  const yyyy = String(parts.year).padStart(4, '0');
  const mm = String(parts.month + 1).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export interface TogetherDurationInfo {
  years: number;
  totalDays: number;
  yearsText: string;
  daysText: string;
  summary: string;
}

export function formatTogetherDuration(
  anniversaryIso: string | undefined | null,
  now = new Date(),
): TogetherDurationInfo | null {
  if (!anniversaryIso) return null;
  const start = extractCalendarParts(anniversaryIso);
  if (!start) return null;

  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth();
  const nowDay = now.getDate();

  const startUtc = Date.UTC(start.year, start.month, start.day);
  const todayUtc = Date.UTC(nowYear, nowMonth, nowDay);
  const totalDays = Math.max(0, Math.floor((todayUtc - startUtc) / 86_400_000));

  let years = nowYear - start.year;
  if (nowMonth < start.month || (nowMonth === start.month && nowDay < start.day)) {
    years -= 1;
  }
  years = Math.max(0, years);

  const yearsText = years === 0 ? 'menos de 1 ano' : years === 1 ? '1 ano' : `${years} anos`;
  const daysText = `${totalDays} ${totalDays === 1 ? 'dia juntos' : 'dias juntos'}`;

  return {
    years,
    totalDays,
    yearsText,
    daysText,
    summary: `${yearsText} • ${daysText}`,
  };
}
