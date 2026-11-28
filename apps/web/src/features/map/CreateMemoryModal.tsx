import { Crosshair, ImagePlus, Loader2, Lock, Sparkles, Trash2, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import type {
  AllowedMediaMimeType,
  CreateMemoryPayload,
  MemoryItem,
  MemoryType,
  PresignedUrlResponse,
} from '../../types/api.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const RADIUS_PRESETS = [50, 150, 300, 1000] as const;

interface CreateMemoryModalProps {
  isOpen: boolean;
  initialCoords: { lat: number; lng: number };
  onClose: () => void;
  onRequestPickOnMap: () => void;
  onCreated: (created: MemoryItem) => void;
}

function todayIsoDate(): string {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 10);
}

export function CreateMemoryModal({
  isOpen,
  initialCoords,
  onClose,
  onRequestPickOnMap,
  onCreated,
}: CreateMemoryModalProps) {
  const [type, setType] = useState<MemoryType>('MEMORY');
  const [title, setTitle] = useState('');
  const [placeName, setPlaceName] = useState('');
  const [memoryDate, setMemoryDate] = useState(todayIsoDate);
  const [content, setContent] = useState('');
  const [lat, setLat] = useState(() => initialCoords.lat.toFixed(6));
  const [lng, setLng] = useState(() => initialCoords.lng.toFixed(6));

  const [unlockAtLocal, setUnlockAtLocal] = useState('');
  const [unlockRadius, setUnlockRadius] = useState<string>('150');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isOpen) return null;

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type as AllowedMediaMimeType)) {
      setError('Escolha uma imagem nos formatos JPEG, PNG ou WebP.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError(null);
  }

  function clearSelectedFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setUploadProgress(null);
  }

  function resetForm() {
    setTitle('');
    setPlaceName('');
    setContent('');
    setMemoryDate(todayIsoDate());
    setUnlockAtLocal('');
    setUnlockRadius('150');
    clearSelectedFile();
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      setError('Latitude inválida (deve estar entre -90 e 90).');
      return;
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      setError('Longitude inválida (deve estar entre -180 e 180).');
      return;
    }

    const parsedRadius = unlockRadius.trim() !== '' ? Number(unlockRadius) : undefined;
    if (type === 'CAPSULE') {
      if (!unlockAtLocal && (parsedRadius === undefined || !Number.isFinite(parsedRadius) || parsedRadius < 1)) {
        setError('Defina uma data futura, um raio em metros ou ambos para trancar a cápsula.');
        return;
      }
    }

    setSubmitting(true);

    try {
      let uploadedMedia: CreateMemoryPayload['media'] = undefined;

      if (selectedFile) {
        setUploadProgress(0);
        const presigned = await apiRequest<PresignedUrlResponse>('/media/presigned-url', {
          method: 'POST',
          body: {
            filename: selectedFile.name,
            mimeType: selectedFile.type as AllowedMediaMimeType,
          },
        });

        await uploadFileToPresignedUrl(presigned.uploadUrl, selectedFile, (percent) => {
          setUploadProgress(percent);
        });

        uploadedMedia = [
          {
            fileKey: presigned.fileKey,
            mimeType: selectedFile.type as AllowedMediaMimeType,
          },
        ];
      }

      const payload: CreateMemoryPayload = {
        title: title.trim(),
        content: content.trim(),
        type,
        lat: parsedLat,
        lng: parsedLng,
        memoryDate: new Date(`${memoryDate}T12:00:00`).toISOString(),
        ...(placeName.trim() ? { placeName: placeName.trim() } : {}),
        ...(uploadedMedia ? { media: uploadedMedia } : {}),
      };

      if (type === 'CAPSULE') {
        if (unlockAtLocal) {
          payload.unlockAt = new Date(unlockAtLocal).toISOString();
        }
        if (parsedRadius !== undefined && Number.isInteger(parsedRadius) && parsedRadius >= 1) {
          payload.unlockRadiusMeters = parsedRadius;
        }
      }

      const created = await apiRequest<MemoryItem>('/memories', {
        method: 'POST',
        body: payload,
      });

      resetForm();
      onCreated(created);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Erro ao salvar lembrança.',
      );
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-memory-title"
      className="fixed inset-0 z-[1050] flex items-center justify-center bg-black/70 px-4 py-6 backdrop-blur-xs"
    >
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/95 shadow-2xl backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <h2 id="create-memory-title" className="font-serif text-2xl font-medium text-zinc-100">
            Guardar neste ponto
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela"
            className="flex size-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Alternância Memória vs Cápsula */}
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 p-1">
            <button
              type="button"
              onClick={() => setType('MEMORY')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'MEMORY'
                  ? 'bg-rose-400/15 text-rose-300 ring-1 ring-rose-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="size-3.5" />
              Memória
            </button>
            <button
              type="button"
              onClick={() => setType('CAPSULE')}
              className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium transition ${
                type === 'CAPSULE'
                  ? 'bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/40'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Lock className="size-3.5" />
              Cápsula do Tempo
            </button>
          </div>

          <div>
            <label htmlFor="mem-title" className="mb-1 block text-xs font-medium text-zinc-300">
              Título
            </label>
            <input
              id="mem-title"
              type="text"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === 'CAPSULE' ? 'Ex.: Leia quando voltarmos aqui' : 'Ex.: Aquele café na chuva'}
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mem-date" className="mb-1 block text-xs font-medium text-zinc-300">
                Data do momento
              </label>
              <input
                id="mem-date"
                type="date"
                required
                value={memoryDate}
                onChange={(e) => setMemoryDate(e.target.value)}
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 focus:border-zinc-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="mem-place" className="mb-1 block text-xs font-medium text-zinc-300">
                Nome do lugar <span className="text-zinc-500">(opcional)</span>
              </label>
              <input
                id="mem-place"
                type="text"
                maxLength={255}
                value={placeName}
                onChange={(e) => setPlaceName(e.target.value)}
                placeholder="Ex.: Mirante Dona Marta"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Coordenadas + botão escolher no mapa */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-zinc-400">Coordenadas no mapa</span>
              <button
                type="button"
                onClick={onRequestPickOnMap}
                className="inline-flex items-center gap-1 font-medium text-rose-300 hover:text-rose-200"
              >
                <Crosshair className="size-3.5" />
                Escolher clicando no mapa
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="any"
                aria-label="Latitude"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:outline-none"
              />
              <input
                type="number"
                step="any"
                aria-label="Longitude"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:outline-none"
              />
            </div>
          </div>

          {/* Regras da Cápsula do Tempo */}
          {type === 'CAPSULE' && (
            <div className="space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.05] p-3.5">
              <p className="text-xs font-medium text-amber-200">Condições de abertura do cofre</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cap-unlock-at" className="mb-1 block text-[11px] text-zinc-400">
                    Liberar a partir da data
                  </label>
                  <input
                    id="cap-unlock-at"
                    type="datetime-local"
                    value={unlockAtLocal}
                    onChange={(e) => setUnlockAtLocal(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="cap-radius" className="mb-1 block text-[11px] text-zinc-400">
                    Raio presencial (metros)
                  </label>
                  <input
                    id="cap-radius"
                    type="number"
                    min={1}
                    max={100000}
                    step={1}
                    value={unlockRadius}
                    onChange={(e) => setUnlockRadius(e.target.value)}
                    placeholder="Ex.: 150"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-xs text-zinc-100 focus:border-amber-400/60 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {RADIUS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setUnlockRadius(String(preset))}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition ${
                      unlockRadius === String(preset)
                        ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                        : 'border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {preset} m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setUnlockRadius('')}
                  className="rounded-md border border-zinc-800 bg-zinc-950/70 px-2 py-0.5 text-[11px] text-zinc-500 hover:text-zinc-300"
                >
                  Sem raio
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="mem-content" className="mb-1 block text-xs font-medium text-zinc-300">
              {type === 'CAPSULE' ? 'Carta secreta' : 'O que aconteceu aqui'}
            </label>
            <textarea
              id="mem-content"
              required
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                type === 'CAPSULE'
                  ? 'Escreva o que só poderá ser lido quando o cofre se abrir…'
                  : 'Registre os detalhes que vocês nunca querem esquecer…'
              }
              className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/80 px-3.5 py-2.5 font-serif text-base text-zinc-100 placeholder:font-sans placeholder:text-sm placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
            />
          </div>

          {/* Upload de fotografia + barra de progresso MinIO */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-zinc-300">
              Fotografia <span className="text-zinc-500">(JPEG, PNG ou WebP)</span>
            </span>

            {previewUrl && selectedFile ? (
              <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                <img src={previewUrl} alt="Pré-visualização" className="h-40 w-full object-cover" />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearSelectedFile}
                  className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950/85 px-2.5 py-1 text-xs text-zinc-200 backdrop-blur-md hover:bg-zinc-900"
                >
                  <Trash2 className="size-3.5 text-rose-400" />
                  Remover
                </button>

                {uploadProgress !== null && (
                  <div className="border-t border-zinc-800 bg-zinc-950/95 px-3 py-2">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                      <span>Enviando diretamente ao cofre de mídia…</span>
                      <span className="font-mono">{uploadProgress}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className="h-full rounded-full bg-rose-400 transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 px-4 py-4 text-xs text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-200">
                <ImagePlus className="size-4 text-zinc-400" />
                <span>Selecionar fotografia do dispositivo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl border border-zinc-800 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-zinc-950 transition disabled:opacity-60 ${
                type === 'CAPSULE'
                  ? 'bg-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.25)] hover:bg-amber-300'
                  : 'bg-rose-400 shadow-[0_0_20px_rgba(251,113,133,0.25)] hover:bg-rose-300'
              }`}
            >
              {submitting && <Loader2 className="size-3.5 animate-spin" />}
              {type === 'CAPSULE' ? 'Selar Cápsula no Mapa' : 'Salvar Memória'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
