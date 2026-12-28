import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { cardWindow } from './tools/play/cardWindow';

/** Makes `dist/` ready to be given away: no foreign song, binary files as JSON (read by src/core/files.ts). */
const forSharing = (): Plugin => ({
  name: 'for-sharing',
  apply: 'build',
  closeBundle() {
    const dist = resolve(__dirname, 'dist');
    for (const name of readdirSync(join(dist, 'audio'))) if (name.startsWith('music.')) rmSync(join(dist, 'audio', name));
    for (const name of readdirSync(join(dist, 'world')).filter((n) => n.endsWith('.bin'))) {
      const file = join(dist, 'world', name);
      writeFileSync(file.replace(/bin$/, 'json'), JSON.stringify(readFileSync(file).toString('base64')));
      rmSync(file);
    }
  },
});

export default defineConfig({
  // Relative paths: the build works from any address.
  base: './',
  // The profiles of the game windows change all the time; watching them would keep a processor core busy.
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/.play/**', '**/release/**', '**/dist/**', '**/music/**', '**/test-results/**'] } },
  build: { target: 'es2022' },
  plugins: [forSharing(), cardWindow()],
});
