# 63: Mejora Continua en Supabase (`continuous-improvement` & `lead-lifecycle`) y Purga TTL Legal 7d

**What to build:** Migrar la fuente operativa de `scripts/continuous-improvement.mjs` y `scripts/lead-lifecycle.mjs` desde el fallback legacy en Google Sheets hacia **Supabase real** (`public.leads`, `public.active_clients`, `public.autonomous_events`, más `metadata.email_outreach` (`Cubeta A/B`) y `metadata.telemetry` registrados por `/api/ping`), haciendo que `defaultLeadStore` seleccione automáticamente `createSupabaseLeadStore` con cliente real `@supabase/supabase-js` cuando existan `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` (sin exigir flag manual ni depender de reconectar `gsheets`, manteniendo fallback degradado). Además, ejecutar la purga real de los **29 clones locales vencidos** (`expires_at: 2026-11-18`, `#9–#37`, +12 días sin actividad) en `/clients/`, `/sites/`, `/assets/` y `/dist-previews/` protegiendo `_ficha-template.md` y `demo-*`, conservando su registro en Supabase `public.leads` durante 90 días como `6. Descartado` (`Descartado (Expiró 7d)` según `/privacidad/#retencion`), normalizando `lead_status: "Sin contactar"` (`#14–#23`) a `1. Prospecto Identificado` en el parser y aislando las pruebas de migración respecto de fichas reales en disco.

**Blocked by:** None (can start immediately; cierra brecha de Mejora Continua e higiene Ley 25.326 detectada en auditoría 2026-11-30).

**Status:** done

## Archivos a Crear o Modificar

### Crear
- `tests/continuous-improvement-supabase.test.mjs` (suite TDD sobre el seam `LeadStore` / `computeSupabaseMetricsSummary` + purga TTL sin red real)

### Modificar
- `scripts/sheets-sync.mjs` (`createSupabaseLeadStore` con adaptador `@supabase/supabase-js` real cuando hay `PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, y selección automática en `defaultLeadStore` sin flag extra ni dependencia obligatoria de `gsheets`)
- `scripts/continuous-improvement.mjs` (reporte de embudo completo por vertical y `Cubeta A/B`: enviados Zoho, aperturas `/api/ping`, cambios en `ThemeSwitcher`, respuestas WhatsApp, consultorías, promociones a `active_clients`, `autonomous_events` y recomendaciones concretas de pitch/nicho en consola y JSON)
- `scripts/lead-lifecycle.mjs` (normalización de `"Sin contactar"` a `"1. Prospecto Identificado"`, evaluación y purga de clones locales vencidos conservando el registro 90d en Supabase `public.leads` como `6. Descartado` / `Descartado (Expiró 7d)`, protegiendo siempre `_ficha-template.md` y `demo-*`)
- `tests/supabase-lead-store.test.mjs` (aislar el test de `extractLeadsFromFiches` sobre un directorio temporal de fixtures sintéticos antes de purgar los 29 clones vencidos reales de `/clients/`)
- `clients/`, `sites/`, `assets/`, `dist-previews/` (purga real de los 29 clones `#9–#37` vencidos el `2026-11-18` tras verificar `--dry-run`)

## Seams Under Test (`/tdd`)

- **Seam `Supabase Continuous Improvement & TTL Seam` (`tests/continuous-improvement-supabase.test.mjs` + `tests/lead-lifecycle.test.mjs`):**
  - *Qué atrapa:* Selección automática de Supabase en `defaultLeadStore` cuando existen credenciales; cálculo exacto de métricas por nicho y `Cubeta A/B` desde `leads` + `metadata.telemetry` + `active_clients` + `autonomous_events`; normalización de `"Sin contactar"` a `"1. Prospecto Identificado"`; y clasificación/purga determinista de leads con `>= 7` días de inactividad protegiendo `demo-*` y `_ficha-template.md`.
  - *Qué omite:* Latencia y estado real de filas en el proyecto Supabase remoto hasta ejecutar el comando con `.env` productivo.

## Acceptance Criteria

- [x] **[RED]** Escribir pruebas en `tests/continuous-improvement-supabase.test.mjs` demostrando que `continuous-improvement.mjs` procesa `leads` + `metadata.telemetry` + `active_clients` + `Cubeta A/B` y que `lead-lifecycle.mjs` evalúa y purga clones vencidos desde Supabase; además aislar `extractLeadsFromFiches` en `tests/supabase-lead-store.test.mjs` sobre un fixture temporal antes de purgar `/clients/`.
- [x] **[GREEN]** Conectar `defaultLeadStore` con cliente `@supabase/supabase-js` real automáticamente cuando `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` están presentes (manteniendo fallback degradado sin exigir `gsheets`).
- [x] **[GREEN]** Actualizar `scripts/continuous-improvement.mjs` y `scripts/lead-lifecycle.mjs` para emitir reporte accionable en consola/JSON y ejecutar la purga real de los 29 clones locales vencidos (`2026-11-18`) conservando su historial 90d en Supabase como `6. Descartado` (`Descartado (Expiró 7d)`).
- [x] **[VERIFY]** Correr `node --test tests/continuous-improvement-supabase.test.mjs tests/lead-lifecycle.test.mjs tests/supabase-lead-store.test.mjs`, `node scripts/lead-lifecycle.mjs --dry-run` y `npm run continuous-improvement`.

## Comando de Validación Exacto

```bash
node --test tests/continuous-improvement-supabase.test.mjs tests/lead-lifecycle.test.mjs tests/supabase-lead-store.test.mjs && node scripts/lead-lifecycle.mjs --dry-run && npm run continuous-improvement
```
