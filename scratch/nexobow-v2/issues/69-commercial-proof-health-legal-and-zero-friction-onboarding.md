# 69: Prueba Social Salud/Legales +40, Medios de Pago ARS & Onboarding en 10 Minutos

**What to build:** Incorporar las mejoras comerciales pedidas por el perfil de **potenciales clientes +40** en la Mesa Chica sobre la web pública `web/` (estrictamente **`0 JS` de negocio** y lenguaje sobrio): (1) en `CaseStudies.astro` / `web/src/config.ts`, destacar accesos directos rotulados por especialidad hacia las demos vivas reales de **Clínicas (`demo-clinica`)**, **Dermatología/Estética (`demo-dermatologia`)**, **Nutrición (`demo-nutricionista`)** y **Estudios Jurídicos (`demo-abogado`)** junto a los proyectos reales; (2) en `Pricing.astro`, detallar medios de pago aceptados en Argentina (**Transferencia bancaria ARS, MercadoPago y comprobante respaldatorio / Factura C según condición fiscal vigente**, alineado al trámite ante ARCA del Ticket `#66`) y explicar en 1 línea el costo de dominio `.com.ar` en NIC Argentina; y (3) en `CreateBowSystem.astro`, agregar un bloque diagramático SVG/CSS de 3 pasos *"Cómo arrancamos en 10 minutos por WhatsApp"* reduciendo la fricción de entrada para profesionales con poca disponibilidad horaria.

**Blocked by:** 64: Preflight de Producción & Alineación de Demos y 66: Blindaje Legal Mesa Chica (para garantizar `demo-nutricionista` publicada y coherencia fiscal exacta antes de comunicar medios de cobro en la home).

**Status:** ready-for-agent

## Archivos a Crear o Modificar

### Modificar
- `web/src/config.ts` (campos estructurados de medios de pago ARS, pasos de onboarding y demos destacadas Salud/Legales)
- `web/src/components/CaseStudies.astro` (accesos claros a demos vivas de Salud y Legales con contraste WCAG AA y `0 JS`)
- `web/src/components/Pricing.astro` (banda de medios de pago ARS: Transferencia, MercadoPago y comprobante / Factura C según condición fiscal vigente + aclaración dominio `.com.ar` en NIC Argentina)
- `web/src/components/CreateBowSystem.astro` (diagrama SVG/CSS de 3 pasos *"Cómo arrancamos en 10 minutos"*, `0 JS`)
- `tests/web-redesign.test.mjs` (aserciones para nuevos bloques comerciales, links válidos y `0 JS` de negocio)

## Seams Under Test (`/tdd`)

- **Seam `Commercial Clarity +40 & Public 0-JS Seam` (`tests/web-redesign.test.mjs` + `tests/copy-humanization.test.mjs` + `impeccable detect`):**
  - *Qué atrapa:* Presencia de medios de pago ARS (Transferencia, MercadoPago y comprobante / Factura C según condición fiscal vigente), accesos a demos de Salud y Legales sin URLs rotas, pasos de onboarding claros, `0` frases prohibidas y `0 JS` de negocio en `web/dist/index.html`.
  - *Qué omite:* Tasa de conversión real en tráfico orgánico o pauta paga (se mide luego vía GA4 con Consent Mode v2 y logs de `/admin/crm`).

## Acceptance Criteria

- [ ] **[RED]** Ampliar `tests/web-redesign.test.mjs` verificando presencia de medios de pago ARS (con aclaración honesta de condición fiscal vigente), accesos a demos Salud/Legales y pasos de onboarding en 10 minutos; confirmar fallo inicial.
- [ ] **[GREEN]** Implementar actualizaciones en `web/src/config.ts`, `CaseStudies.astro`, `Pricing.astro` y `CreateBowSystem.astro` manteniendo estética Soft-Obsidian y `0 JS` de negocio.
- [ ] **[VERIFY]** Ejecutar `node --test tests/web-redesign.test.mjs tests/copy-humanization.test.mjs`, `node scripts/audit-site.mjs web` y `.agents/skills/impeccable/scripts/impeccable detect web/dist/index.html`.

## Comando de Validación Exacto

```bash
node --test tests/web-redesign.test.mjs tests/copy-humanization.test.mjs && node scripts/audit-site.mjs web && .agents/skills/impeccable/scripts/impeccable detect web/dist/index.html
```
