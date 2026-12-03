import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig(({ mode }) => {
  // debug-disk mode builds directly into the C# Debug output directory so HybridWindow's
  // AllowDiskWebRoot picks up the React rewrite without touching src/AstralParty.Toys/WebUI yet.
  const isDebugDisk = mode === 'debug-disk';
  const envOutDir = process.env.WEBUI_OUTDIR?.trim();
  const outDir = envOutDir
    ? path.resolve(envOutDir)
    : isDebugDisk
      ? path.resolve(__dirname, '../src/AstralParty.Toys/bin/Debug/net8.0-windows/WebUI')
      : path.resolve(__dirname, '../src/AstralParty.Toys/WebUI');

  return {
    plugins: [react()],
    base: './',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    ...(isDebugDisk
      ? {
          define: {
            'process.env.NODE_ENV': JSON.stringify('development'),
          },
          esbuild: {
            jsxDev: true,
          },
        }
      : {}),
    build: {
      outDir,
      emptyOutDir: true,
      target: 'esnext',
      minify: isDebugDisk ? false : 'esbuild',
      cssMinify: !isDebugDisk,
      sourcemap: isDebugDisk,
      assetsInlineLimit: 0,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'zustand'],
            markdown: ['react-markdown', 'remark-gfm', 'rehype-highlight'],
            charts: ['recharts'],
          },
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
  };
});
