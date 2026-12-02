# 66: Blindaje Legal Mesa Chica (CUIT/ARCA, Transferencia Internacional Art. 12 y Anexo DPA Tier 2)

**What to build:** Cerrar los vacíos contractuales y regulatorios levantados por la revisión legal de la Mesa Chica sobre `web/src/pages/terminos.astro` y `web/src/pages/privacidad.astro`: incorporar bloque configurable y **opcional** en `web/src/config.ts` (`legalTaxId: ""`, `legalFiscalCondition: ""`, `legalAddress: "Campana, Provincia de Buenos Aires, República Argentina"`) sin inventar CUIT ni prometer alta activa mientras el trámite ante ARCA está en curso (ocultando limpiamente los campos vacíos hasta su alta); añadir la sección explícita de **Transferencia Internacional de Datos Personales (`#transferencia-internacional`, Art. 12 Ley 25.326 / Disposición DNPDP 60-E/2016)** con tabla accesible de los 7 subprocesadores (`Cloudflare`, `Supabase/AWS`, `Zoho`, `Resend`, `Meta Cloud API`, `ElevenLabs`, `Hetzner`); sumar un **Anexo de Encargado de Tratamiento (`#anexo-dpa` — Art. 25 Ley 25.326)** para los **prestadores** que contraten `NexoBow Autonomous` (Tier 2); y establecer la cláusula explícita de **No-Diagnóstico Médico / Derivación Obligatoria a Emergencias (`107`/`911`)** en la atención automatizada por WhatsApp, conservando estrictamente `0 JS` de negocio.

**Blocked by:** 67: Aceleración de Suite TDD (`<60s`), Helpers Compartidos & CI Guardrails (secuencia acelerada `#63 → #64 → #67 → #65 → #66`).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Modificar
- `web/src/config.ts` (campos configurables `legalTaxId` / `legalFiscalCondition` / `legalAddress` sin hardcodear datos fiscales inválidos)
- `web/src/pages/terminos.astro` (identificación del prestador digital, Anexo DPA Art. 25 Ley 25.326 para Tier 2 y cláusula explícita de No-Diagnóstico + derivación `107`/`911`)
- `web/src/pages/privacidad.astro` (sección **Transferencia Internacional Art. 12 Ley 25.326** + tabla de subprocesadores externos y finalidades, conservando 0 JS de negocio y accesibilidad WCAG AA)
- `tests/legal-seo-cookies.test.mjs` (validación de presencia de las nuevas secciones, enlaces de ancla, accesibilidad semántica y `0 JS` de negocio)

## Seams Under Test (`/tdd`)

- **Seam `Legal Compliance Argentina (Ley 25.326 / Art. 12 & DPA)` (`tests/legal-seo-cookies.test.mjs` + `tests/copy-humanization.test.mjs`):**
  - *Qué atrapa:* Presencia verificable en HTML compilado de `/terminos/` y `/privacidad/` de identificación fiscal, sección Art. 12 / Disp. 60-E/2016, subprocesadores declarados, Anexo DPA Art. 25, cláusula de No-Diagnóstico + `107`/`911`, `0 JS` de negocio y `0` frases prohibidas.
  - *Qué omite:* Inscripción fiscal efectiva ante ARCA-AFIP y revisión profesional de un abogado matriculado antes de firmar contratos Tier 3.

## Acceptance Criteria

- [ ] **[RED]** Agregar aserciones en `tests/legal-seo-cookies.test.mjs` verificando las secciones `#transferencia-internacional`, `#anexo-dpa` y la cláusula de no-diagnóstico (`107`/`911`); confirmar fallo antes de editar.
- [ ] **[GREEN]** Actualizar `web/src/config.ts`, `web/src/pages/terminos.astro` y `web/src/pages/privacidad.astro` preservando diseño Soft-Obsidian, semántica accesible y `0 JS` de negocio.
- [ ] **[VERIFY]** Ejecutar `node --test tests/legal-seo-cookies.test.mjs tests/copy-humanization.test.mjs` y `node scripts/audit-site.mjs web`.

## Comando de Validación Exacto

```bash
node --test tests/legal-seo-cookies.test.mjs tests/copy-humanization.test.mjs && node scripts/audit-site.mjs web
```
