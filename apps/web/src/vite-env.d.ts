/// <reference types="vite/client" />

// Variáveis expostas ao front-end (precisam do prefixo VITE_).
// Documentadas em apps/web/.env.example.
interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_MEDIA_PUBLIC_URL?: string;
  readonly VITE_CARTO_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
