# ⚡ NexoBow — System Constitution (`AGENTS.md`)

## 📌 Misión y Arquitectura Core
Repositorio central de **NexoBow**: fábrica automatizada de embudos de venta y agendamiento para **prestadores** de salud, estudios jurídicos y servicios de alto valor en Argentina. Transformamos consultas de Google Maps, WhatsApp e Instagram en **consultorías** agendadas mediante landings estáticas (`<0.8s`), AEO (`JSON-LD` + `/llms.txt`) y turnos automatizados por WhatsApp.

- **Stack & Política JS:** Astro + Tailwind CSS.
  - **`web/` pública (`/`, `/terminos/`, `/privacidad/`, `/solicitud-enviada/`, `/baja-email/`):** SSG estricto con **`0 JS` de lógica de negocio** en cliente; únicamente se admite el cargador inline aislado de Consent Mode v2 (`data-nexobow-consent-loader="true"`, `'denied'` por defecto).
  - **`web/` Cockpit (`/admin/*`):** Isla React aislada (`client:only="react"`) conectada a Supabase Auth + RLS (8 tablas).
  - **`/templates/` y `/sites/`:** Webs de alta gama **sin límite artificial de JS** (solo tope Cloudflare Pages de `25 MB` por archivo).
- **Arquetipos Visuales Desacoplados:** Los **templates** se estructuran por arquetipo (`editorial-classic`, `obsidian-authority`, `architectural-prestige`, `high-ticket-consulting`, `tech-editorial-system`, `kinetic-performance`, `clinical-pure`, `minimalist-hardware`, `industrial-authority`) con mapeo retrocompatible por `rubro`.
- **Preview Studio HUD 10x (`ThemeSwitcher.astro`):** Píldora flotante en `--mode preview` para alternar 4 paletas (`localStorage`), simular recepcionista IA, mostrar TTL 7d y derivar a WhatsApp oficial `+54 9 3489 53-6088` (`5493489536088`). En `--mode production` (`--domain ...`), `build-client-site.mjs` omite el HUD y `/api/ping` e inyecta AEO (`JSON-LD`, `canonical`, `llms.txt`, `robots.txt`).
- **Almacenamiento & Integraciones:**
  - **CRM Principal & Verdad Única:** **Supabase** (`public.leads`, `public.active_clients`, `public.autonomous_events` y 5 tablas internas en `/admin/*`) sincronizado 1:1 con fichas livianas Markdown en `/clients/{slug}.md` (estado de pago, deuda y contexto del **prestador**).
  - **Google Sheets (Bloc Manual Exclusivo):** Eliminado como respaldo o CRM automático; se usa únicamente como bloc manual del fundador para anotar links de Google Maps y potenciales prospectos.
  - **Operación & Workstation `/admin`:** El fundador ya finalizó la escuela (operación full-time; Ticket `#65` cancelado) y trabaja desde `/admin` validando previews y enviando mensajes. Fase 2 (`NexoBow Autonomous`) permanece en espera hasta validar oferta y cobros reales de Fase 1.
  - **Canales & Voz:** Zoho Mail SMTP, Resend (alertas Hot-Lead y recibos con baja HMAC RFC 8058), Google Maps / Serper Dev, ElevenLabs Starter y alianza audiovisual con [**AfterBow**](https://www.afterbow.com).
- **Contratos del Sistema:** Leé [`/brain.md`](file:///home/juanmamerodio/Desktop/NexoBow/brain.md) (arquitectura viva), [`/memory.md`](file:///home/juanmamerodio/Desktop/NexoBow/memory.md) (errores `ERROR-001`..`006` e historial), [`/routemap.md`](file:///home/juanmamerodio/Desktop/NexoBow/routemap.md) (estrategia Gate 0→4), [`/tickets.md`](file:///home/juanmamerodio/Desktop/NexoBow/tickets.md) y [`/GLOSSARY.md`](file:///home/juanmamerodio/Desktop/NexoBow/GLOSSARY.md) antes de planificar o editar. **Identidades independientes (`ERROR-001`):** `web/` usa **Soft-Obsidian** (`#040607`, `#0B0D12`, `#5B2A62`, `#4928C2`, `#BF40FA`, `#E3D9FC`); `/templates/` y `/sites/` usan la estética propia del referente REA, nunca la de NexoBow ni la de `Delta Cafés` fuera de `nutricionista/` (`ERROR-005`).

## 💻 Comandos de Ejecución y Verificación
- **Suite Raíz:** `npm test` (`node --test --test-concurrency=1 tests/*.test.mjs`)
- **Build `web/` & Auditoría:** `npm --prefix web run build` y `node scripts/audit-site.mjs web` *(obligatorio al tocar `web/` o `sites/`)*
- **Compilar / Auditar Cliente:** `npm run build-site <ficha.md> [--mode preview|production]` y `npm run audit-site <slug>`
- **Ciclo de Vida 7d & Mejora Continua:** `npm run lead-lifecycle -- --dry-run` y `npm run continuous-improvement`
- **Preflight Gate 1 (`$0` VPS):** `npm run activate-autonomous` (`--dry-run`)
- **GitHub:** Hacer commit en inglés y pushear a `origin/main` salvo indicación contraria.

## 📐 Convenciones, Precios y Política TTL
- **Idioma:** Código, archivos, símbolos y commits en **inglés**; UI, **copywriting** y documentos de negocio en **español argentino** (voseo profesional +40, tono sobrio).
- **Definiciones Core (`GLOSSARY.md` / `ERROR-005`):** **Template** (`/templates/{id}/`) = web entera duplicada por REA desde referente real; **Copywriting** = texto estratégico Hormozi redactado para el **prestador**; **Demo** (`/sites/demo-{id}/`) = muestra de catálogo; **Preview** (`https://preview.nexobow.site/{slug}/`) = **clon** personalizado de un prospecto.
- **Escalera de Precios Vigente (`web/src/config.ts` & `routemap.md` v4.0):**
  - **Tier 1 — NexoBow Starter:** `$189.999 ARS` Setup único + `$0 ARS/mes` durante el Año 1 (1 año de hosting Cloudflare incluido, sin débito automático obligatorio).
  - **Tier 2 — NexoBow Autonomous:** `$549.999 ARS` Setup único + `$229.999 ARS/mes` tras 30 días de prueba.
  - **Tier 3 — Growth Partner (+ AfterBow):** Plan a medida multi-profesional.
- **Correlatividad & TTL 7 Días:** El ID correlativo (`public.leads.id`) mapea 1:1 a `/clients/{id}-{nombre}-{apellido}-{rubro}.md`. Toda preview vence a los **7 días corridos** sin actividad (`last_activity_at`), renueva +7d al avanzar de etapa, alerta días 5–6 y se purga con `>=7d` o `"Descartado"` (protegiendo siempre `_ficha-template.md` y `demo-*`).

## 🛡️ Reglas Operativas y Guardrails de `/retro` (2026-11-30)
1. **Spec-Driven (No Vibe Coding):** Seguí [`/prompts_structure.md`](file:///home/juanmamerodio/Desktop/NexoBow/prompts_structure.md) (`/grill-me` → `/to-spec` → `/to-tickets` → `/implement` TDD → `/code-review` + `/audit-code` + `impeccable detect`) y declará siempre `[FASE ACTUAL: ...]`.
2. **Gate Ask-First:** Ante datos ambiguos o incompletos en `/clients/`, frená y preguntá antes de compilar.
3. **Higiene de Memoria (Anti Context-Rot):** `brain.md` guarda arquitectura viva; el historial cronológico breve (≤4 líneas por hito) vive únicamente en `memory.md` sin duplicar bloques extensos entre ambos archivos.
4. **Build & Test Lock (`web/dist/`):** No ejecutes `node scripts/audit-site.mjs web` ni builds en paralelo con `npm test` (colisionan sobre `web/dist/` hasta resolver Ticket `#67`).
5. **Humanización +40 Obligatoria:** Toda edición en `web/`, `templates/`, `scripts/`, `infra/`, `workflows/` o `routemap.md` debe aprobar `tests/copy-humanization.test.mjs` (`0` expresiones prohibidas).
6. **Modelos & Orquestación Escalada:** Usá **Gemini 4 Hydrogen** para tareas rápidas/frontend y **Gemini 4 Neon** para orquestación y planificación. Elegí el mecanismo mínimo: sub-agente limpio (`invoke_subagent`) para auditorías (`/audit-code`, `/code-review`) o lectura >3 archivos; `run_workflow` para lotes deterministas; `/teamwork` (`swarm`) solo para archivos disjuntos.
7. **Filtro Anti-Mediocridad (`impeccable`):** Ejecutá `.agents/skills/impeccable/scripts/impeccable detect <target>` sobre toda web o template generado y aplicá `bolder` / `polish` / `distill` / `clarify` ante cualquier hallazgo crítico antes de entregar.

## 📂 Mapa de Directorios y Límites (Boundaries)
| Ruta | Rol | Regla de Acceso |
| :--- | :--- | :--- |
| `AGENTS.md`, `brain.md`, `memory.md`, `routemap.md`, `tickets.md` | Contratos maestros, estado, hoja de ruta y tracker. | Leer al iniciar; actualizar al cerrar hito (sin duplicar bitácoras en `brain.md`). |
| `web/` | Web institucional B2B Soft-Obsidian + Cockpit `/admin/*` + Edge Functions (`web/functions/api/`). | Respetar `0 JS` de negocio en rutas públicas y allowlists de seguridad. |
| `clients/{slug}.md` | Fuente única de verdad del **prestador** (frontmatter YAML + copy). | Editar ficha y recompilar; plantilla en `clients/_ficha-template.md`. |
| `templates/{rubro}/` | Proyectos Astro maestros inmutables por tag `template/{rubro}@x.y.z`. | Solo lectura salvo ticket de template explícito. |
| `sites/{slug}/` & `dist-previews/{slug}/` | Clones efímeros generados por `build-client-site.mjs`. | Nunca editar a mano; regenerar desde `/clients/`. |
| `infra/autonomous/`, `workflows/n8n/`, `supabase/migrations/` | Blueprint Gate 1 `$0` VPS (Docker Zero-Trust + Postgres 16 + `n8n 2.0`) y DDL Supabase. | Verificar siempre contra tests `autonomous-*` y `copy-humanization`. |
| `.agents/skills/` (symlink `.claude/skills`) | SOPs modulares ejecutables bajo demanda (`Pull Context`). | Leer `SKILL.md` solo cuando se invoca la tarea. |

## 🛠️ Enrutamiento de Skills (Pull Workflows)
*Leé el `SKILL.md` en `/.agents/skills/` únicamente al ejecutar la tarea:*
- **Diseño & Calidad:** `standard` (Soft-Obsidian `web/`), `impeccable` (anti-slop `detect`/`bolder`/`polish`), `audit-code` (siempre en sub-agente limpio), `screenshot-qa` (Playwright `375px`/`1440px`).
- **Prospección & Fábrica:** `scout-lead`, `intake-maps-batch` (lotes 1–10 links Maps + Cubeta A/B), `generate-client-fiche`, `build-client-site`, `edit-client-site`, `lead-to-live`, `deploy-cloudflare`, `domain-provisioner`, `preview-telemetry`.
- **Operación & Comercial:** `lead-lifecycle` (`/seguimiento-leads`), `objection-handler`, `flow-advisor` (`/next-step` / `/ask-matt`).
- **Ingeniería Inversa REA:** `rea-template` — **Estado verificado:** `rea-agents@6.7.0` + Chromium CDP operativos; 9 templates activos (`nutricionista`, `abogado`, `clinica`, `corporativo`, `tech`, `deportes`, `dermatologia`, `producto`, `construccion`) y `propiedades` congelado.
- **Ciclo SDD & Ingeniería:** `/grill-me`, `/to-spec`, `/to-tickets`, `/implement`, `/tdd`, `/code-review`, `/retro`, `diagnosing-bugs`, `research`, `wizard`.

## 🧠 Aprendizaje Aplicado (Reglas Inmutables)
- `ERROR-001` / `ERROR-005`: `web/` ≠ `/templates/` ≠ copywriting ≠ demo ≠ preview. Jamás copiar `web/` o `Delta Cafés` a otros templates.
- `ERROR-003`: En Google Sheets legacy, el ID (`Nº`) empieza en **Columna B** (`B11:S1000`), nunca en Columna A.
- `ERROR-004`: Todas las previews de prospectos y demos sirven bajo ruta unificada `https://preview.nexobow.site/{slug}/` (con barra final).
- `ERROR-006`: Todo template debe apuntar al WhatsApp oficial `5493489536088` con Preview Studio HUD 10x y telemetría `/api/ping` en `--mode preview` (y remover HUD/`/api/ping` en `--mode production`).
