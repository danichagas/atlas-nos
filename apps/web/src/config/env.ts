/** Configuração do front-end lida das variáveis VITE_* (com padrões seguros para dev local). */
export const env = {
  apiUrl: (import.meta.env.VITE_API_URL?.trim() || 'http://localhost:3000/api').replace(/\/+$/, ''),
  mediaPublicUrl: (
    import.meta.env.VITE_MEDIA_PUBLIC_URL?.trim() || 'http://localhost:9000/atlas-media/thumbnails'
  ).replace(/\/+$/, ''),
  cartoApiKey: (import.meta.env.VITE_CARTO_API_KEY ?? '').trim(),
} as const;
