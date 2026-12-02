export type BasemapStyle = 'google-dark' | 'google-standard' | 'google-hybrid' | 'nocturne' | 'streets';

export const BASEMAP_OPTIONS: ReadonlyArray<{ id: BasemapStyle; label: string; hint: string }> = [
  { id: 'google-dark', label: 'Google Escuro', hint: 'Google Maps completo em modo noturno' },
  { id: 'google-standard', label: 'Google Padrão', hint: 'Google Maps clássico colorido' },
  { id: 'google-hybrid', label: 'Google Satélite', hint: 'Satélite + ruas e lugares do Google' },
  { id: 'nocturne', label: 'Nocturne', hint: 'Cartografia minimalista escura' },
  { id: 'streets', label: 'Ruas', hint: 'OpenStreetMap calibrado escuro' },
];

const BASEMAP_STORAGE_KEY = 'atlas_basemap_style';

export function getSavedBasemapStyle(): BasemapStyle {
  try {
    const raw = window.localStorage.getItem(BASEMAP_STORAGE_KEY);
    if (raw && BASEMAP_OPTIONS.some((opt) => opt.id === raw)) {
      return raw as BasemapStyle;
    }
  } catch {
    // Fallback seguro caso localStorage esteja indisponível
  }
  return 'google-dark';
}

export function saveBasemapStyle(style: BasemapStyle): void {
  try {
    window.localStorage.setItem(BASEMAP_STORAGE_KEY, style);
  } catch {
    // Ignora falha silenciosamente em modo privado restrito
  }
}
