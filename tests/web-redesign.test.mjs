// tests/web-redesign.test.mjs — Suite E2E para Frente A (Rebranding Soft-Obsidian + 12 Secciones + 0 JS)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  acquireWebDistLock,
  ensureWebDistBuiltOnce,
  WEB_DIR,
  WEB_DIST_DIR,
} from "./helpers/web-dist.mjs";

const DIST_DIR = WEB_DIST_DIR;
const DIST_HTML = join(DIST_DIR, "index.html");
const TERMINOS_HTML = join(DIST_DIR, "terminos", "index.html");
const PRIVACIDAD_HTML = join(DIST_DIR, "privacidad", "index.html");
const CONFIRM_HTML = join(DIST_DIR, "solicitud-enviada", "index.html");
const GLOBAL_CSS = join(WEB_DIR, "src", "styles", "global.css");

test("T-WEB-04: Suite E2E Rebranding Soft-Obsidian y Funnel de 12 Secciones en web/", async (t) => {
  const releaseWebDistLock = acquireWebDistLock();
  t.after(releaseWebDistLock);

  await t.test("1. npm run build en web/ compila con código 0", () => {
    ensureWebDistBuiltOnce({ alreadyLocked: true });
    assert.ok(existsSync(DIST_HTML), "web/dist/index.html debe existir tras el build");
    assert.ok(existsSync(CONFIRM_HTML), "web/dist/solicitud-enviada/index.html debe existir tras el build");
    assert.ok(existsSync(TERMINOS_HTML), "web/dist/terminos/index.html debe existir tras el build");
    assert.ok(existsSync(PRIVACIDAD_HTML), "web/dist/privacidad/index.html debe existir tras el build");
  });

  const html = existsSync(DIST_HTML) ? readFileSync(DIST_HTML, "utf8") : "";
  const terminosHtml = existsSync(TERMINOS_HTML) ? readFileSync(TERMINOS_HTML, "utf8") : "";
  const privacidadHtml = existsSync(PRIVACIDAD_HTML) ? readFileSync(PRIVACIDAD_HTML, "utf8") : "";
  const confirmHtml = existsSync(CONFIRM_HTML) ? readFileSync(CONFIRM_HTML, "utf8") : "";
  const textContent = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const css = existsSync(GLOBAL_CSS) ? readFileSync(GLOBAL_CSS, "utf8") : "";
  const { auditHtmlDocument } = await import("../scripts/audit-site.mjs");

  await t.test("2. Política estricta de 0 JS de negocio en web/ pública (solo cargador aislado de consentimiento 'denied' por defecto)", () => {
    for (const [label, doc] of [
      ["index.html", html],
      ["solicitud-enviada/index.html", confirmHtml],
      ["terminos/index.html", terminosHtml],
      ["privacidad/index.html", privacidadHtml],
    ]) {
      const report = auditHtmlDocument(doc, {
        mode: "web",
        distDir: DIST_DIR,
        requireWhatsappCta: false,
      });
      assert.equal(report.ok, true, `Auditoría fallida en ${label}: ${report.errors.join("; ")}`);
      assert.equal(
        report.executableScriptCount,
        0,
        `Se detectaron ${report.executableScriptCount} etiquetas <script> de negocio en ${label} (debe ser 0 JS)`
      );
      assert.equal(report.jsBytes, 0, `${label} debe tener 0 bytes de JS de negocio`);
      assert.equal(
        report.consentLoaderCount,
        1,
        `${label} debe incluir exactamente 1 cargador aislado de consentimiento`
      );
      assert.doesNotMatch(
        doc,
        /<script\b[^>]*src=["'][^"']*googletagmanager\.com/i,
        `${label} no debe precargar gtag.js antes del consentimiento`
      );
    }
  });

  await t.test("3. Paleta Soft-Obsidian aplicada y eliminación total de neón #DB1FFF", () => {
    assert.match(css, /#040607/i, "Debe definir --color-ink: #040607");
    assert.match(css, /#0B0D12/i, "Debe definir --color-ink-surface: #0B0D12");
    assert.match(css, /#5B2A62/i, "Debe definir --color-velvet: #5B2A62");
    assert.match(css, /#4928C2/i, "Debe definir --color-ultrasonic: #4928C2");
    assert.match(css, /#BF40FA/i, "Debe definir --color-accent: #BF40FA");
    assert.match(css, /#E3D9FC/i, "Debe definir --color-periwinkle: #E3D9FC");
    assert.doesNotMatch(html, /#DB1FFF/i, "No debe quedar rastro del color neón #DB1FFF en el HTML");
  });

  await t.test("4. Presencia de las 12 secciones psicológicas y precios alineados a routemap.md", () => {
    // 01 Header & 02 Hero
    assert.match(textContent, /Cupos de implementación abiertos/i);
    assert.match(
      textContent,
      /Dejá de perder pacientes que te piden info por WhatsApp y nunca agendan/i
    );
    assert.match(textContent, /0\.8\s*SEGUNDOS/i);

    // 03 BeforeAfter
    assert.match(
      textContent,
      /El problema no es que te falten consultas\. Es que tu WhatsApp hoy funciona como un embudo roto/i
    );

    // 04 InteractiveFunnel (CSS :checked radio inputs)
    assert.match(textContent, /Probá en vivo cómo funciona tu embudo en 4 pasos/i);
    assert.match(html, /type=["']radio["']/i, "Debe incluir controles radio 0-JS");

    // 05 TemplateCatalog (+10 estilos y demos clicables)
    assert.match(
      textContent,
      /Más de 10 arquitecturas visuales exclusivas\. Cero páginas clonadas/i
    );
    assert.match(textContent, /Editorial Delta/i);
    assert.match(textContent, /Clinical Pure/i);
    assert.match(textContent, /Obsidian Authority/i);
    assert.match(textContent, /Executive Clinic/i);

    // 06 RoiCalculator
    assert.match(
      textContent,
      /Hacé la cuenta rápida: ¿cuánta plata estás dejando arriba de la mesa cada mes\?/i
    );

    // 07 CaseStudies
    assert.match(textContent, /Ingeniería comprobable, no promesas vacías/i);
    assert.match(textContent, /Lic\. Sofía Ramos/i);

    // 08 Pricing (Tier 1 Starter $189.999 ARS + $0 ARS/mes Año 1, Tier 2 Autonomous $549.999 ARS + $229.999 ARS/mes, Bonos + 7 días)
    assert.match(textContent, /NexoBow Starter/i);
    assert.match(textContent, /NexoBow Autonomous/i);
    assert.match(textContent, /\$189\.999 ARS/);
    assert.match(textContent, /\$0 ARS\/mes/);
    assert.match(textContent, /1 año de hosting Cloudflare incluido/i);
    assert.match(textContent, /\$549\.999 ARS/);
    assert.match(textContent, /\$229\.999 ARS/);
    assert.match(textContent, /POLÍTICA DE SERVIDOR ACTIVO/i);
    assert.match(textContent, /7 días/i);
    assert.match(textContent, /\$85\.000 ARS/);
    assert.match(textContent, /\$60\.000 ARS/);

    // 09 CreateBowSystem (Inbound Form)
    assert.match(textContent, /CREÁ TU SISTEMA BOW/i);
    assert.match(textContent, /\/api\/v1\/bow-system\/create/i);

    // 10 Founder (Juanma Merodio + links)
    assert.match(textContent, /Quién está detrás de NexoBow/i);
    assert.match(textContent, /Juanma Merodio/i);
    assert.match(html, /https:\/\/juanmamerodio\.github\.io\/cv/);
    assert.match(html, /https:\/\/www\.afterbow\.com/);

    // 11 Faq & 12 FinalCta / Footer
    assert.match(textContent, /Ley 25\.326/i);
  });

  await t.test("5. Canales de contacto directo a WhatsApp (+54 9 3489 53-6088) y casos de éxito reales", () => {
    assert.match(html, /wa\.me\/5493489536088/, "Debe incluir enlace directo a wa.me/5493489536088");
    assert.match(textContent, /\+54 9 3489 53-6088/, "Debe mostrar el número de WhatsApp +54 9 3489 53-6088 visible");
    assert.match(html, /https:\/\/www\.afterbow\.com/, "Debe incluir caso de éxito AfterBow");
    assert.match(html, /https:\/\/juanmamerodio\.github\.io/, "Debe incluir caso de éxito embudo infoproducto");
    assert.match(html, /https:\/\/esenciatecnica\.vercel\.app/, "Debe incluir caso de éxito e-commerce educativo");
  });

  await t.test("6. Endpoint inbound bow-system/create.ts inserta registros compatibles con el esquema real de public.leads", async () => {
    const { onRequestPost } = await import("../web/functions/api/v1/bow-system/create.ts");
    const inserted = [];
    const mockSupabase = {
      from(table) {
        assert.equal(table, "leads");
        return {
          select() {
            return {
              order() {
                return {
                  limit() {
                    return Promise.resolve({ data: [{ id: 40 }], error: null });
                  },
                };
              },
            };
          },
          insert(payload) {
            inserted.push(structuredClone(payload));
            return Promise.resolve({ data: [payload], error: null });
          },
        };
      },
    };

    const res = await onRequestPost({
      request: new Request("https://nexobow.site/api/v1/bow-system/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Dra. Valeria Gómez",
          rubro: "Clínica Médica",
          whatsapp: "+54 9 11 4567-8910",
          email: "valeria@clinicagomez.com.ar",
          website_confirm: "",
          accept_terms: true,
        }),
      }),
      env: { UNSUBSCRIBE_SECRET: "test-hmac-unsubscribe-key-32-bytes-ok" },
      supabaseClient: mockSupabase,
    });

    assert.equal(res.status, 200);
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0].id, 41);
    assert.equal(inserted[0].funnel_status, "1. Prospecto Identificado");
    assert.equal(inserted[0].response_status, "Sin Contactar");
    assert.match(String(inserted[0].slug || ""), /^41-/);
    assert.equal("lead_funnel_status" in inserted[0], false);
    assert.equal("lead_response_status" in inserted[0], false);
    assert.equal("business_name" in inserted[0], false);
  });

  await t.test("7. Catálogo alineado en HTML compilado (9 demos bajo preview.nexobow.site, paleta Obsidian Authority v2.0.0 y 0 demo-nutri-sofia.pages.dev)", () => {
    assert.doesNotMatch(
      html,
      /demo-nutri-sofia\.pages\.dev/i,
      "web/dist/index.html no debe contener referencias al proyecto muerto demo-nutri-sofia.pages.dev"
    );

    const activeDemos = [
      "demo-nutricionista",
      "demo-dermatologia",
      "demo-clinica",
      "demo-abogado",
      "demo-deportes",
      "demo-corporativo",
      "demo-tech",
      "demo-producto",
      "demo-construccion",
    ];
    for (const slug of activeDemos) {
      assert.match(
        html,
        new RegExp(`https://preview\\.nexobow\\.site/${slug}/`),
        `El HTML compilado debe enlazar a https://preview.nexobow.site/${slug}/`
      );
    }

    assert.match(
      html,
      /Obsidian Authority[\s\S]{0,1400}?#f6f6f4[\s\S]{0,300}?#111111[\s\S]{0,300}?#f7f788/i,
      "Obsidian Authority (#04) debe mostrar la paleta v2.0.0 [#f6f6f4, #111111, #f7f788]"
    );
  });
});
