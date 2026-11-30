# 64: Preflight de Producción (`.env`, Cloudflare Secrets, Supabase, GBP) & Alineación de Demos

**What to build:** Un script preflight reutilizable (`scripts/check-prod-readiness.mjs`, o guía interactiva `/wizard`) que valide sin filtrar secretos todas las variables productivas requeridas en `.env` y Cloudflare Pages (`ZOHO_SMTP_*`, `RESEND_API_KEY`, `UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`, `PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_GOOGLE_SITE_VERIFICATION`, `ELEVENLABS_API_KEY`), verifique el estado de la migración `20261121000000_active_clients_and_autonomous_events.sql` en Supabase `henpyuwguwvflhgbxmvn`, resuelva la reconexión de `supabase_mcp` y Google Workspace plugins (`gsheets`/`gcalendar`), cree la ficha `clients/demo-nutricionista.md`, unifique `web/src/config.ts` (`demoLiveUrl` y Template `01` → `https://preview.nexobow.site/demo-nutricionista/`, paleta real `Obsidian Authority` v2.0.0 `#f6f6f4`/`#111111`/`#f7f788`) y documente el cierre del checklist `docs/google-business-profile-checklist.md`.

**Blocked by:** None (can start immediately; desbloquea envío real de Zoho/Resend/baja HMAC y cierra drift de catálogo).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Crear
- `scripts/check-prod-readiness.mjs` (auditor no-destructivo de `.env` y conectividad verificable con códigos de salida `0`/`1`/`2` y sin imprimir valores secretos)
- `clients/demo-nutricionista.md` (ficha demo oficial para compilar `sites/demo-nutricionista/` hacia `https://preview.nexobow.site/demo-nutricionista/`)
- `tests/prod-readiness.test.mjs` (suite TDD offline con `env` y `probe` inyectables)

### Modificar
- `web/src/config.ts` (unificar `demoLiveUrl` y `templateCatalog[0].demoUrl` a `https://preview.nexobow.site/demo-nutricionista/`, actualizar `palette` de `Obsidian Authority` a `["#f6f6f4", "#111111", "#f7f788"]`, y retirar referencias muertas a `demo-nutri-sofia.pages.dev`)
- `package.json` (registrar `"check:prod": "node scripts/check-prod-readiness.mjs"`)
- `docs/google-business-profile-checklist.md` (registrar estado de Search Console y GBP tras verificación humana)

## Seams Under Test (`/tdd`)

- **Seam `Production Readiness & Catalog Integrity Seam` (`tests/prod-readiness.test.mjs` + `tests/web-redesign.test.mjs`):**
  - *Qué atrapa:* Detección exacta de variables críticas faltantes (`ZOHO_*`, `RESEND_API_KEY`, `UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`) sin exponer secretos en stdout; existencia de los 9 `demo-*` activos bajo `https://preview.nexobow.site/demo-{rubro}/`; coherencia de paletas v2.0.0 en `web/src/config.ts`.
  - *Qué omite:* Ejecución real de `wrangler pages secret list` y estado del perfil Google Business Profile en la cuenta Google del fundador.

## Acceptance Criteria

- [ ] **[RED]** Escribir `tests/prod-readiness.test.mjs` validando `evaluateProdReadiness(env)` y la consistencia de demos en `web/src/config.ts`; confirmar fallo inicial.
- [ ] **[GREEN]** Implementar `scripts/check-prod-readiness.mjs` (`--strict`, `--json`, `--dry-run`) con enmascaramiento total de credenciales y salida clara accionable.
- [ ] **[GREEN]** Crear `clients/demo-nutricionista.md`, compilar `sites/demo-nutricionista/` hacia `dist-previews/demo-nutricionista/` y actualizar `web/src/config.ts`.
- [ ] **[VERIFY]** Ejecutar `node --test tests/prod-readiness.test.mjs tests/web-redesign.test.mjs`, `node scripts/check-prod-readiness.mjs --dry-run` y `node scripts/audit-site.mjs web`.

## Comando de Validación Exacto

```bash
node --test tests/prod-readiness.test.mjs tests/web-redesign.test.mjs && node scripts/check-prod-readiness.mjs --dry-run && node scripts/audit-site.mjs web
```
