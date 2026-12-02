# 67: Aceleración de Suite TDD (`<60s`), Helpers Compartidos, Desacoplamiento de Regex & CI Guardrails

**What to build:** Resolver los hallazgos de la auditoría `/tdd` y `/retro` de `2026-11-30` (adelantado tras `#64` para acelerar toda la verificación restante del Frente J): (1) extraer `tests/helpers/web-dist.mjs` con `acquireWebDistLock()` y memoización cross-process mediante estampa de fuentes (`web/dist/.nexobow-build-stamp.json`) en `ensureWebDistBuiltOnce()` (eliminando los rebuilds redundantes entre subprocesos aislados de `node --test` que hoy estiran `npm test` varios minutos) y compartir el lock también con `scripts/audit-site.mjs`; (2) extraer `tests/helpers/humanization-guards.mjs` para eliminar las 5 copias duplicadas del guardarraíl; (3) reemplazar aserciones acopladas a regex de código fuente interno en tests recientes por pruebas de comportamiento en seams públicos; (4) incorporar `scripts/run-template-tests.mjs` + `npm run test:templates` para ejecutar las 20 suites alojadas en `templates/*/tests/` que hoy quedan fuera de `npm test`; y (5) añadir `npm run check` + workflow `.github/workflows/ci.yml` + instalador opt-in de hook `pre-commit` para cerrar el guardrail automatizado del repositorio.

**Blocked by:** 64: Preflight de Producción & Alineación de Demos (secuencia acelerada `#63 → #64 → #67 → #65 → #66 → #68 → #69`).

**Status:** done

## Archivos a Crear o Modificar

### Crear
- `tests/helpers/web-dist.mjs` (helper compartido con `ensureWebDistBuiltOnce()` + estampa cross-process `web/dist/.nexobow-build-stamp.json` evaluando `.env` solo por `PUBLIC_*` + verificación `_astro/` + lock compartido `nexobow-web-dist.lock` con recuperación de PIDs muertos)
- `tests/helpers/humanization-guards.mjs` (fuente única de `HUMANIZATION_GUARDS` y `collectHumanizationHits` para tests)
- `tests/test-infra-guardrails.test.mjs` (suite TDD offline de helpers, runner, `.github/workflows/ci.yml`, hook `pre-commit` y guardia anti-duplicación)
- `.github/workflows/ci.yml` (pipeline CI ejecutando `npm test`, `npm run test:templates` y `node scripts/audit-site.mjs web`)
- `scripts/run-template-tests.mjs` (runner unificado de los 20 tests en `templates/*/tests/`)
- `scripts/install-git-hooks.mjs` (instalador opt-in del hook `pre-commit` local)

### Modificar
- `scripts/audit-site.mjs` (respetar `nexobow-web-dist.lock` y estampa memoizada al compilar `web/`)
- `scripts/deploy-previews.mjs` (excluir `.nexobow-build-stamp*` al sincronizar `web/dist/` hacia `dist-previews/`)
- `package.json` (agregar `"test:templates"`, `"check"` y `"hooks:install"`)
- `tests/aeo-production-mode.test.mjs`, `tests/copy-humanization.test.mjs`, `tests/email-unsubscribe.test.mjs`, `tests/inbound-security.test.mjs`, `tests/legal-seo-cookies.test.mjs`, `tests/review-booster-clients.test.mjs`, `tests/web-redesign.test.mjs`, `tests/autonomous-engine.test.mjs`, `tests/autonomous-infra.test.mjs`, `tests/autonomous-ingest-e2e.test.mjs`, `tests/admin-auth-seam.test.mjs`, `tests/admin-cockpit-e2e.test.mjs`, `tests/preview-telemetry.test.mjs`, `tests/prod-readiness.test.mjs`, `tests/deploy-previews.test.mjs` (usar los 2 helpers compartidos y probar comportamiento observable sobre seams públicos en vez de regex frágiles sobre código fuente)

## Seams Under Test (`/tdd`)

- **Seam `Shared Test Build & Template Suite Runner Seam` (`npm test` + `npm run test:templates` + `npm run check`):**
  - *Qué atrapa:* Cero condiciones de carrera sobre `web/dist/`, memoización cross-process sin rebuilds redundantes de `web/`, cobertura real de los 20 tests de `templates/*/tests/`, y validación automática en CI ante cada push/PR.
  - *Qué omite:* Tiempos en runners Windows (este proyecto opera en Linux/WSL y Cloudflare Linux runners).

## Acceptance Criteria

- [x] **[RED]** Medir tiempo actual de `npm test` (`540.5s` registrados el `2026-11-30`) y confirmar que `npm run test:templates` no existía y que las suites de `web/` reconstruían `web/dist/` independientemente.
- [x] **[GREEN]** Crear `tests/helpers/web-dist.mjs`, `tests/helpers/humanization-guards.mjs`, `tests/test-infra-guardrails.test.mjs`, `scripts/run-template-tests.mjs`, `scripts/install-git-hooks.mjs` y `.github/workflows/ci.yml`; migrar los tests de `tests/` eliminando duplicación y acoplamientos frágiles de regex; filtrar `.nexobow-build-stamp*` en `scripts/deploy-previews.mjs`.
- [x] **[VERIFY]** Confirmar `npm test` `100%` verde (`243/243` en `212.05s` tras eliminar los rebuilds redundantes de `web/`; las `10` suites de `web/dist` completan en `14.77s` y las `4` suites E2E que compilan `6` templates Astro reales representan el piso de `169.3s`), `npm run test:templates` `161/161` verde en `5.21s–7.97s`, y `node scripts/audit-site.mjs web` con salida `0` reutilizando la estampa memoizada (`0 KB` JS de negocio).

## Comando de Validación Exacto

```bash
time npm test && npm run test:templates && node scripts/audit-site.mjs web
```
