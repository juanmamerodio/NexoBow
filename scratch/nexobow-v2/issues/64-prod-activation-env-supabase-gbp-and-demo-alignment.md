# 64: Preflight de Producción (`.env`, Cloudflare Credentials, Supabase, GBP) & Alineación de Demos

**What to build:** Generar e inyectar únicamente las 2 claves locales de costo `$0` (`UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY`) en `.env` local (no versionado); construir un preflight reutilizable (`scripts/check-prod-readiness.mjs`) que audite con enmascaramiento total separando **Core Gate 0** (`CLOUDFLARE_*`, `NEXOBOW_ROOT_DOMAIN`, `SERPER_API_KEY`, `PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_OWNER_EMAIL`, `UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`) de **Activación Progresiva / Opcional** (`ZOHO_SMTP_*`, `RESEND_*`, `PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_GOOGLE_SITE_VERIFICATION`, `ELEVENLABS_*`); crear un wizard interactivo bash (`scripts/wizard-prod-setup.sh`) para los pasos humanos (carga de credenciales en Cloudflare Pages, verificación/aplicación de `20261121000000_active_clients_and_autonomous_events.sql` en Supabase `henpyuwguwvflhgbxmvn` y cierre de `docs/google-business-profile-checklist.md` sin depender de reconectar `gsheets`/`gcalendar`); crear la ficha `clients/demo-nutricionista.md`, compilar `sites/demo-nutricionista/` hacia `dist-previews/demo-nutricionista/` y unificar `web/src/config.ts` (`demoLiveUrl` y Template `01` → `https://preview.nexobow.site/demo-nutricionista/`, paleta real `Obsidian Authority` v2.0.0 `["#f6f6f4", "#111111", "#f7f788"]`, retirando referencias muertas a `demo-nutri-sofia.pages.dev`).

**Blocked by:** 63: Mejora Continua en Supabase & Purga TTL Legal 7d (secuencia P0 Gate 0; desbloquea envío futuro Zoho/Resend, baja HMAC, `/api/v1/autonomous/ingest` y cierra drift de catálogo).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Crear
- `scripts/check-prod-readiness.mjs` (auditor no-destructivo de `.env` y catálogo con clasificación Core Gate 0 vs Activación Progresiva, códigos de salida `0`/`1`/`2` y cero exposición de credenciales)
- `scripts/wizard-prod-setup.sh` (wizard interactivo humano para Cloudflare Pages secrets, migración SQL en Supabase y checklist GBP/Search Console)
- `clients/demo-nutricionista.md` (ficha demo oficial para compilar `sites/demo-nutricionista/` hacia `https://preview.nexobow.site/demo-nutricionista/`)
- `tests/prod-readiness.test.mjs` (suite TDD offline con `env` y `probe` inyectables verificando enmascaramiento y catálogo)

### Modificar
- `.env` *(local no versionado: cargar `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY` generados criptográficamente a costo `$0`)*
- `web/src/config.ts` (unificar `demoLiveUrl` y `templateCatalog[0].demoUrl` a `https://preview.nexobow.site/demo-nutricionista/`, actualizar `palette` de `Obsidian Authority` a `["#f6f6f4", "#111111", "#f7f788"]`, y retirar referencias muertas a `demo-nutri-sofia.pages.dev`)
- `package.json` (registrar `"check:prod": "node scripts/check-prod-readiness.mjs"`)
- `docs/google-business-profile-checklist.md` (documentar el cierre guiado por wizard de Search Console y GBP tras verificación humana)

## Seams Under Test (`/tdd`)

- **Seam `Production Readiness & Catalog Integrity Seam` (`tests/prod-readiness.test.mjs` + `tests/web-redesign.test.mjs`):**
  - *Qué atrapa:* Clasificación Core Gate 0 vs Activación Progresiva y detección exacta de variables faltantes sin exponer claves privadas en stdout/JSON; existencia de los 9 `demo-*` activos bajo `https://preview.nexobow.site/demo-{rubro}/` incluyendo `demo-nutricionista`; coherencia de paletas v2.0.0 en `web/src/config.ts` y retiro de `demo-nutri-sofia.pages.dev`.
  - *Qué omite:* Ejecución real de `wrangler pages secret list` y verificación manual de Google Business Profile en la cuenta Google del fundador.

## Acceptance Criteria

- [ ] **[RED]** Escribir `tests/prod-readiness.test.mjs` validando `evaluateProdReadiness(env)` (Core vs Opcional + enmascaramiento) y la consistencia de demos en `web/src/config.ts`; confirmar fallo inicial.
- [ ] **[GREEN]** Generar `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY` (`$0`) en `.env` local; implementar `scripts/check-prod-readiness.mjs` (`--strict`, `--json`, `--dry-run`) y `scripts/wizard-prod-setup.sh`.
- [ ] **[GREEN]** Crear `clients/demo-nutricionista.md`, compilar `sites/demo-nutricionista/` hacia `dist-previews/demo-nutricionista/` y actualizar `web/src/config.ts`.
- [ ] **[VERIFY]** Ejecutar `node --test tests/prod-readiness.test.mjs tests/web-redesign.test.mjs`, `node scripts/check-prod-readiness.mjs --dry-run` y `node scripts/audit-site.mjs web`.

## Comando de Validación Exacto

```bash
node --test tests/prod-readiness.test.mjs tests/web-redesign.test.mjs && node scripts/check-prod-readiness.mjs --dry-run && node scripts/audit-site.mjs web
```
