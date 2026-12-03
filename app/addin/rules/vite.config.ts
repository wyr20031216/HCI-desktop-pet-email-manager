import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: { entry: 'index.ts', formats: ['es'], fileName: 'mailpet-rules', cssFileName: 'mailpet-rules' },
  },
});
