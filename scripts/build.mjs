import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist/assets', { recursive: true, force: true });
await mkdir('dist/assets', { recursive: true });
await cp('frontend', 'dist/assets', { recursive: true });
