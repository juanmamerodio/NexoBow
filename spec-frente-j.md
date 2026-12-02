# ⚡ NexoBow — Especificación Técnica Formal: Operación Continua Post-Escuela, Mejora Continua Supabase, Higiene Legal/TDD & Velocidad (spec-frente-j.md)

> **Fase del Main Flow:** `[FASE ACTUAL: 2. /to-spec]`  
> **Estado / Triage Label:** `ready-for-agent`  
> **Frente y Tickets:** Frente J (`#63`–`#69`)  
> **Contratos Anclados:** [`AGENTS.md`](./AGENTS.md) · [`brain.md`](./brain.md) · [`memory.md`](./memory.md) · [`routemap.md`](./routemap.md) · [`GLOSSARY.md`](./GLOSSARY.md) · [`spec-frente-i.md`](./spec-frente-i.md)

---

## Trazabilidad de Decisiones Cerradas (`/grill-me` 8/8)

| Eje | Decisión Cerrada | Ticket(s) |
| :--- | :--- | :---: |
| **Q1 · Purga TTL 29 leads (`2026-11-18`)** | Purga real de los 29 **clones** locales vencidos (`#9–#37`, más de 12 días sin actividad) en las carpetas de fichas, sitios compilados, activos descargados y previews estáticas, protegiendo `_ficha-template.md` y `demo-*`. Se conserva su registro en Supabase `public.leads` durante 90 días bajo `6. Descartado` (`Descartado (Expiró 7d)`) conforme a `/privacidad/#retencion`. Normalización automática de `"Sin contactar"` (`#14–#23`) a `"1. Prospecto Identificado"` en el parser. | `#63` |
| **Q2 · Fuente de verdad `LeadStore`** | `defaultLeadStore` selecciona automáticamente **Supabase real** (`@supabase/supabase-js`) siempre que existan `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en entorno, sin exigir flag manual y manteniendo fallback degradado a Sheets/local (sin depender de reconectar `gsheets`). | `#63` |
| **Q3 · Credenciales productivas hoy** | Generar e inyectar únicamente las 2 claves criptográficas locales de costo `$0` (`UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY`) sin cuentas externas pagas, y separar en el preflight el bloque **Core Gate 0** (obligatorio hoy) del bloque **Activación Progresiva** (Zoho SMTP, Resend, GA4, Search Console, ElevenLabs). | `#64` |
| **Q4 · Alcance preflight & demos** | Construir auditor no-destructivo (`--strict`, `--json`, `--dry-run` con enmascaramiento total) + wizard bash interactivo guiado para pasos humanos (Cloudflare Pages, migración SQL `20261121000000_active_clients_and_autonomous_events.sql` en `henpyuwguwvflhgbxmvn` y checklist Google Business Profile) + creación/compilación de `demo-nutricionista` + alineación de configuración pública. | `#64` |
| **Q5 · Rutina Full-Time (`FULLTIME_GROWTH_PRESET`)** | Nueva grilla Lunes a Viernes `08:30–19:30` con `0` solapamientos horarios preservando retrocompatibilidad con `SCHOOL_AND_PROSPECTING_PRESET`: `08:30–09:00` Personal/Cockpit, `09:00–11:00` Prospección Maps + Zoho/WA, `11:00–12:30` Hot-Leads & Consultorías, `14:00–17:00` Entregas 72h & Deep Work Técnico, `17:15–18:30` AlayNow (Mar/Jue) y Seguimiento TTL 48h/cierre (Lun/Mié/Vie), `18:30–19:30` Gimnasio & Personal. | `#65` |
| **Q6 · Metas diarias en Cockpit** | Bloque compacto en el Cockpit calculado 100% desde Supabase real bajo **Verdad Única (`{ data, isOffline }`)** con 3 metas operativas fijas: `10 leads nuevos/día`, `0 Hot-Leads sin seguimiento` y `0 entregas 72h en alerta (<24h)`. Cero cifras inventadas offline. | `#65` |
| **Q7 · Estado fiscal ante ARCA** | Trámite de CUIT/Monotributo en curso: definir campos fiscales **opcionales** en la configuración central (`legalTaxId: ""`, `legalFiscalCondition: ""`, `legalAddress: "Campana, Provincia de Buenos Aires, República Argentina"`), ocultando la fila CUIT si está vacía sin inventar datos ni prometer emisión activa de Factura C; comunicar en precios *"Transferencia bancaria ARS, MercadoPago y comprobante respaldatorio / Factura C según condición fiscal vigente"*. | `#66`, `#69` |
| **Q8 · Secuencia acelerada y alcance** | Cubrir todo el Frente J (`#63`–`#69`) en secuencia acelerada: **`#63 → #64 → #67 → #65 → #66 → #68 → #69`**, adelantando `#67` para ejecutar toda la suite TDD en `<60s` en los tickets siguientes, incluyendo `npm run test:templates`, CI en GitHub Actions y hook `pre-commit` opt-in. | `#63`–`#69` |

---

## Problem Statement

Al cerrar la cursada escolar y pasar al **Modo Continuo Full-Time (`2026-11-30`)**, NexoBow cuenta con todo el stack técnico del Gate 0 y el blueprint offline del Gate 1 completos, pero enfrenta **7 brechas operativas, legales y de velocidad de ingeniería** que frenan la prospección comercial y exponen inconsistencias evitables:

1. **Mejora Continua desconectada de Supabase y pasivo legal de 29 previews vencidas:** Los motores de métricas (`continuous-improvement`) y expiración (`lead-lifecycle`) siguen atados por defecto al adaptador legacy de Google Sheets (con el plugin `gsheets` desconectado) en lugar de leer `public.leads`, `public.active_clients`, `public.autonomous_events` y la telemetría `/api/ping`. En paralelo, permanecen compilados **29 clones** de prospección con `expires_at: 2026-11-18` (+12 días vencidos) —diez de ellos con `lead_status: "Sin contactar"` fuera del enum SQL— contradiciendo el plazo de retención de 7 días publicado en `/privacidad/#retencion`.
2. **Brecha entre `.env` local, entorno productivo y catálogo de demos:** Faltan las credenciales locales requeridas por las Edge Functions (`UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`) y un preflight repetible que verifique sin exponer valores sensibles qué variables faltan en `.env` y Cloudflare Pages, el estado de la migración SQL de 8 tablas y la verificación en Google Business Profile. Además, el catálogo público y la URL de demo principal siguen apuntando al proyecto externo muerto `demo-nutri-sofia.pages.dev` y muestran una paleta desactualizada para `Obsidian Authority`.
3. **Suite de pruebas lenta (`~4.5` a `9` minutos) y 20 tests de templates huérfanos:** Ocho archivos de prueba y el auditor estático ejecutan compilaciones completas repetidas de `web/dist/` y duplican cinco veces las guardias de humanización, mientras que las **20 suites** alojadas dentro de los 10 **templates** nunca corren dentro de `npm test` ni existe un pipeline CI en GitHub Actions.
4. **Agenda `/admin/calendar` anclada al horario escolar:** La rutina predeterminada mantiene el bloque `07:30–13:00` de cursada escolar y solo `45` minutos diarios de prospección, y el Cockpit carece de un tablero de metas diarias reales alineado a la carga operativa full-time.
5. **Vacíos contractuales detectados por revisión legal (`Mesa Chica`):** `/terminos/` y `/privacidad/` aún no detallan domicilio operativo configurable, cláusula de **Transferencia Internacional de Datos (Art. 12 Ley 25.326 / Disp. DNPDP 60-E/2016)** con subprocesadores externos, **Anexo DPA (Art. 25)** para **prestadores** Tier 2 ni la cláusula de **No-Diagnóstico Médico y derivación a emergencias `107`/`911`** para el turno automatizado. Tampoco deben publicarse números de CUIT ficticios mientras el alta ante ARCA está en trámite.
6. **Bundle administrativo monolítico (`~607 kB`):** La isla React aislada `/admin` supera el umbral de `500 kB` en Vite al empaquetar todas las vistas en un único chunk inicial.
7. **Fricción comercial para el perfil profesional `+40` en `web/`:** La página pública necesita accesos directos visibles a las 4 demos vivas clave de Salud y Legales (`clinica`, `dermatologia`, `nutricionista`, `abogado`), aclaración honesta de medios de pago en ARS (Transferencia, MercadoPago, comprobante/Factura C según condición fiscal vigente y costo aparte de dominio `.com.ar` en NIC Argentina) y un diagrama simple `0 JS` de cómo arrancar en 10 minutos por WhatsApp.

### Regla Innegociable de Gates (`$0` gasto fijo)
Todo el Frente J (`#63`–`#69`) opera estrictamente bajo costo fijo **`$0/mes`**: no se habilitan servidores pagos, no se contratan planes externos aún no dados de alta ni se introducen llamadas de red obligatorias en las pruebas automatizadas.

---

## Solution

El Frente J resuelve las 7 brechas en **secuencia acelerada (`#63 → #64 → #67 → #65 → #66 → #68 → #69`)**, priorizando primero la verdad de datos y preflight (`#63`, `#64`), luego la velocidad de verificación (`#67`) y finalmente la operación full-time, blindaje legal, rendimiento del cockpit y claridad comercial (`#65`, `#66`, `#68`, `#69`).

```mermaid
flowchart TD
    subgraph EjeA ["Eje A — Datos Reales & Preflight P0 (#63 -> #64)"]
        T63["#63 LeadStore Supabase + Purga 29 Clones TTL 7d"] --> T64["#64 Preflight Core vs Opcional + Claves $0 + Demo Nutri"]
    end

    subgraph EjeB ["Eje B — Velocidad TDD & Bundle (#67 -> #68)"]
        T64 --> T67["#67 Memoizacion web/dist + Runner 20 Tests Templates + CI"]
        T67 --> T68["#68 React.lazy 8 Vistas /admin + manualChunks < 500 kB"]
    end

    subgraph EjeC ["Eje C — Operacion Full-Time, Legalidad & Conversion +40 (#65, #66, #69)"]
        T67 --> T65["#65 FULLTIME_GROWTH_PRESET L-V + 3 Metas Cockpit"]
        T67 --> T66["#66 Campos Fiscales Opcionales + Art. 12 + DPA + 107/911"]
        T64 --> T69["#69 Demos Salud/Legales + Medios Pago ARS + Diagrama 10 min"]
        T66 --> T69
    end
```

### Secuencia Acelerada de Tajadas Verticales (`#63` → `#69`)

| Orden | Ticket | Alcance Vertical | Depende de | Verificación Principal |
| :---: | :---: | :--- | :---: | :--- |
| **1** | **`#63`** (`P0`) | `defaultLeadStore` automático hacia Supabase (`@supabase/supabase-js`) + Mejora Continua sobre `leads`/`telemetry`/`Cubeta A/B`/`active_clients` + purga real de 29 **clones** vencidos conservando historial 90d como `6. Descartado` + aislamiento de fixture en pruebas de migración. | Frente I (`#62`) | `node --test tests/continuous-improvement-supabase.test.mjs tests/lead-lifecycle.test.mjs tests/supabase-lead-store.test.mjs` + `--dry-run` |
| **2** | **`#64`** (`P0`) | Generación de `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY` (`$0`), script preflight Core vs Opcional (`--strict`, `--json`, `--dry-run`), wizard interactivo bash para pasos humanos, ficha/build `demo-nutricionista` y alineación del catálogo público. | `#63` | `node --test tests/prod-readiness.test.mjs tests/web-redesign.test.mjs` + preflight `--dry-run` + `audit-site web` |
| **3** | **`#67`** (`P1`, adelantado) | Helper único memoizado para compilación cross-process de `web/dist` + lock compartido con el auditor, helper único de guardias de humanización, desacoplamiento de aserciones regex frágiles, runner de 20 suites de templates (`test:templates`), `check`, `.github/workflows/ci.yml` y hook `pre-commit` opt-in. | `#64` | `time npm test && npm run test:templates && node scripts/audit-site.mjs web` (`<60s`) |
| **4** | **`#65`** (`P1`) | `FULLTIME_GROWTH_PRESET` (`08:30–19:30` L–V, `0` solapamientos) y selector en calendario preservando `SCHOOL_AND_PROSPECTING_PRESET`, más 3 metas operativas diarias reales en el Cockpit bajo `{ data, isOffline }`. | `#67` | `node --test tests/admin-schedule.test.mjs tests/admin-cockpit.test.mjs tests/admin-cockpit-e2e.test.mjs` + `audit-site web` |
| **5** | **`#66`** (`P1`) | Campos fiscales opcionales (sin CUIT ficticio ni promesa de alta aún en trámite), sección `#transferencia-internacional` (Art. 12 Ley 25.326 + 7 subprocesadores), `#anexo-dpa` (Art. 25 para Tier 2) y cláusula No-Diagnóstico / derivación `107`/`911` con `0 JS` de negocio. | `#67` | `node --test tests/legal-seo-cookies.test.mjs tests/copy-humanization.test.mjs` + `audit-site web` |
| **6** | **`#68`** (`P2`) | `React.lazy()` + `<Suspense>` Soft-Obsidian para las 8 vistas de `/admin` conservando compatibilidad de nombres/rutas y `manualChunks` (`react-vendor`, `supabase-vendor`) en Vite sin afectar `0 JS` público. | `#67` | `npm --prefix web run build` (0 warnings `>500 kB`) + `admin-cockpit-e2e` + `audit-site web` |
| **7** | **`#69`** (`P2`) | Enlaces rotulados a las 4 demos vivas de Salud y Legales (`clinica`, `dermatologia`, `nutricionista`, `abogado`), medios de pago ARS honestos respecto al trámite ante ARCA + nota de dominio `.com.ar` en NIC Argentina, y diagrama `0 JS` *"Cómo arrancamos en 10 minutos por WhatsApp"*. | `#64`, `#66`, `#67` | `node --test tests/web-redesign.test.mjs tests/copy-humanization.test.mjs` + `audit-site web` + `impeccable detect` |

---

## Seams de Prueba y Verificación (Test Seams)

Siguiendo el principio de probar en la costura más alta posible sobre comportamiento observable y 100% offline con `node --test`:

1. **Seam 1 (`Supabase Continuous Improvement & TTL Purge Seam` — `#63`):**
   - Verifica la selección automática de Supabase en `defaultLeadStore` ante presencia de credenciales (con fallback ordenado sin red), cálculo agregado del embudo por nicho y `Cubeta A/B` integrando `leads`, `metadata.telemetry` (`/api/ping`), `metadata.email_outreach`, `active_clients` y `autonomous_events`, normalización de `"Sin contactar"` a `"1. Prospecto Identificado"`, clasificación/purga TTL (`>=7d` o `"Descartado"`) preservando `demo-*` y `_ficha-template.md`, e independencia de las pruebas de migración respecto de fichas efímeras reales en disco.
2. **Seam 2 (`Production Readiness & Catalog Alignment Seam` — `#64`):**
   - Verifica la clasificación separada entre variables **Core Gate 0** (obligatorias hoy, incluyendo `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY`) y **Activación Progresiva** (Zoho, Resend, GA4, Search Console, ElevenLabs) con salida enmascarada al 100% sin filtrar valores sensibles en stdout/JSON, generación y compilación de `demo-nutricionista`, retiro total de `demo-nutri-sofia.pages.dev` y alineación exacta de paletas y URLs en el catálogo público.
3. **Seam 3 (`Shared Web Dist Cache, Humanization Guards & Template Runner Seam` — `#67`):**
   - Verifica que `ensureWebDistBuiltOnce()` construya `web/dist` una única vez por conjunto de fuentes sin cambios entre subprocesos de `node --test` usando estampa y lock compartido con `audit-site`, reduciendo `npm test` por debajo de `60s`; verifica que todas las suites usen la fuente única de guardias de humanización; y verifica que `run-template-tests` ejecute las **20 suites** de `templates/*/tests/` en verde.
4. **Seam 4 (`Full-Time Schedule Preset & Daily Ops Goals Seam` — `#65`):**
   - Verifica que `FULLTIME_GROWTH_PRESET` cubra L–V `08:30–19:30` con `0` solapamientos, que `SCHOOL_AND_PROSPECTING_PRESET` permanezca intacto y retrocompatible, que `seedSchedulePreset` inserte el preset seleccionado sin duplicar bloques ante carga repetida, y que el calculador de metas diarias del Cockpit devuelva exactamente las 3 metas operativas bajo `{ data, isOffline }` sin inventar métricas offline.
5. **Seam 5 (`Legal Compliance Argentina Art. 12, DPA & Optional Tax Seam` — `#66`):**
   - Verifica en el HTML compilado de `/terminos/` y `/privacidad/` la presencia de domicilio operativo, render condicional limpio de campos fiscales opcionales sin CUIT ficticios, sección `#transferencia-internacional` (Art. 12 / Disp. 60-E/2016 con los 7 subprocesadores declarados), `#anexo-dpa` (Art. 25 para Tier 2), cláusula de No-Diagnóstico + derivación `107`/`911`, `0 JS` de negocio y `0` expresiones prohibidas.
6. **Seam 6 (`Admin Lazy Bundle & Public 0-JS Isolation Seam` — `#68`):**
   - Verifica que la compilación de `web/` genere chunks divididos por vista y vendors (`react-vendor`, `supabase-vendor`) sin ningún archivo JS por encima de `500 kB`, manteniendo operativos los identificadores y rutas `/admin/*` y garantizando `0` bytes de JS ejecutable de negocio en todas las rutas públicas.
7. **Seam 7 (`Commercial Proof +40, Payment Clarity & 10-Min Onboarding Seam` — `#69`):**
   - Verifica en el HTML compilado de la home pública los enlaces directos válidos hacia `demo-clinica`, `demo-dermatologia`, `demo-nutricionista` y `demo-abogado`, la comunicación precisa de Transferencia ARS / MercadoPago / comprobante o Factura C según condición fiscal vigente + nota NIC Argentina `.com.ar`, el diagrama `0 JS` de onboarding en 10 minutos, `0` violaciones de humanización y aprobación limpia de `audit-site` + `impeccable detect`.

---

## User Stories

1. As the NexoBow operator running `npm run continuous-improvement`, I want the script to query Supabase (`leads`, `active_clients`, `autonomous_events`, and `/api/ping` telemetry plus `Cubeta A/B`) automatically when `.env` credentials exist, so that funnel metrics and recommendations reflect live operations without reconnecting Google Sheets.
2. As the NexoBow operator complying with Ley 25.326 retention rules, I want `lead-lifecycle` to purge the 29 expired prospect **clones** (`2026-11-18`) from local workspace folders while keeping their Supabase records marked as `6. Descartado` (`Descartado (Expiró 7d)`) for 90-day deduplication, so that inactive previews do not stay online past 7 days and future scouting never contacts the same professional twice by mistake.
3. As the NexoBow developer maintaining `lead-lifecycle` and Supabase adapters, I want legacy status `"Sin contactar"` normalized automatically to `"1. Prospecto Identificado"` and unit tests decoupled from real files inside `/clients/`, so that purging expired prospects never breaks `npm test`.
4. As the NexoBow operator preparing production, I want `UNSUBSCRIBE_SECRET` and `AUTONOMOUS_INGEST_KEY` generated locally at `$0` cost and verified by a reusable readiness checker, so that `/api/unsubscribe` and `/api/v1/autonomous/ingest` are cryptographically ready without paid accounts.
5. As the NexoBow security owner auditing deployment readiness, I want `scripts/check-prod-readiness.mjs` to mask every credential value completely and distinguish **Core Gate 0** variables from optional **Activación Progresiva** services (Zoho, Resend, GA4, Search Console, ElevenLabs), so that running preflight logs or `--json` outputs never leaks sensitive tokens and never blocks Gate 0 launches on unactivated channels.
6. As the NexoBow operator executing manual production setup steps, I want an interactive bash wizard guiding Cloudflare Pages secrets upload, Supabase SQL migration verification, and the Google Business Profile checklist, so that human-only infrastructure steps are completed safely in order.
7. As a potential **prestador** browsing `nexobow.site`, I want the main nutrition demo link and Template `01` (`Editorial Delta`) to point to a live compiled `demo-nutricionista` preview on `preview.nexobow.site` with accurate palette swatches across the entire catalog, so that zero links hit dead pages or mismatched colors.
8. As the NexoBow developer iterating across Frente J, I want `npm test` to reuse a single memoized `web/dist` build across unchanged test files and share a single lock with `audit-site.mjs`, so that full test feedback drops from several minutes to under 60 seconds without race conditions.
9. As the NexoBow maintainer protecting quality across all 10 **templates**, I want `npm run test:templates` to execute all 20 template test suites (`order.test.ts` and `theme.test.ts`), alongside centralized humanization guards, a GitHub Actions CI workflow, and an opt-in `pre-commit` hook, so that template regressions and forbidden copy never slip into `main`.
10. As the NexoBow founder transitioning to full-time post-school hours, I want a `FULLTIME_GROWTH_PRESET` schedule (L–V `08:30–19:30`, zero overlaps) selectable inside `/admin/calendar`, so that morning prospecting, Hot-Lead calls, 72h client deliveries, AlayNow recording, and gym time are structured with one idempotent click.
11. As a user relying on existing `/admin/calendar` behavior, I want `SCHOOL_AND_PROSPECTING_PRESET` and its legacy seeding API preserved intact, so that historical presets and backwards compatibility continue working without breakage.
12. As the NexoBow operator opening `/admin` each morning, I want a compact daily operational goals widget tracking `10 leads nuevos/día`, `0 Hot-Leads sin seguimiento`, and `0 entregas 72h en alerta (<24h)` derived strictly from live Supabase data (`{ data, isOffline }`), so that daily execution priorities stay visible with zero invented metrics offline.
13. As the NexoBow founder with ARCA/CUIT registration still in progress, I want legal tax identification fields in central configuration to remain optional and omit fabricated CUIT numbers from `/terminos/` and `/privacidad/`, so that published legal pages remain truthful today and can be filled in one line once registration completes.
14. As a healthcare or legal **prestador** reviewing NexoBow's Privacy Policy, I want an explicit `#transferencia-internacional` section compliant with Art. 12 Ley 25.326 / Disp. DNPDP 60-E/2016 listing external subprocessors (`Cloudflare`, `Supabase/AWS`, `Zoho`, `Resend`, `Meta Cloud API`, `ElevenLabs`, `Hetzner`) and their purposes, so that I understand cross-border infrastructure compliance before sharing data.
15. As a **prestador** contracting `NexoBow Autonomous` (Tier 2), I want `/terminos/` to include `#anexo-dpa` (Art. 25 Ley 25.326 data processor addendum) and an explicit **No-Diagnóstico Médico / Derivación Obligatoria a Emergencias (`107`/`911`)** clause, so that responsibilities regarding **pacientes** and urgent clinical messages are legally bounded.
16. As the NexoBow operator using `/admin` on desktop or mobile, I want the React cockpit split via `React.lazy()` across its 8 views with isolated `react-vendor` and `supabase-vendor` Vite chunks under `500 kB`, so that admin views load faster and Vite builds cleanly with zero chunk-size warnings.
17. As a visitor browsing public NexoBow pages (`/`, `/terminos/`, `/privacidad/`, `/solicitud-enviada/`, `/baja-email/`), I want bundle optimization in `/admin` to leave strictly `0` bytes of business JavaScript on every public route, so that `<0.8s` conversion speed remains intact.
18. As a +40 clinic director, dermatologist, nutritionist, or lawyer evaluating NexoBow on the homepage, I want direct labeled links to live industry demos (`demo-clinica`, `demo-dermatologia`, `demo-nutricionista`, `demo-abogado`) next to real projects, so that I can inspect a working page matching my own profession in one click.
19. As an Argentine professional reviewing the Pricing section, I want clear payment information (`Transferencia bancaria ARS`, `MercadoPago`, and backup receipt / Factura C according to current fiscal status) plus a one-line explanation of the separate `.com.ar` domain cost in NIC Argentina, so that there are zero billing surprises before contacting WhatsApp.
20. As a time-constrained professional considering requesting a free preview, I want a clean 3-step `0 JS` visual diagram *"Cómo arrancamos en 10 minutos por WhatsApp"* inside the lead request section, so that I know starting requires almost none of my clinical time.
21. As a +40 visitor across all updated pages, schemas, and scripts, I want every sentence written in calm, trustworthy Argentine Spanish free of artificial marketing clichés, so that NexoBow conveys clinical and legal seriousness.

---

## Implementation Decisions

### 1. Mejora Continua Real en Supabase & Purga TTL Legal (`#63`)

- **Adaptador `createSupabaseLeadStore` y selección automática en `defaultLeadStore`:**
  - Añadir un factory interno liviano respaldado por `@supabase/supabase-js` (`createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` con `auth.persistSession: false`) que hidrate la caché local al iniciar (`hydrate()` / `sync()`) o ejecute consultas directas y persista cambios (`upsert`, `update`, `delete`) contra `public.leads`, manteniendo inyectable el `client` para pruebas 100% offline.
  - Cuando existan `PUBLIC_SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en entorno (y no estén vacías ni sean placeholders), `defaultLeadStore` selecciona automáticamente el adaptador Supabase sin requerir `USE_SUPABASE_LEAD_STORE=true`. Si el entorno carece de credenciales o falla la red, degrada limpiamente sin obligar a reconectar `gsheets`.
  - Mantener `normalizeLeadFunnelStatus`: hoy `"Sin contactar"` ya mapea a `"1. Prospecto Identificado"`, pero en el parser de frontmatter YAML de `lead-lifecycle` (`loadLocalClients`) y en el normalizador de respuestas asegurar que cualquier ficha antigua con `lead_status: "Sin contactar"` quede tratada y normalizada explícitamente como `"1. Prospecto Identificado"` antes de comparar avance de etapa.
- **Mejora Continua conectada a Supabase (`scripts/continuous-improvement.mjs`):**
  - Incorporar una función pura de nivel alto `computeSupabaseMetricsSummary({ leads = [], activeClients = [], autonomousEvents = [] })` (conservando `computeSheetMetricsSummary` retrocompatible para llamadas con filas legacy).
  - Cruzar por vertical (`niche`) y por `metadata.email_outreach.bucket` (`Cubeta A` vs `Cubeta B`):
    - Total de prospectos, enviados Zoho (`email_outreach.status === "sent"`), aperturas y clics registrados por `/api/ping` (`metadata.telemetry.views_count`, `cta_clicks`, `is_hot_lead`), interacciones en `ThemeSwitcher` (`selected_theme`), respuestas activas, **consultorías** agendadas, promociones convertidas a `active_clients`, y conteos de `autonomous_events`.
    - Emitir salida dual consola legible + `--json` accionable para el operador.
- **Ciclo de Vida TTL y Purga de los 29 Leads Vencidos (`scripts/lead-lifecycle.mjs`):**
  - Soportar lectura/actualización directa contra Supabase `public.leads` (tanto cuando se inyecta cliente como cuando corre `defaultLeadStore` automático) sincronizando estado a `funnel_status: "6. Descartado"` y `business_status: "Descartado (Expiró 7d)"` **sin borrar la fila de `public.leads`** (respetando la ventana de 90 días para deduplicación publicada en `/privacidad/#retencion`).
  - Al ejecutar la purga real (tras pasar el `--dry-run`), eliminar los **29 clones locales** (`#9–#37`, vencidos `2026-11-18`) de sus carpetas de fichas, sitios generados, assets y previews estáticas, dejando intactos `_ficha-template.md` y todos los `demo-*`, y registrar el estado resultante en Supabase (si la red está disponible en la terminal ejecutora; si no, emitir parte estructurado para sincronizar apenas haya conexión).
- **Trampa de regresión crítica #1 (`tests/supabase-lead-store.test.mjs`):**
  - El test 5 actual (`migrateSheetsToSupabase extrae fichas de /clients/`) lee hoy el directorio real de fichas buscando IDs `10` y `22`. Antes de purgar las 29 fichas reales en este ticket, refactorizar ese test para invocar `extractLeadsFromFiches(tempFixtureDir)` y `migrateSheetsToSupabase({ clientsDir: tempFixtureDir, ... })` sobre un directorio temporal determinista creado y limpiado por el test.

---

### 2. Preflight Productivo, Claves Locales `$0` & Alineación de Demos (`#64`)

- **Generación de claves locales `$0` en `.env` (no versionadas en git):**
  - Generar valores criptográficos aleatorios seguros (`crypto.randomBytes(32).toString("hex")`) para `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY` en `.env` (con `web/.env` heredándolo vía symlink ya existente). Verificar que `.gitignore` excluya `.env` y que `.env.example` conserve únicamente placeholders descriptivos.
- **Módulo evaluador `scripts/check-prod-readiness.mjs` (`--strict`, `--json`, `--dry-run`):**
  - Exportar la función pura `evaluateProdReadiness({ env, catalogConfig, existingDemos })` para pruebas 100% offline.
  - **Clasificación explícita de variables (Decisión Q3):**
    - **Grupo 1 — `Core Gate 0` (obligatorio hoy):** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `NEXOBOW_ROOT_DOMAIN`, `SERPER_API_KEY`, `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_OWNER_EMAIL`, `UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`.
    - **Grupo 2 — `Activación Progresiva / Opcional`:** `ZOHO_SMTP_HOST`, `ZOHO_SMTP_PORT`, `ZOHO_SMTP_USER`, `ZOHO_SMTP_PASS`, `ZOHO_FROM_NAME`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_GOOGLE_SITE_VERIFICATION`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`.
  - **Regla de enmascaramiento total:** Ninguna salida de consola ni `--json` puede imprimir el valor real ni fragmentos parciales de ninguna credencial (solo estado `CONFIGURADO` / `PLACEHOLDER` / `FALTANTE` y longitud opcional si ayuda a diagnosticar placeholders).
  - **Códigos de salida:** `0` si **Core Gate 0** + catálogo están completos (en `--dry-run` o modo normal avisa las opcionales pendientes sin fallar); `1` si falta una variable **Core Gate 0** o hay drift en demos/catálogo; `2` en `--strict` cuando falte cualquier variable opcional de activación progresiva o falle un probe remoto solicitado.
  - Registrar `"check:prod": "node scripts/check-prod-readiness.mjs"` en el manifiesto raíz.
- **Wizard interactivo humano (`scripts/wizard-prod-setup.sh`):**
  - Script bash asistido e idempotente (siguiendo el estándar de la skill `wizard`) que guía al fundador paso a paso por las acciones exclusivamente humanas sin almacenar credenciales en git:
    1. Carga segura hacia Cloudflare Pages (`npx wrangler pages secret put` para `UNSUBSCRIBE_SECRET`, `AUTONOMOUS_INGEST_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_OWNER_EMAIL` y las opcionales que decida activar).
    2. Verificación/aplicación de `20261121000000_active_clients_and_autonomous_events.sql` en el proyecto Supabase `henpyuwguwvflhgbxmvn`.
    3. Revisión y cierre interactivo de los pendientes de `docs/google-business-profile-checklist.md` y Search Console.
- **Creación de `demo-nutricionista` y alineación del catálogo público (`web/src/config.ts`):**
  - Crear la ficha oficial `clients/demo-nutricionista.md` (sobre el arquetipo `editorial-classic` / `nutricionista@1.0.0`, con `whatsapp: "5493489536088"` y contenido de muestra clínica real en voseo +40), compilar su **clon** en `--mode preview` hacia `sites/demo-nutricionista/` y sincronizarlo en `dist-previews/demo-nutricionista/`.
  - Actualizar `web/src/config.ts`:
    - `demoLiveUrl`: `"https://preview.nexobow.site/demo-nutricionista/"`
    - `templateCatalog[0]` (`Editorial Delta`): `demoUrl: "https://preview.nexobow.site/demo-nutricionista/"`
    - `templateCatalog[3]` (`Obsidian Authority` v2.0.0): actualizar `palette` a `["#f6f6f4", "#111111", "#f7f788"]` para reflejar los colores reales de `templates/abogado@2.0.0` (`demo-abogado`).
    - Erradicar cualquier referencia viva en `web/src/config.ts` a `demo-nutri-sofia.pages.dev` (y verificar si algún test de telemetría o lifecycle depende del dominio viejo únicamente como string de prueba sintética).

---

### 3. Aceleración de Suite TDD (`<60s`), Helpers Compartidos & CI (`#67` — adelantado)

- **Helper único memoizado de compilación (`tests/helpers/web-dist.mjs`):**
  - Exporta `acquireWebDistLock()`, `computeWebBuildStamp()` (hash/mtime de entradas relevantes en `web/src/`, `web/public/`, `web/astro.config.mjs`, `web/package.json`) y `ensureWebDistBuiltOnce({ force = false })`.
  - **Memoización cross-process:** Como `node --test --test-concurrency=1` corre cada archivo `.test.mjs` en su propio subproceso aislado, la memoización solo en memoria no evita rebuilds entre archivos. Por eso, al terminar un build limpio de `web/`, se escribe una estampa atómica en `web/dist/.nexobow-build-stamp.json` (con firma de las fuentes y marca de existencia de salidas clave). Si otro test o `scripts/audit-site.mjs` encuentra la estampa vigente bajo `nexobow-web-dist.lock`, reutiliza `web/dist/` en `0ms` en lugar de recompilar Astro 6 veces.
  - Actualizar `scripts/audit-site.mjs` para adquirir `nexobow-web-dist.lock` y usar la misma lógica de estampa al auditar `web`.
  - Migrar los tests que duplican `acquireWebDistLock()` (`copy-humanization`, `legal-seo-cookies`, `email-unsubscribe`, `admin-cockpit-e2e`, `aeo-production-mode`, `review-booster-clients`, `web-redesign`, `inbound-security`) al helper único.
- **Helper único de guardias de humanización (`tests/helpers/humanization-guards.mjs`):**
  - Centraliza `FORBIDDEN_PATTERNS`, `collectHumanizationHits(text, label)` y el escaneo de archivos fuente para eliminar las copias duplicadas en las suites recientes.
- **Desacoplamiento de aserciones regex frágiles:**
  - En las suites migradas de `tests/`, reemplazar lecturas frágiles de código fuente interno por verificaciones sobre contratos observables públicos (HTML renderizado, salidas de funciones puras exportadas, códigos HTTP y respuestas JSON) siempre que no se rompa la cobertura de contratos críticos.
- **Runner de las 20 suites de templates + CI & Hook:**
  - Crear `scripts/run-template-tests.mjs` que ejecute las 20 suites en `templates/*/tests/*.test.ts` (usando el flag nativo de stripping de tipos de Node 22 `--experimental-strip-types` para `order.test.ts` y `theme.test.ts`, verificando compatibilidad real de cada archivo).
  - Añadir `"test:templates": "node scripts/run-template-tests.mjs"` y `"check": "npm test && npm run test:templates && node scripts/audit-site.mjs web"` en `package.json`.
  - Añadir `.github/workflows/ci.yml` ejecutando `npm run check` en `push`/`pull_request` sobre `main` (`ubuntu-latest`, Node 22) y un instalador opt-in de hook `pre-commit` (`scripts/install-git-hooks.mjs` o script equivalente documentado) para validación local rápida.

---

### 4. Modo Continuo Post-Escuela en `/admin/calendar` & Metas en Cockpit (`#65`)

- **Contrato de presets en `web/src/lib/schedule.ts`:**
  - Mantener intactos `SCHOOL_AND_PROSPECTING_PRESET` (10 bloques L–V) y `seedSchoolAndProspectingSchedule(customClient)`.
  - Definir `FULLTIME_GROWTH_PRESET` (`Lunes` a `Viernes`, días `1..5`, `08:30–19:30`, `0` solapamientos horarios, `is_recurring: true`):
    - `08:30–09:00` (`personal`): *Arranque & Revisión Cockpit* (todos los días L–V)
    - `09:00–11:00` (`prospeccion`): *Lote Google Maps + Outbound Zoho/WA* (L–V)
    - `11:00–12:30` (`reunion`): *Seguimiento Hot-Leads & Consultorías* (L–V)
    - `14:00–17:00` (`desarrollo`): *Entregas 72h & Deep Work Técnico* (L–V)
    - `17:15–18:30`:
      - Martes (`2`) y Jueves (`4`) (`alaynow_grabacion`): *Producción & Grabación AlayNow YouTube*
      - Lunes (`1`), Miércoles (`3`) y Viernes (`5`) (`prospeccion`): *Seguimiento TTL 48h & Cierre WhatsApp*
    - `18:30–19:30` (`personal`): *Gimnasio & Hábitos* (L–V)
  - Exportar catálogo `SCHEDULE_PRESETS` (`"fulltime_growth"` | `"school_and_prospecting"`) y `seedSchedulePreset(presetId, customClient)` con inserción idempotente (evitando duplicar bloques del mismo `preset` o horario si ya existen).
- **UI en `ScheduleView.tsx`:**
  - Selector limpio de rutina (**"Modo Continuo Full-Time"** recomendado como opción principal, y **"Escuela + Prospección"** conservado como historial) con carga idempotente en 1 clic sin perder compatibilidad con filtros o creación manual.
- **Metas Operativas Diarias en `web/src/lib/cockpit.ts` y `CockpitView.tsx`:**
  - Shape calculado de forma pura dentro de `aggregateCockpitData`:

```ts
export interface DailyOperationalGoal {
  id: "daily_leads" | "hot_leads_pending" | "deliveries_urgent_24h";
  label: string;
  current: number;
  target: number;
  comparator: "min" | "max_zero";
  met: boolean;
}
```

  - Cálculo bajo **Verdad Única (`{ data, isOffline }`)**:
    1. `daily_leads`: cantidad de `leads` cuyo `created_at` coincide con `todayDate` (`target: 10`, `met: current >= 10`).
    2. `hot_leads_pending`: cantidad de `hotLeads` detectados que todavía permanecen en etapa `"1. Prospecto Identificado"` o sin seguimiento posterior (`target: 0`, `met: current === 0`).
    3. `deliveries_urgent_24h`: valor exacto de `deliveryAlerts24hCount` (`target: 0`, `met: current === 0`).
  - Cuando `isOffline === true`, mostrar estado claro de conexión sin fabricar números; cuando está online con `0` filas, reflejar `0` real con honestidad.

---

### 5. Blindaje Legal Mesa Chica (`/terminos/` y `/privacidad/`, `#66`)

- **Configuración fiscal opcional y honesta (`web/src/config.ts`):**
  - Incorporar campos estructurados:
    - `legalTaxId: ""` *(opcional mientras dure el alta ante ARCA; sin CUIT ficticio)*
    - `legalFiscalCondition: ""` *(ej. `"Monotributista"` una vez completado el trámite; vacío hoy)*
    - `legalAddress: "Campana, Provincia de Buenos Aires, República Argentina"`
  - En `/terminos/` y `/privacidad/`, mostrar siempre titular (**Juanma Merodio**), domicilio operativo (`SITE.legalAddress`), correo y WhatsApp; renderizar CUIT y condición fiscal **únicamente** cuando `SITE.legalTaxId` / `SITE.legalFiscalCondition` no estén vacíos, evitando textos engañosos.
- **`web/src/pages/privacidad.astro` — Sección `#transferencia-internacional`:**
  - Añadir ancla navegable `#transferencia-internacional` en el índice superior y bloque dedicado conforme al **Art. 12 de la Ley N° 25.326 y Disposición DNPDP 60-E/2016** (cláusulas contractuales tipo y medidas técnicas de protección), con tabla accesible (`container-type`, WCAG AA, `0 JS`) declarando los 7 subprocesadores:
    - `Cloudflare` (CDN, Edge Functions y DNS)
    - `Supabase / AWS` (Base de datos y autenticación `/admin`)
    - `Zoho Mail` (Correo comercial B2B)
    - `Resend` (Alertas operativas y recibos transaccionales)
    - `Meta Cloud API (WABA)` (Mensajería oficial Tier 2)
    - `ElevenLabs` (Síntesis de audio comercial asistida)
    - `Hetzner` (Infraestructura VPS aislada cuando el **prestador** activa Tier 2)
- **`web/src/pages/terminos.astro` — `#anexo-dpa` & Cláusula No-Diagnóstico (`107`/`911`):**
  - Añadir ancla `#anexo-dpa` describiendo el rol de NexoBow como **Encargado de Tratamiento (Art. 25 Ley 25.326)** frente al **prestador** (Responsable del tratamiento) en **NexoBow Autonomous** (Tier 2): limitación estricta a instrucciones del **prestador**, aislamiento en red interna, no uso de datos de **pacientes** para entrenar modelos propios y devolución/supresión tras la baja.
  - Añadir cláusula explícita de **No-Diagnóstico Médico ni Asesoramiento Legal Automatizado** y **Derivación Obligatoria a Emergencias (`107` SAME / `911`)**: el asistente de turnos por WhatsApp únicamente coordina horarios, modalidad y preguntas administrativas; nunca emite diagnósticos, prescripciones ni dictámenes legales, y ante cualquier síntoma agudo o urgencia deriva al **paciente** al servicio de emergencias (`107` / `911`) y a contacto humano directo.
  - Conservar estrictamente `0` bytes de JS de negocio en ambas rutas.

---

### 6. Code-Splitting en `/admin` (`React.lazy`) & Optimización Vite (`#68`)

- **Lazy loading de las 8 vistas en `AdminApp.tsx`:**
  - Envolver las 8 vistas (`CockpitView`, `CrmView`, `ClientsView`, `FinanceView`, `ScheduleView`, `VideosView`, `HabitsView`, `SettingsView`) con `React.lazy()` + `<Suspense>` con fallback visual Soft-Obsidian (`#040607` / `#BF40FA`).
  - **Trampa de regresión crítica #2 (`tests/admin-*.test.mjs`):** Varias suites de prueba existentes verifican en `AdminApp.tsx` la presencia de los identificadores de vistas (`CockpitView`, `CrmView`, `ClientsView`, `FinanceView`, `ScheduleView`, `VideosView`, `HabitsView`, `SettingsView`) y las rutas `/admin/*`. Por lo tanto, definir las vistas lazy conservando esos nombres exactos (por ejemplo, `const CrmView = lazy(() => import("./views/CrmView").then((m) => ({ default: m.CrmView })))`) para que tanto `React.lazy` como los contratos de ruteo sigan intactos.
- **Separación de chunks vendor en `web/astro.config.mjs`:**
  - Configurar `vite.build.rollupOptions.output.manualChunks` para separar `react-vendor` (`react`, `react-dom`, `scheduler`) y `supabase-vendor` (`@supabase/supabase-js`) sin afectar el pipeline estático de las páginas públicas (`0` JS de negocio intacto en `/`, `/terminos/`, `/privacidad/`, `/solicitud-enviada/`, `/baja-email/`).
  - Validar que ningún archivo JS generado en `web/dist/_astro/` supere `500 kB` y desaparezca el warning de Vite en `npm --prefix web run build`.

---

### 7. Prueba Social Salud/Legales +40, Medios de Pago ARS & Onboarding 10 Minutos (`#69`)

- **Demos destacadas por especialidad en `CaseStudies.astro` / `web/src/config.ts`:**
  - Añadir un bloque limpio de 4 accesos directos rotulados para profesionales `+40` (junto a los proyectos reales y sin usar `JS` cliente):
    1. **Clínicas & Odontología (`demo-clinica`):** `https://preview.nexobow.site/demo-clinica/`
    2. **Dermatología & Medicina Estética (`demo-dermatologia`):** `https://preview.nexobow.site/demo-dermatologia/`
    3. **Nutrición & Consultorio (`demo-nutricionista`):** `https://preview.nexobow.site/demo-nutricionista/`
    4. **Estudios Jurídicos & Abogados (`demo-abogado`):** `https://preview.nexobow.site/demo-abogado/`
  - Reemplazar referencias textuales a la vieja demo externa dentro de `CaseStudies.astro` por la nueva URL unificada `SITE.demoLiveUrl` (`demo-nutricionista`).
- **Medios de Pago ARS & Aclaración NIC Argentina en `Pricing.astro` (`0 JS`):**
  - Mostrar una banda sobria y clara con los medios aceptados en Argentina: **Transferencia bancaria en Pesos Argentinos (ARS)**, **MercadoPago** y **comprobante respaldatorio / Factura C según condición fiscal vigente** *(coherente con Q7 hasta completar el alta ante ARCA)*.
  - Aclarar en 1 línea que el dominio propio `.com.ar` se registra en **NIC Argentina** a nombre del **prestador** (arancel oficial aparte abonado directo al organismo) o puede salir sin costo extra bajo subdominio mientras lo tramita.
- **Diagrama *"Cómo arrancamos en 10 minutos por WhatsApp"* en `CreateBowSystem.astro` (`0 JS`):**
  - Incorporar un bloque visual diagramático SVG/CSS con 3 pasos simples orientados al profesional con agenda llena:
    1. **Minuto 0–3:** Mandás tu link de Google Maps o Instagram y tu WhatsApp de turnos.
    2. **Minuto 4–7:** Confirmás textos, aranceles y la combinación de colores que preferís.
    3. **Minuto 8–10:** Dejás tu muestra corriendo y en menos de `72h` hábiles publicamos en tu dominio.
  - Verificar con `audit-site web` (`0 JS` de negocio), `tests/copy-humanization.test.mjs` (`0` violaciones) e `impeccable detect web/dist/index.html`.

---

## Testing Decisions

- **Principio de buen test:** Todas las suites automatizadas del Frente J validan comportamiento observable externo (`HTML` compilado, payloads JSON, códigos de estado, salidas de CLI, mutaciones de estado en adaptadores en memoria y ausencia de errores de compilación/auditoría), nunca detalles internos frágiles ni dependencias a servicios remotos en vivo. Todas deben ejecutarse al 100% offline con mocks/clientes inyectables.
- **Módulos bajo prueba (nuevos y actualizados):**
  - `tests/continuous-improvement-supabase.test.mjs` *(nueva — `#63`)*: selección automática de Supabase, cálculo de embudo con `telemetry` y `Cubeta A/B`, normalización de `"Sin contactar"`, y flujo de purga TTL sobre Supabase inyectable.
  - `tests/supabase-lead-store.test.mjs` y `tests/lead-lifecycle.test.mjs` *(actualizadas — `#63`)*: uso de fixtures temporales aislados en lugar de leer `/clients/` real.
  - `tests/prod-readiness.test.mjs` *(nueva — `#64`)*: evaluación Core vs Opcional, enmascaramiento total de credenciales, validación de `demo-nutricionista` y catálogo en `web/src/config.ts`.
  - `tests/helpers/web-dist.mjs` y `tests/helpers/humanization-guards.mjs` *(nuevos — `#67`)* + migración de las suites existentes que compilan `web/` y chequean humanización + runner de los 20 tests de `templates/*/tests/`.
  - `tests/admin-schedule.test.mjs` y `tests/admin-cockpit.test.mjs` *(actualizadas — `#65`)*: validación de `FULLTIME_GROWTH_PRESET`, preservación de `SCHOOL_AND_PROSPECTING_PRESET`, `seedSchedulePreset` idempotente y las 3 metas diarias reales bajo `{ data, isOffline }`.
  - `tests/legal-seo-cookies.test.mjs` *(actualizada — `#66`)*: presencia de `#transferencia-internacional`, los 7 subprocesadores, `#anexo-dpa`, cláusula No-Diagnóstico + `107`/`911`, render limpio sin CUIT ficticio y `0 JS`.
  - `tests/admin-cockpit-e2e.test.mjs` *(actualizada — `#68`)*: verificación de chunks Vite divididos sin archivos `>500 kB` y `0 JS` en rutas públicas.
  - `tests/web-redesign.test.mjs` *(actualizada — `#69`)*: accesos a las 4 demos Salud/Legales, medios de pago ARS + nota NIC Argentina `.com.ar`, diagrama de onboarding en 10 minutos y `0 JS` en `web/dist/index.html`.
- **Prior art en el repositorio:** `tests/lead-lifecycle.test.mjs`, `tests/supabase-lead-store.test.mjs`, `tests/admin-schedule.test.mjs`, `tests/admin-cockpit.test.mjs`, `tests/legal-seo-cookies.test.mjs`, `tests/admin-cockpit-e2e.test.mjs`, `tests/web-redesign.test.mjs` y `tests/copy-humanization.test.mjs`.

---

## Criterios de Aceptación Ejecutables (AC-01 a AC-08)

- **AC-01 (`#63` Supabase & Purga Legal 29 Clones):** `defaultLeadStore` selecciona Supabase automáticamente cuando hay credenciales sin flag extra; `continuous-improvement` y `lead-lifecycle` operan sobre datos de Supabase y `Cubeta A/B`; los 29 clones vencidos (`2026-11-18`) quedan purgados de `clients/`, `sites/`, `assets/` y `dist-previews/` conservando `_ficha-template.md` y `demo-*`, y sus registros pasan a `6. Descartado` (`Descartado (Expiró 7d)`).
- **AC-02 (`#64` Preflight & Demos Unificadas):** `UNSUBSCRIBE_SECRET` y `AUTONOMOUS_INGEST_KEY` quedan cargadas en `.env` local; `npm run check:prod -- --dry-run` valida Core Gate 0 vs Activación Progresiva sin exponer valores sensibles; existe `clients/demo-nutricionista.md` compilada en `dist-previews/demo-nutricionista/`; y `web/src/config.ts` apunta sin rastros de `demo-nutri-sofia.pages.dev` ni paletas desactualizadas.
- **AC-03 (`#67` Suite `<60s`, 20 Tests Templates & CI):** `time npm test` finaliza en `<60` segundos al 100% en verde gracias a `web/dist` memoizado y lock compartido; `npm run test:templates` aprueba las **20 suites** de `templates/*/tests/`; `npm run check` y `.github/workflows/ci.yml` quedan operativos; y existe instalador opt-in de hook `pre-commit`.
- **AC-04 (`#65` Modo Continuo Post-Escuela & Cockpit):** `FULLTIME_GROWTH_PRESET` cubre L–V `08:30–19:30` con `0` solapamientos, `SCHOOL_AND_PROSPECTING_PRESET` sigue retrocompatible, `ScheduleView.tsx` permite alternar/cargar presets idempotentemente, y `CockpitView.tsx` muestra las 3 metas operativas desde Supabase bajo `{ data, isOffline }`.
- **AC-05 (`#66` Blindaje Legal sin CUIT Ficticio):** `/privacidad/` incluye `#transferencia-internacional` (Art. 12 / 7 subprocesadores); `/terminos/` incluye `#anexo-dpa` (Art. 25 Tier 2) y cláusula No-Diagnóstico + `107`/`911`; los campos fiscales opcionales no muestran CUIT inventado ni promesa falsa mientras el alta esté en trámite; y ambas rutas conservan `0` bytes de JS de negocio.
- **AC-06 (`#68` Code-Splitting `/admin`):** `npm --prefix web run build` compila con `0` advertencias de chunk `>500 kB`, separando las 8 vistas con `React.lazy()` + `react-vendor` / `supabase-vendor`, manteniendo intacto `0 JS` en las rutas públicas.
- **AC-07 (`#69` Conversión +40 en `web/`):** La home pública enlaza las 4 demos vivas (`demo-clinica`, `demo-dermatologia`, `demo-nutricionista`, `demo-abogado`), aclara Transferencia ARS / MercadoPago / comprobante o Factura C según condición fiscal vigente + dominio `.com.ar` en NIC Argentina, e incluye el diagrama `0 JS` *"Cómo arrancamos en 10 minutos por WhatsApp"*.
- **AC-08 (`0 JS`, Humanización +40 & Calidad Visual):** `node scripts/audit-site.mjs web`, `tests/copy-humanization.test.mjs` (`0` violaciones) e `.agents/skills/impeccable/scripts/impeccable detect web/dist/index.html` aprueban sin hallazgos críticos al cierre del frente.

---

## Out of Scope

Quedan explícitamente fuera del alcance del Frente J (`#63`–`#69`):

- **Infraestructura Gate 2 / VPS pago:** contratación de VPS Hetzner real, activación paga de Meta Cloud API (WABA), **Hermes Agent**, **Obsidian Sync**, **Treg.to**, **Jev**, **Crawl4AI**, **Cal.com** o **Chatwoot Cloud**.
- **Cuentas pagas externas no activadas aún:** creación o pago de cuentas nuevas de Zoho pago, Resend pago o ElevenLabs pago fuera de las credenciales que el fundador ya decida cargar mediante el wizard.
- **Datos fiscales no confirmados:** invención de un número de CUIT o declaración de condición fiscal activa ante ARCA antes de finalizar el trámite real del fundador.
- **Templates congelados o edición de templates base:** desarrollo de `#26` (`propiedades`) o `#29`–`#32`, y modificación directa de la estética de los `/templates/*/` ya versionados.
- **Reconexión obligatoria de Google Workspace:** reactivar los plugins `gsheets` o `gcalendar` como prerequisito bloqueante de ningún script o prueba.

---

## Further Notes

- **Condición de entorno de red observada durante `/grill-me`:** En entornos de ejecución aislados sin resolución DNS saliente hacia `henpyuwguwvflhgbxmvn.supabase.co` (`ENOTFOUND`), todas las suites TDD (`node --test`), los compilados de `web/`/`sites/` y las ejecuciones `--dry-run` se verifican al 100% offline. La sincronización final remota hacia Supabase (`lead-lifecycle` / `continuous-improvement` en vivo) y la ejecución del wizard humano hacia Cloudflare Pages se corren desde la terminal local del fundador con acceso a internet.
- **Regla de Humanización +40 en documentación y código:** Toda especificación, ticket, script y componente del Frente J debe mantener `0` ocurrencias de expresiones prohibidas por `tests/copy-humanization.test.mjs` (usar siempre `"credenciales"` o `"claves privadas"` para referirse a tokens y variables sensibles).
