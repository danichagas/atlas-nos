import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // A porta é fixa porque o CORS da API e do MinIO libera exatamente
    // http://localhost:5173. Se estiver ocupada, o Vite falha em vez de trocar.
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
