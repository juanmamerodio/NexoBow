# 68: Code-Splitting en `/admin` (`React.lazy`) & Optimización de Bundle Vite

**What to build:** Eliminar la advertencia actual de Vite (`AdminApp.js 607.25 kB > 500 kB`, 2.114 módulos transformados) aplicando `React.lazy()` + `<Suspense>` en `web/src/components/admin/AdminApp.tsx` sobre las 8 vistas del cockpit (`CockpitView`, `CrmView`, `ClientsView`, `FinanceView`, `ScheduleView`, `VideosView`, `HabitsView`, `SettingsView`) —conservando esos identificadores exactos en `AdminApp.tsx` para mantener 100% retrocompatibilidad con los contratos de ruteo validados por `tests/admin-*.test.mjs`— y configurando `build.rollupOptions.output.manualChunks` en `web/astro.config.mjs` (separando `react-vendor` y `supabase-vendor`), manteniendo estrictamente **`0` bytes de JS de negocio** en toda la landing pública (`web/dist/index.html`, `/terminos/`, `/privacidad/`, `/solicitud-enviada/`, `/baja-email/`).

**Blocked by:** 67: Aceleración de Suite TDD (`<60s`), Helpers Compartidos & CI Guardrails (secuencia acelerada `#63 → #64 → #67 → #65 → #66 → #68`).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Modificar
- `web/src/components/admin/AdminApp.tsx` (imports dinámicos `React.lazy()` para las 8 vistas + fallback `<Suspense>` coherente con Soft-Obsidian `#040607` / `#BF40FA`)
- `web/astro.config.mjs` (configuración `vite.build.rollupOptions.output.manualChunks` para aislar `react`, `react-dom` y `@supabase/supabase-js`)
- `tests/admin-cockpit-e2e.test.mjs` (aserciones de ausencia de chunks individuales >500 kB y verificación intacta de `0 JS` en rutas públicas)

## Seams Under Test (`/tdd`)

- **Seam `Admin Lazy Bundle & Public 0-JS Isolation Seam` (`tests/admin-cockpit-e2e.test.mjs` + `scripts/audit-site.mjs`):**
  - *Qué atrapa:* Generación de chunks independientes en `web/dist/_astro/` por vista administrativa sin exceder 500 kB por chunk, preservación funcional del enrutamiento `/admin/*`, y garantía absoluta de `0 JS` de negocio en todas las rutas públicas.
  - *Qué omite:* Tiempos de renderizado en dispositivos móviles reales (se mide por tamaño de bundle estático y métricas de compilación).

## Acceptance Criteria

- [ ] **[RED]** Verificar en `npm --prefix web run build` el warning actual `>500 kB` (`AdminApp.*.js ~607 kB`) y añadir prueba de presupuesto de chunk en `tests/admin-cockpit-e2e.test.mjs`.
- [ ] **[GREEN]** Aplicar `React.lazy()` + `<Suspense>` en `AdminApp.tsx` y `manualChunks` en `web/astro.config.mjs`.
- [ ] **[VERIFY]** Confirmar `npm --prefix web run build` sin warnings de chunk `>500 kB`, `node --test tests/admin-cockpit-e2e.test.mjs tests/admin-auth-seam.test.mjs` 100% verde y `node scripts/audit-site.mjs web` aprobado.

## Comando de Validación Exacto

```bash
npm --prefix web run build && node --test tests/admin-cockpit-e2e.test.mjs tests/admin-auth-seam.test.mjs && node scripts/audit-site.mjs web
```
