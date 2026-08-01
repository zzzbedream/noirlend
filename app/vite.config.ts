import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // En Vercel se sirve bajo /app (NL_BASE=/app/); en local queda en la raíz.
  base: process.env['NL_BASE'] ?? '/',
  plugins: [react()],
  server: {
    // COOP/COEP habilitan SharedArrayBuffer ⇒ proving multihilo en el worker.
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    fs: {
      // El artefacto del circuito vive fuera de app/ (circuits/.../target).
      allow: ['..'],
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  optimizeDeps: {
    // Los WASM de bb.js/noir no toleran el pre-bundling de esbuild.
    exclude: ['@aztec/bb.js', '@noir-lang/noir_js', '@noir-lang/noirc_abi', '@noir-lang/acvm_js'],
  },
  build: {
    target: 'es2022',
  },
  worker: {
    format: 'es',
  },
});
