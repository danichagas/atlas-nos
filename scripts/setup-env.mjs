#!/usr/bin/env node
// Cria os arquivos .env a partir dos .env.example (sem sobrescrever existentes).
// Executado automaticamente no `npm install` e antes de `npm run dev`.
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['.', 'apps/api', 'apps/web'];

for (const dir of targets) {
  const example = join(root, dir, '.env.example');
  const env = join(root, dir, '.env');
  if (existsSync(example) && !existsSync(env)) {
    copyFileSync(example, env);
    console.log(`[env:setup] criado ${relative(root, env)} a partir de .env.example`);
  }
}
