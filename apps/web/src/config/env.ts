/** Configuração do front-end lida das variáveis VITE_* (com padrões de dev). */
export const env = {
  apiUrl: (import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api').replace(/\/+$/, ''),
  mediaPublicUrl: (import.meta.env.VITE_MEDIA_PUBLIC_URL ?? 'http://localhost:9000/atlas-media/thumbnails').replace(
    /\/+$/,
    '',
  ),
  cartoApiKey: (import.meta.env.VITE_CARTO_API_KEY ?? '').trim(),
} as const;
