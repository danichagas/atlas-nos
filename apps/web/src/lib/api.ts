import { env } from '../config/env.ts';

const TOKEN_STORAGE_KEY = 'atlas-nos:access-token';
const COLD_START_THRESHOLD_MS = 3500;

let hasServerRespondedOnce = false;
let inFlightInitialRequests = 0;
let coldStartSlow = false;
let coldStartTimer: number | null = null;
const coldStartSubscribers = new Set<() => void>();

function setColdStartSlow(next: boolean): void {
  if (coldStartSlow === next) return;
  coldStartSlow = next;
  for (const listener of coldStartSubscribers) {
    listener();
  }
}

function trackInitialRequestStart(): void {
  if (hasServerRespondedOnce) return;
  inFlightInitialRequests += 1;
  if (coldStartTimer === null && typeof window !== 'undefined') {
    coldStartTimer = window.setTimeout(() => {
      coldStartTimer = null;
      if (!hasServerRespondedOnce && inFlightInitialRequests > 0) {
        setColdStartSlow(true);
      }
    }, COLD_START_THRESHOLD_MS);
  }
}

function trackInitialRequestEnd(receivedHttpResponse: boolean): void {
  if (receivedHttpResponse) {
    hasServerRespondedOnce = true;
    inFlightInitialRequests = 0;
    if (coldStartTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
      coldStartTimer = null;
    }
    setColdStartSlow(false);
    return;
  }

  inFlightInitialRequests = Math.max(0, inFlightInitialRequests - 1);
  if (inFlightInitialRequests === 0) {
    if (coldStartTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(coldStartTimer);
      coldStartTimer = null;
    }
    setColdStartSlow(false);
  }
}

export function subscribeColdStartStatus(listener: () => void): () => void {
  coldStartSubscribers.add(listener);
  return () => {
    coldStartSubscribers.delete(listener);
  };
}

export function getColdStartStatusSnapshot(): boolean {
  return coldStartSlow;
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ambientes privados com storage restrito seguem em memória.
  }
}

export interface ApiErrorDetails {
  statusCode?: number;
  message?: string | string[];
  reasons?: string[];
  remainingMeters?: number | null;
  distanceMeters?: number;
  unlockAt?: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: ApiErrorDetails;

  constructor(status: number, message: string, details: ApiErrorDetails = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  authenticated?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, authenticated = true } = options;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (authenticated) {
    const token = getStoredToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  trackInitialRequestStart();

  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}${normalizedPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    trackInitialRequestEnd(true);
  } catch (networkError) {
    trackInitialRequestEnd(false);
    throw networkError;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const details = (parsed && typeof parsed === 'object' ? parsed : {}) as ApiErrorDetails;
    const rawMsg = details.message;
    const message = Array.isArray(rawMsg)
      ? rawMsg.join('. ')
      : typeof rawMsg === 'string' && rawMsg.trim() !== ''
        ? rawMsg
        : `Não foi possível concluir a solicitação (código ${response.status}).`;

    throw new ApiError(response.status, message, details);
  }

  return parsed as T;
}

/**
 * Envia o arquivo diretamente para a Presigned PUT URL do MinIO com progresso real em bytes.
 */
export function uploadFileToPresignedUrl(
  uploadUrl: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.withCredentials = false;
    // Envia exclusivamente Content-Type para evitar falhas de preflight CORS no Cloudflare R2 / S3
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Falha ao enviar fotografia para o armazenamento (status ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Erro de rede ao enviar a fotografia para o armazenamento.'));
    };

    xhr.send(file);
  });
}
