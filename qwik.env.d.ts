// This file can be used to add references for global types like `vite/client`.

// Add global `vite/client` types. For more info, see: https://vitejs.dev/guide/features#client-types
/// <reference types="vite/client" />

/** This build of the site: its UTC date and commit (vite.config.ts). */
declare const __SITE_BUILD__: { date: string; commit: string };
