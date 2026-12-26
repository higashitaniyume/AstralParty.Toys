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
    plugins: [
      react({
        babel: {
          plugins: ['babel-plugin-react-compiler'],
        },
      }),
    ],
    base: './',
    css: {
      modules: {
        localsConvention: 'camelCase',
      },
    },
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
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            const norm = id.replace(/\\/g, '/');
            if (
              norm.includes('/react/') ||
              norm.includes('/react-dom/') ||
              norm.includes('/scheduler/') ||
              norm.includes('/zustand/')
            ) {
              return 'react';
            }
            if (
              norm.includes('/recharts/') ||
              norm.includes('/d3-') ||
              norm.includes('/victory-vendor/')
            ) {
              return 'charts';
            }
            if (
              norm.includes('/react-markdown/') ||
              norm.includes('/remark-') ||
              norm.includes('/rehype-') ||
              norm.includes('/lowlight/') ||
              norm.includes('/highlight.js/') ||
              norm.includes('/micromark') ||
              norm.includes('/mdast-') ||
              norm.includes('/hast-') ||
              norm.includes('/unist-')
            ) {
              return 'markdown';
            }
            if (norm.includes('/lucide-react/')) {
              return 'icons';
            }
            return undefined;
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
