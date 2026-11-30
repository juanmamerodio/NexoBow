# 63: Mejora Continua en Supabase (`continuous-improvement` & `lead-lifecycle`) y Purga TTL Legal 7d

**What to build:** Migrar la fuente operativa de `scripts/continuous-improvement.mjs` y `scripts/lead-lifecycle.mjs` desde el fallback legacy en Google Sheets hacia **Supabase real** (`public.leads`, `public.active_clients`, `public.autonomous_events`, más `metadata.email_outreach` y `metadata.telemetry` registrados por `/api/ping`), haciendo que `defaultLeadStore` priorice `createSupabaseLeadStore` con cliente real `@supabase/supabase-js` cuando existan `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. Además, ejecutar la higiene legal real sobre los **29 leads vencidos** (`expires_at: 2026-11-18`, +12 días sin actividad) en `/clients/` y `/sites/` / `dist-previews/`, y normalizar el `lead_status: "Sin contactar"` (`#14–#23`) al enum canónico `1. Prospecto Identificado`.

**Blocked by:** None (can start immediately; cierra brecha de Mejora Continua e higiene Ley 25.326 detectada en auditoría 2026-11-30).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Crear
- `tests/continuous-improvement-supabase.test.mjs` (suite TDD sobre el seam `LeadStore` / `computeContinuousImprovementReport` + purga TTL sin red real)

### Modificar
- `scripts/sheets-sync.mjs` (`createSupabaseLeadStore` con adaptador HTTP/Supabase real cuando hay `PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, y selección automática en `defaultLeadStore` sin requerir flag manual si hay credenciales)
- `scripts/continuous-improvement.mjs` (reporte de embudo completo por vertical y `Cubeta A/B`: enviados Zoho, aperturas `/api/ping`, cambios en `ThemeSwitcher`, respuestas WhatsApp, consultorías, promociones a `active_clients` y recomendaciones concretas de pitch/nicho)
- `scripts/lead-lifecycle.mjs` (evaluación y purga/renovación sincronizada contra Supabase `public.leads` además de archivos locales `/clients/`, `/sites/`, `/assets/`, `/dist-previews/`)
- `clients/14-*.md` .. `clients/23-*.md` (normalización de `lead_status` y aplicación de política TTL de 7 días tras auditoría)

## Seams Under Test (`/tdd`)

- **Seam `Supabase Continuous Improvement & TTL Seam` (`tests/continuous-improvement-supabase.test.mjs` + `tests/lead-lifecycle.test.mjs`):**
  - *Qué atrapa:* Selección automática de Supabase en `defaultLeadStore` cuando existen credenciales; cálculo exacto de métricas por nicho y `Cubeta A/B` desde `leads` + `metadata.telemetry` + `active_clients` + `autonomous_events`; normalización de `"Sin contactar"` a `"1. Prospecto Identificado"`; y clasificación/purga determinista de leads con `>= 7` días de inactividad protegiendo `demo-*` y `_ficha-template.md`.
  - *Qué omite:* Latencia y estado real de filas en el proyecto Supabase remoto hasta ejecutar el comando con `.env` productivo.

## Acceptance Criteria

- [ ] **[RED]** Escribir pruebas en `tests/continuous-improvement-supabase.test.mjs` demostrando que `continuous-improvement.mjs` procesa `leads` + `metadata.telemetry` + `active_clients` + `Cubeta A/B` y que `lead-lifecycle.mjs` evalúa y purga leads vencidos desde Supabase; confirmar fallo antes de implementar.
- [ ] **[GREEN]** Conectar `defaultLeadStore` con cliente `@supabase/supabase-js` real cuando `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` están presentes (manteniendo fallback ordenado a Sheets/InMemory).
- [ ] **[GREEN]** Actualizar `scripts/continuous-improvement.mjs` y `scripts/lead-lifecycle.mjs` para emitir reporte accionable en consola/JSON y ejecutar la higiene TTL de los 29 leads vencidos (`2026-11-18`) previo respaldo o confirmación en `/admin/crm`.
- [ ] **[VERIFY]** Correr `node --test tests/continuous-improvement-supabase.test.mjs tests/lead-lifecycle.test.mjs tests/supabase-lead-store.test.mjs`, `node scripts/lead-lifecycle.mjs --dry-run` y `npm run continuous-improvement`.

## Comando de Validación Exacto

```bash
node --test tests/continuous-improvement-supabase.test.mjs tests/lead-lifecycle.test.mjs tests/supabase-lead-store.test.mjs && node scripts/lead-lifecycle.mjs --dry-run && npm run continuous-improvement
```
