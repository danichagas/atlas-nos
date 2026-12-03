import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarHeart, Camera, Check, Copy, Loader2, Trash2, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserAvatar } from '../../components/UserAvatar.tsx';
import { ApiError, apiRequest, uploadFileToPresignedUrl } from '../../lib/api.ts';
import { isoToDateInputValue } from '../../lib/geo.ts';
import type { AllowedMediaMimeType, CoupleMeResponse, PresignedUrlResponse, UserProfile } from '../../types/api.ts';
import { useAuth } from '../auth/auth-context.ts';

const ALLOWED_TYPES: readonly AllowedMediaMimeType[] = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB

interface ProfileModalProps {
  isOpen: boolean;
  couple?: CoupleMeResponse;
  onClose: () => void;
  onProfileUpdated?: () => void;
}

type DangerAction = 'delete-couple' | 'delete-account' | null;

export function ProfileModal({ isOpen, couple, onClose, onProfileUpdated }: ProfileModalProps) {
  const { user, refreshUser, logout } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [draftUserName, setDraftUserName] = useState<string | null>(null);
  const [savingUserName, setSavingUserName] = useState(false);
  const [savedUserBadge, setSavedUserBadge] = useState(false);

  const [draftNickname, setDraftNickname] = useState<string | null>(null);
  const [savingNickname, setSavingNickname] = useState(false);
  const [savedNicknameBadge, setSavedNicknameBadge] = useState(false);

  const [draftCoupleName, setDraftCoupleName] = useState<string | null>(null);
  const [savingCoupleName, setSavingCoupleName] = useState(false);
  const [savedCoupleBadge, setSavedCoupleBadge] = useState(false);

  const [draftAnniversaryDate, setDraftAnniversaryDate] = useState<string | null>(null);
  const [savingAnniversary, setSavingAnniversary] = useState(false);
  const [savedAnniversaryBadge, setSavedAnniversaryBadge] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [dangerConfirm, setDangerConfirm] = useState<DangerAction>(null);
  const [executingDanger, setExecutingDanger] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !executingDanger) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, executingDanger, onClose]);

  if (!isOpen || !user) return null;

  const currentNickname = user.nickname ?? '';
  const userNameValue = draftUserName ?? user.name;
  const nicknameValue = draftNickname ?? currentNickname;
  const coupleNameValue = draftCoupleName ?? couple?.name ?? '';
  const currentAnniversaryInput = isoToDateInputValue(couple?.anniversaryDate);
  const anniversaryValue = draftAnniversaryDate ?? currentAnniversaryInput;
  const trimmedUserName = userNameValue.trim().replace(/\s+/g, ' ');
  const trimmedNickname = nicknameValue.trim().replace(/\s+/g, ' ');
  const trimmedCoupleName = coupleNameValue.trim().replace(/\s+/g, ' ');

  const canSaveUserName = trimmedUserName.length >= 2 && trimmedUserName.length <= 60 && trimmedUserName !== user.name;
  const isNicknameValid = trimmedNickname.length === 0 || (trimmedNickname.length >= 2 && trimmedNickname.length <= 60);
  const canSaveNickname = isNicknameValid && trimmedNickname !== currentNickname;
  const canSaveCoupleName =
    Boolean(couple) &&
    trimmedCoupleName.length >= 2 &&
    trimmedCoupleName.length <= 80 &&
    trimmedCoupleName !== couple?.name;
  const canSaveAnniversary = Boolean(couple) && anniversaryValue !== currentAnniversaryInput;

  async function syncUserAndCoupleQueries() {
    await refreshUser();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] }),
      queryClient.invalidateQueries({ queryKey: ['couples', 'me'] }),
      queryClient.invalidateQueries({ queryKey: ['memories'] }),
    ]);
    onProfileUpdated?.();
  }

  async function handleSaveUserName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSaveUserName) return;

    setError(null);
    setSavingUserName(true);
    try {
      await apiRequest<UserProfile>('/auth/me', {
        method: 'PATCH',
        body: { name: trimmedUserName },
      });
      await syncUserAndCoupleQueries();
      setDraftUserName(null);
      setSavedUserBadge(true);
      window.setTimeout(() => setSavedUserBadge(false), 2000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar seu nome de usuário.');
    } finally {
      setSavingUserName(false);
    }
  }

  async function saveUserNickname(nextNickname: string | null) {
    setError(null);
    setSavingNickname(true);
    try {
      await apiRequest<UserProfile>('/auth/me', {
        method: 'PATCH',
        body: { nickname: nextNickname },
      });
      await syncUserAndCoupleQueries();
      setDraftNickname(null);
      setSavedNicknameBadge(true);
      window.setTimeout(() => setSavedNicknameBadge(false), 2000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar seu apelido.');
    } finally {
      setSavingNickname(false);
    }
  }

  async function handleSaveNickname(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSaveNickname) return;
    await saveUserNickname(trimmedNickname.length > 0 ? trimmedNickname : null);
  }

  async function handleSaveCoupleName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!couple || !canSaveCoupleName) return;

    setError(null);
    setSavingCoupleName(true);
    try {
      const updatedCouple = await apiRequest<CoupleMeResponse>('/couples/me', {
        method: 'PATCH',
        body: { name: trimmedCoupleName },
      });
      queryClient.setQueryData<CoupleMeResponse>(['couples', 'me'], updatedCouple);
      setDraftCoupleName(null);
      onProfileUpdated?.();
      setSavedCoupleBadge(true);
      window.setTimeout(() => setSavedCoupleBadge(false), 2000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o nome do casal.');
    } finally {
      setSavingCoupleName(false);
    }
  }

  async function saveCoupleAnniversary(nextValue: string | null) {
    if (!couple) return;
    setError(null);
    setSavingAnniversary(true);
    try {
      const updatedCouple = await apiRequest<CoupleMeResponse>('/couples/me', {
        method: 'PATCH',
        body: { anniversaryDate: nextValue },
      });
      queryClient.setQueryData<CoupleMeResponse>(['couples', 'me'], updatedCouple);
      setDraftAnniversaryDate(null);
      onProfileUpdated?.();
      setSavedAnniversaryBadge(true);
      window.setTimeout(() => setSavedAnniversaryBadge(false), 2000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar a data do casal.');
    } finally {
      setSavingAnniversary(false);
    }
  }

  async function handleSaveAnniversary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!couple || !canSaveAnniversary) return;
    await saveCoupleAnniversary(anniversaryValue.trim() ? anniversaryValue.trim() : null);
  }

  async function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!ALLOWED_TYPES.includes(file.type as AllowedMediaMimeType)) {
      setError('Escolha uma foto em JPEG, PNG ou WebP.');
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setError('A foto de perfil deve ter no máximo 5 MB.');
      return;
    }

    setError(null);
    setUploading(true);
    setUploadProgress(0);

    try {
      const presigned = await apiRequest<PresignedUrlResponse>('/auth/me/avatar/presigned-url', {
        method: 'POST',
        body: {
          filename: file.name,
          mimeType: file.type as AllowedMediaMimeType,
          fileSize: file.size,
        },
      });

      await uploadFileToPresignedUrl(presigned.uploadUrl, file, (percent) => {
        setUploadProgress(percent);
      });

      await apiRequest<UserProfile>('/auth/me/avatar', {
        method: 'PATCH',
        body: { fileKey: presigned.fileKey },
      });

      await syncUserAndCoupleQueries();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Não foi possível atualizar sua foto de perfil.',
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  }

  async function handleRemoveAvatar() {
    setError(null);
    setRemovingAvatar(true);
    try {
      await apiRequest<UserProfile>('/auth/me/avatar', { method: 'DELETE' });
      await syncUserAndCoupleQueries();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a foto.');
    } finally {
      setRemovingAvatar(false);
    }
  }

  async function handleCopyInvite() {
    if (!couple?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(couple.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  }

  async function handleConfirmDeleteCouple() {
    setError(null);
    setExecutingDanger(true);
    try {
      await apiRequest<{ deleted: boolean }>('/couples/me', { method: 'DELETE' });
      queryClient.removeQueries({ queryKey: ['couples'] });
      queryClient.removeQueries({ queryKey: ['memories'] });
      await refreshUser();
      setDangerConfirm(null);
      onClose();
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível encerrar o Atlas do casal.');
    } finally {
      setExecutingDanger(false);
    }
  }

  async function handleConfirmDeleteAccount() {
    setError(null);
    setExecutingDanger(true);
    try {
      await apiRequest<{ deleted: boolean }>('/auth/me', { method: 'DELETE' });
      setDangerConfirm(null);
      onClose();
      logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir sua conta.');
      setExecutingDanger(false);
    }
  }

  const busyMedia = uploading || removingAvatar || executingDanger;
  const waitingPartner = couple ? couple.members.length < 2 : false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={() => {
        if (!executingDanger) onClose();
      }}
      className="fixed inset-0 z-[1080] flex items-center justify-center bg-black/75 px-4 py-5 backdrop-blur-xs"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="atlas-glass animate-vault-reveal flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-6 py-4">
          <h2 id="profile-modal-title" className="font-serif text-2xl font-medium text-zinc-100">
            Configurações do Perfil e Casal
          </h2>
          <button
            type="button"
            disabled={executingDanger}
            onClick={onClose}
            aria-label="Fechar configurações"
            className="flex size-8 cursor-pointer items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950/70 text-zinc-400 transition hover:text-zinc-100 disabled:cursor-not-allowed"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* 1. Seu Perfil (Foto + Nome de Usuário + Apelido) */}
          <section className="space-y-3.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 p-4">
            <div className="flex items-center gap-4">
              <UserAvatar
                name={user.nickname?.trim() || user.name}
                title={
                  user.nickname?.trim() && user.nickname.trim() !== user.name
                    ? `${user.nickname.trim()} (${user.name})`
                    : user.name
                }
                avatarUrl={user.avatarUrl}
                size="xl"
              />

              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-zinc-100">{user.nickname?.trim() || user.name}</p>
                {user.nickname?.trim() && user.nickname.trim() !== user.name && (
                  <p className="truncate text-xs text-zinc-300">{user.name}</p>
                )}
                <p className="truncate text-xs text-zinc-400">{user.email}</p>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-300 ${
                      busyMedia ? 'pointer-events-none opacity-60' : ''
                    }`}
                  >
                    {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />}
                    <span>{user.avatarUrl ? 'Trocar foto' : 'Enviar foto'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busyMedia}
                      onChange={(e) => void handleAvatarSelect(e)}
                      className="sr-only"
                    />
                  </label>

                  {user.avatarUrl && (
                    <button
                      type="button"
                      disabled={busyMedia}
                      onClick={() => void handleRemoveAvatar()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {removingAvatar ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      Remover
                    </button>
                  )}
                </div>
              </div>
            </div>

            {uploadProgress !== null && (
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5">
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                  <span>Enviando e ajustando retrato…</span>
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

            <form onSubmit={(e) => void handleSaveUserName(e)} className="border-t border-zinc-800/80 pt-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="settings-user-name" className="text-xs font-medium text-zinc-300">
                  Nome de usuário
                </label>
                {savedUserBadge && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                    <Check className="size-3" />
                    Salvo
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="settings-user-name"
                  type="text"
                  minLength={2}
                  maxLength={60}
                  placeholder="Ex: Daniel Chagas"
                  value={userNameValue}
                  onChange={(e) => setDraftUserName(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!canSaveUserName || savingUserName || executingDanger}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {savingUserName && <Loader2 className="size-3.5 animate-spin" />}
                  Salvar
                </button>
              </div>
            </form>

            <form onSubmit={(e) => void handleSaveNickname(e)} className="border-t border-zinc-800/80 pt-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="settings-user-nickname" className="text-xs font-medium text-zinc-300">
                  Como seu amor te chama (apelido)
                </label>
                <div className="flex items-center gap-2">
                  {currentNickname && !savingNickname && (
                    <button
                      type="button"
                      disabled={executingDanger}
                      onClick={() => void saveUserNickname(null)}
                      className="cursor-pointer text-[11px] text-zinc-500 transition hover:text-rose-300"
                    >
                      Limpar
                    </button>
                  )}
                  {savedNicknameBadge && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                      <Check className="size-3" />
                      Salvo
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="settings-user-nickname"
                  type="text"
                  maxLength={60}
                  placeholder="Ex: Amor, Vida, Dani..."
                  value={nicknameValue}
                  onChange={(e) => setDraftNickname(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!canSaveNickname || savingNickname || executingDanger}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {savingNickname && <Loader2 className="size-3.5 animate-spin" />}
                  Salvar
                </button>
              </div>
            </form>
          </section>

          {/* 2. Configurações do Casal / Atlas */}
          {couple && (
            <section className="space-y-3.5 rounded-2xl border border-zinc-800/90 bg-zinc-950/75 p-4">
              <form onSubmit={(e) => void handleSaveCoupleName(e)}>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="settings-couple-name" className="text-xs font-medium text-zinc-300">
                    Nome do Atlas / Casal
                  </label>
                  {savedCoupleBadge && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                      <Check className="size-3" />
                      Salvo
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-couple-name"
                    type="text"
                    minLength={2}
                    maxLength={80}
                    value={coupleNameValue}
                    onChange={(e) => setDraftCoupleName(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!canSaveCoupleName || savingCoupleName || executingDanger}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {savingCoupleName && <Loader2 className="size-3.5 animate-spin" />}
                    Salvar
                  </button>
                </div>
              </form>

              <form onSubmit={(e) => void handleSaveAnniversary(e)} className="border-t border-zinc-800/80 pt-3.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="settings-couple-anniversary"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                  >
                    <CalendarHeart className="size-3.5 text-rose-400" />
                    Juntos desde
                  </label>
                  <div className="flex items-center gap-2">
                    {currentAnniversaryInput && !savingAnniversary && (
                      <button
                        type="button"
                        disabled={executingDanger}
                        onClick={() => void saveCoupleAnniversary(null)}
                        className="cursor-pointer text-[11px] text-zinc-500 transition hover:text-rose-300"
                      >
                        Limpar
                      </button>
                    )}
                    {savedAnniversaryBadge && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400">
                        <Check className="size-3" />
                        Salvo
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-couple-anniversary"
                    type="date"
                    value={anniversaryValue}
                    onChange={(e) => setDraftAnniversaryDate(e.target.value)}
                    className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-sm text-zinc-100 focus:border-zinc-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!canSaveAnniversary || savingAnniversary || executingDanger}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {savingAnniversary && <Loader2 className="size-3.5 animate-spin" />}
                    Salvar
                  </button>
                </div>
              </form>

              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                  waitingPartner ? 'border-amber-400/35 bg-amber-400/[0.08]' : 'border-zinc-800/90 bg-zinc-900/60'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-200">
                    {waitingPartner ? 'Aguardando seu amor entrar' : 'Código de convite do Atlas'}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {waitingPartner
                      ? 'Compartilhe este código para conectar as duas contas.'
                      : 'Casal completo (2 de 2 membros conectados).'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyInvite()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs font-medium text-zinc-100 transition hover:border-zinc-500 hover:bg-zinc-900"
                >
                  {copiedCode ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  {copiedCode ? 'Copiado' : couple.inviteCode}
                </button>
              </div>

              <div className="space-y-2 pt-1">
                <span className="block text-[11px] font-medium text-zinc-400">Membros conectados</span>
                {couple.members.map((member) => {
                  const isSelf = member.id === user.id;
                  const liveAvatar = isSelf ? user.avatarUrl : member.avatarUrl;
                  const liveName = isSelf ? user.name : member.name;
                  const liveNickname = (isSelf ? user.nickname : member.nickname)?.trim() || null;
                  const primaryDisplay = liveNickname || liveName;
                  const hasDistinctNickname = Boolean(liveNickname && liveNickname !== liveName);
                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/45 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <UserAvatar
                          name={primaryDisplay}
                          title={hasDistinctNickname ? `${primaryDisplay} (${liveName})` : liveName}
                          avatarUrl={liveAvatar}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-zinc-100">
                            {primaryDisplay} {isSelf && <span className="text-zinc-500">(você)</span>}
                          </p>
                          <p className="truncate text-[11px] text-zinc-500">
                            {hasDistinctNickname ? (
                              <>
                                <span className="text-zinc-400">{liveName}</span>
                                {' · '}
                                {member.email}
                              </>
                            ) : (
                              member.email
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
            >
              {error}
            </div>
          )}

          {/* 3. Zona de Perigo (Confirmação em dois passos) */}
          <section className="space-y-3 rounded-2xl border border-rose-500/20 bg-rose-500/[0.04] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-rose-300">
              <AlertTriangle className="size-3.5 shrink-0 text-rose-400" />
              <span>Zona de Perigo</span>
            </div>

            {couple && (
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-zinc-200">Encerrar nosso Atlas (Excluir perfil do casal)</p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Apaga memórias, cápsulas e fotos do casal, mantendo suas contas individuais.
                    </p>
                  </div>
                  {dangerConfirm !== 'delete-couple' && (
                    <button
                      type="button"
                      disabled={executingDanger}
                      onClick={() => setDangerConfirm('delete-couple')}
                      className="shrink-0 cursor-pointer rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed"
                    >
                      Encerrar Atlas
                    </button>
                  )}
                </div>

                {dangerConfirm === 'delete-couple' && (
                  <div className="mt-3 space-y-2.5 border-t border-rose-500/25 pt-3">
                    <p className="text-[11px] leading-relaxed text-rose-200">
                      Tem certeza absoluta? Todas as memórias, cápsulas do tempo e fotografias do casal serão apagadas
                      permanentemente e não poderão ser recuperadas.
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={executingDanger}
                        onClick={() => setDangerConfirm(null)}
                        className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={executingDanger}
                        onClick={() => void handleConfirmDeleteCouple()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {executingDanger && <Loader2 className="size-3.5 animate-spin" />}
                        Confirmar exclusão do Atlas
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-zinc-200">Excluir minha conta permanentemente</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Remove seu acesso pessoal definitivamente deste dispositivo e do servidor.
                  </p>
                </div>
                {dangerConfirm !== 'delete-account' && (
                  <button
                    type="button"
                    disabled={executingDanger}
                    onClick={() => setDangerConfirm('delete-account')}
                    className="shrink-0 cursor-pointer rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed"
                  >
                    Excluir conta
                  </button>
                )}
              </div>

              {dangerConfirm === 'delete-account' && (
                <div className="mt-3 space-y-2.5 border-t border-rose-500/25 pt-3">
                  <p className="text-[11px] leading-relaxed text-rose-200">
                    {couple && couple.members.length > 1
                      ? 'Sua conta será excluída permanentemente. O Atlas e as memórias continuarão preservados para o seu amor.'
                      : 'Sua conta pessoal (e qualquer Atlas em que você seja o único membro) será excluída permanentemente.'}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={executingDanger}
                      onClick={() => setDangerConfirm(null)}
                      className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={executingDanger}
                      onClick={() => void handleConfirmDeleteAccount()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {executingDanger && <Loader2 className="size-3.5 animate-spin" />}
                      Sim, excluir minha conta
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
