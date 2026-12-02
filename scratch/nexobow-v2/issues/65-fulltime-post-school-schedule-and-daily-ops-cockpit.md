# 65: Modo Continuo Post-Escuela en `/admin/calendar` & Metas Operativas en Cockpit

**What to build:** Adaptar `/admin/calendar` y el Cockpit Diario (`/admin`) al nuevo ritmo continuo del fundador tras finalizar la escuela: agregar `FULLTIME_GROWTH_PRESET` (`08:30–19:30` L–V, `0` solapamientos: `08:30–09:00` Arranque/Cockpit, `09:00–11:00` Prospección Maps + Zoho/WA, `11:00–12:30` Hot-Leads & Consultorías, `14:00–17:00` Entregas 72h & Deep Work, `17:15–18:30` AlayNow Mar/Jue y Seguimiento TTL 48h/Cierre Lun/Mié/Vie, `18:30–19:30` Gym & Personal) y `seedSchedulePreset(presetId, customClient)` idempotente en `web/src/lib/schedule.ts` preservando total retrocompatibilidad con `SCHOOL_AND_PROSPECTING_PRESET` y `seedSchoolAndProspectingSchedule`, añadir selector de preset en `ScheduleView.tsx` y sumar un bloque compacto de 3 metas diarias operativas fijas (`10 leads nuevos/día`, `0 Hot-Leads sin seguimiento`, `0 entregas 72h en alerta (<24h)`) en `web/src/lib/cockpit.ts` y `CockpitView.tsx` calculadas 100% desde Supabase real bajo Verdad Única `{ data, isOffline }`.

**Blocked by:** 67: Aceleración de Suite TDD (`<60s`), Helpers Compartidos & CI Guardrails (secuencia acelerada `#63 → #64 → #67 → #65`).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Modificar
- `web/src/lib/schedule.ts` (exportar `FULLTIME_GROWTH_PRESET`, mapa de presets y `seedSchedulePreset(presetId, customClient)` conservando `SCHOOL_AND_PROSPECTING_PRESET` y `seedSchoolAndProspectingSchedule`)
- `web/src/components/admin/views/ScheduleView.tsx` (selector limpio de rutina: *"Modo Continuo Full-Time"* vs *"Escuela + Prospección"* con carga idempotente)
- `web/src/lib/cockpit.ts` y `web/src/components/admin/views/CockpitView.tsx` (panel compacto de metas operativas diarias calculadas desde datos reales sin inventar cifras offline)
- `tests/admin-schedule.test.mjs` y `tests/admin-cockpit.test.mjs` (pruebas TDD del nuevo preset sin solapamientos y del calculador de metas diarias)

## Seams Under Test (`/tdd`)

- **Seam `Full-Time Schedule Preset & Daily Ops Goals Seam` (`tests/admin-schedule.test.mjs` + `tests/admin-cockpit.test.mjs`):**
  - *Qué atrapa:* Ausencia de solapamientos horarios en `FULLTIME_GROWTH_PRESET` (Lunes a Viernes), preservación intacta de `SCHOOL_AND_PROSPECTING_PRESET`, inserción idempotente vía `seedSchedulePreset`, y cálculo determinista de cumplimiento diario en `cockpit.ts` con `{ data, isOffline }`.
  - *Qué omite:* Sincronización bidireccional OAuth con Google Calendar mientras el plugin `gcalendar` permanezca desconectado.

## Acceptance Criteria

- [ ] **[RED]** Ampliar `tests/admin-schedule.test.mjs` y `tests/admin-cockpit.test.mjs` con casos para `FULLTIME_GROWTH_PRESET`, `seedSchedulePreset` y metas diarias del Cockpit; confirmar fallo previo.
- [ ] **[GREEN]** Implementar `FULLTIME_GROWTH_PRESET` (0 solapamientos horarios, bloques L–V) y `seedSchedulePreset` en `web/src/lib/schedule.ts` + selector en `ScheduleView.tsx`.
- [ ] **[GREEN]** Integrar el indicador de metas diarias operativas en `web/src/lib/cockpit.ts` y `CockpitView.tsx` respetando Verdad Única (`0` datos fantasma online).
- [ ] **[VERIFY]** Ejecutar `node --test tests/admin-schedule.test.mjs tests/admin-cockpit.test.mjs tests/admin-cockpit-e2e.test.mjs` y `node scripts/audit-site.mjs web`.

## Comando de Validación Exacto

```bash
node --test tests/admin-schedule.test.mjs tests/admin-cockpit.test.mjs tests/admin-cockpit-e2e.test.mjs && node scripts/audit-site.mjs web
```
