import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import react from "@astrojs/react";

/**
 * Separa los vendors pesados del cockpit React en chunks aislados sin afectar rutas públicas 0-JS.
 */
function resolveAdminManualChunk(id) {
  const normalizedId = id.replace(/\\/g, "/");
  if (!normalizedId.includes("/node_modules/")) {
    return undefined;
  }
  if (
    normalizedId.includes("/node_modules/react/") ||
    normalizedId.includes("/node_modules/react-dom/") ||
    normalizedId.includes("/node_modules/scheduler/")
  ) {
    return "react-vendor";
  }
  if (normalizedId.includes("/node_modules/@supabase/")) {
    return "supabase-vendor";
  }
  return undefined;
}

export default defineConfig({
  site: "https://nexobow.site",
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: resolveAdminManualChunk,
        },
      },
    },
  },
});

