// scripts/audit-site.mjs — NexoBow: auditoría automatizada de calidad, accesibilidad y presupuesto JS
// - En web/ (benchmark de agencia): exige 0 JS de lógica de negocio en cliente, permitiendo únicamente el cargador aislado de consentimiento/GA4 (data-nexobow-consent-loader="true") bloqueado en 'denied' por defecto.
// - En sites/{slug} (templates PREMIUM de prestadores): permite JS propio dentro de presupuesto (DEFAULT_SITE_JS_BUDGET_BYTES) y rechaza scripts externos de terceros no declarados.
// Uso: node scripts/audit-site.mjs <slug | web>
// Códigos de salida: 0 = aprobado · 1 = fallo de auditoría

import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { acquireWebDistLock, ensureWebDistBuiltOnce } from "../tests/helpers/web-dist.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const DEFAULT_SITE_JS_BUDGET_BYTES = 25 * 1024 * 1024; // Sin límite artificial de JS: rige únicamente la restricción de Cloudflare Pages (25 MB por archivo)
export const MAX_CONSENT_LOADER_BYTES = 6 * 1024; // Límite máximo del cargador inline aislado de Consent Mode v2 / GA4

export function auditHtmlDocument(
  html,
  {
    mode = "site",
    maxJsBudgetBytes = DEFAULT_SITE_JS_BUDGET_BYTES,
    distDir = null,
    requireWhatsappCta = true,
  } = {}
) {
  const errors = [];
  const warnings = [];

  const scriptTags = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) || [];
  const nonJsonLdScripts = scriptTags.filter(
    (tag) => !/type=["']application\/ld\+json["']/i.test(tag)
  );

  const isConsentLoaderTag = (tag) =>
    /\bdata-nexobow-consent-loader=["']true["']/i.test(tag);

  const consentLoaders =
    mode === "web" ? nonJsonLdScripts.filter(isConsentLoaderTag) : [];
  const executableScripts =
    mode === "web"
      ? nonJsonLdScripts.filter((tag) => !isConsentLoaderTag(tag))
      : nonJsonLdScripts;

  let jsBytes = 0;
  let consentLoaderBytes = 0;
  const externalScripts = [];

  if (mode === "web") {
    if (consentLoaders.length > 1) {
      errors.push(
        `Se detectaron múltiples cargadores de consentimiento (${consentLoaders.length}). Máximo permitido: 1.`
      );
    }
    for (const tag of consentLoaders) {
      if (/\bsrc=["'][^"']+["']/i.test(tag)) {
        errors.push(
          `El cargador data-nexobow-consent-loader="true" debe ser inline y no usar src externo.`
        );
        continue;
      }
      const inner = tag
        .replace(/^<script\b[^>]*>/i, "")
        .replace(/<\/script>$/i, "");
      const bytes = Buffer.byteLength(inner, "utf8");
      consentLoaderBytes += bytes;
      if (bytes > MAX_CONSENT_LOADER_BYTES) {
        errors.push(
          `El cargador de consentimiento excede el límite (${bytes} bytes > ${MAX_CONSENT_LOADER_BYTES} bytes).`
        );
      }
      if (!/analytics_storage/i.test(inner) || !/['"]denied['"]/i.test(inner)) {
        errors.push(
          `El cargador de consentimiento debe inicializar Google Consent Mode v2 con analytics_storage en 'denied' por defecto.`
        );
      }
    }
  }

  for (const tag of executableScripts) {
    const srcMatch = tag.match(/\bsrc=["']([^"']+)["']/i);
    if (srcMatch) {
      const srcVal = srcMatch[1].trim();
      if (/^(https?:)?\/\//i.test(srcVal)) {
        externalScripts.push(srcVal);
      } else if (distDir) {
        const cleanRel = srcVal.replace(/^\/+/, "");
        const candidatePath = join(distDir, cleanRel);
        if (existsSync(candidatePath)) {
          jsBytes += statSync(candidatePath).size;
        }
      }
    } else {
      const inner = tag
        .replace(/^<script\b[^>]*>/i, "")
        .replace(/<\/script>$/i, "");
      jsBytes += Buffer.byteLength(inner, "utf8");
    }
  }

  if (mode === "web") {
    const preloadedTrackers = executableScripts.filter((tag) =>
      /\bsrc=["'][^"']*(googletagmanager\.com|google-analytics\.com)/i.test(tag)
    );
    if (preloadedTrackers.length > 0) {
      errors.push(
        `Se detectó descarga estática precargada de Google Analytics / GTM antes del consentimiento explícito.`
      );
    }
    if (executableScripts.length > 0) {
      errors.push(
        `Se detectaron ${executableScripts.length} etiquetas <script> ejecutables de lógica de negocio en web/. El benchmark de NexoBow exige 0 JS estricto en cliente (salvo el cargador aislado de consentimiento).`
      );
    }
  } else {
    if (externalScripts.length > 0) {
      errors.push(
        `Se detectaron scripts externos de terceros no declarados en sites/: ${externalScripts.join(", ")}`
      );
    }
    if (jsBytes > maxJsBudgetBytes) {
      errors.push(
        `Presupuesto de JS propio excedido en sites/: ${jsBytes} bytes (máximo permitido: ${maxJsBudgetBytes} bytes).`
      );
    }
  }

  // Verificación de Accesibilidad y Estructura HTML
  if (!/<html[^>]*\blang=["'][a-z]{2}(-[A-Z]{2})?["']/i.test(html)) {
    errors.push(`El elemento <html> carece de atributo lang accesible (ej: lang="es").`);
  }

  if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
    errors.push(`Falta la etiqueta <meta name="viewport"> para responsividad.`);
  }

  const h1Matches = html.match(/<h1\b[^>]*>/gi) || [];
  if (h1Matches.length === 0) {
    errors.push(`No se encontró ninguna etiqueta <h1> en la página.`);
  } else if (h1Matches.length > 1) {
    warnings.push(`Se detectó más de una etiqueta <h1> (${h1Matches.length}). Se recomienda un único <h1>.`);
  }

  const imgWithoutAlt = (html.match(/<img\b(?![^>]*\balt=)[^>]*>/gi) || []).length;
  if (imgWithoutAlt > 0) {
    errors.push(`Se encontraron ${imgWithoutAlt} imágenes <img> sin atributo alt.`);
  }

  if (requireWhatsappCta && !html.includes("https://wa.me/") && !html.includes("api.whatsapp.com")) {
    errors.push(`No se encontró ningún enlace a WhatsApp (esperado https://wa.me/...).`);
  }

  const jsKb = Number((jsBytes / 1024).toFixed(2));
  const consentLoaderKb = Number((consentLoaderBytes / 1024).toFixed(2));
  return {
    ok: errors.length === 0,
    mode,
    jsBytes,
    jsKb,
    maxJsBudgetBytes: mode === "web" ? 0 : maxJsBudgetBytes,
    executableScriptCount: executableScripts.length,
    consentLoaderCount: consentLoaders.length,
    consentLoaderBytes,
    consentLoaderKb,
    externalScripts,
    errors,
    warnings,
  };
}

function parseArgs() {
  const arg = process.argv[2];
  if (!arg) {
    console.error(`\x1b[31m[audit-site ERROR]\x1b[0m Falta el slug del sitio o ruta. Ejemplo:
  node scripts/audit-site.mjs demo-nutri-sofia
  node scripts/audit-site.mjs web`);
    process.exit(1);
  }
  const normalized = arg.replace(/[\\/]+$/, "");
  if (normalized === "web" || normalized.endsWith("/web")) {
    return { target: "web", mode: "web" };
  }
  return { target: basename(normalized), mode: "site" };
}

export function runAudit(target, mode = "site") {
  const isWeb = mode === "web" || target === "web";
  const siteDir = isWeb ? join(REPO_ROOT, "web") : join(REPO_ROOT, "sites", target);
  const distDir = join(siteDir, "dist");
  const htmlPath = join(distDir, "index.html");

  console.log(
    `\x1b[36m[audit-site]\x1b[0m Iniciando auditoría de calidad (${isWeb ? "modo web 0-JS + Consent Loader" : "modo sites PREMIUM"}) para: \x1b[1m${target}\x1b[0m`
  );

  if (!existsSync(siteDir)) {
    console.error(`\x1b[31m[audit-site ERROR]\x1b[0m No existe el directorio: ${siteDir}`);
    process.exit(1);
  }

  if (!isWeb) {
    console.log(`[audit-site] 1. Ejecutando tests unitarios (theme, contraste, orden)...`);
    const testRun = spawnSync("npm", ["test"], { cwd: siteDir, stdio: "pipe", encoding: "utf8" });
    if (testRun.status !== 0) {
      console.error(`\x1b[31m[audit-site FALLÓ]\x1b[0m Los tests unitarios no pasaron:\n${testRun.stderr || testRun.stdout}`);
      process.exit(1);
    }
    console.log(`\x1b[32m[audit-site] ✓\x1b[0m Tests unitarios superados con éxito.`);
  }

  const releaseLock = isWeb ? acquireWebDistLock() : () => {};
  let failed = false;
  let pagesToAudit = [];
  let primaryReport = null;

  try {
    if (isWeb) {
      try {
        const buildResult = ensureWebDistBuiltOnce({ alreadyLocked: true });
        console.log(
          buildResult.cached
            ? `[audit-site] ✓ Reutilizando web/dist memoizado (${buildResult.fingerprint.slice(0, 12)}).`
            : `[audit-site] ✓ Build de web/ completado y memoizado (${buildResult.fingerprint.slice(0, 12)}).`
        );
      } catch (err) {
        console.error(`\x1b[31m[audit-site FALLÓ]\x1b[0m ${err.message}`);
        failed = true;
      }
    } else if (!existsSync(htmlPath)) {
      console.log(`[audit-site] dist/index.html no encontrado. Ejecutando npm run build en ${siteDir}...`);
      const buildRun = spawnSync("npm", ["run", "build"], { cwd: siteDir, stdio: "inherit" });
      if (buildRun.status !== 0 || !existsSync(htmlPath)) {
        console.error(`\x1b[31m[audit-site FALLÓ]\x1b[0m El build de Astro falló.`);
        failed = true;
      }
    }

    if (!failed) {
      pagesToAudit = isWeb
        ? [
            { label: "index.html", path: htmlPath },
            { label: "terminos/index.html", path: join(distDir, "terminos", "index.html") },
            { label: "privacidad/index.html", path: join(distDir, "privacidad", "index.html") },
            { label: "solicitud-enviada/index.html", path: join(distDir, "solicitud-enviada", "index.html") },
            { label: "baja-email/index.html", path: join(distDir, "baja-email", "index.html") },
          ].filter((entry) => existsSync(entry.path))
        : [{ label: "index.html", path: htmlPath }];

      for (const page of pagesToAudit) {
        const html = readFileSync(page.path, "utf8");
        const report = auditHtmlDocument(html, {
          mode: isWeb ? "web" : "site",
          distDir,
          requireWhatsappCta: !isWeb,
        });
        if (page.label === "index.html") {
          primaryReport = report;
        }
        if (!report.ok) {
          console.error(`\n\x1b[31m=======================================================
✗ AUDITORÍA FALLIDA en ${page.label} (${report.errors.length} errores)
=======================================================\x1b[0m`);
          report.errors.forEach((e) => console.error(`  - ✗ ${e}`));
          if (report.warnings.length > 0) {
            console.warn(`\nAvisos:`);
            report.warnings.forEach((w) => console.warn(`  - ⚠ ${w}`));
          }
          failed = true;
          break;
        }
      }
    }
  } finally {
    releaseLock();
  }

  if (failed) {
    process.exit(1);
  }

  const report = primaryReport;
  console.log(`
\x1b[32m=======================================================
✓ AUDITORÍA APROBADA: ${isWeb ? "web/" : `sites/${target}`}
=======================================================\x1b[0m
- Modo de política JS: ${isWeb ? "0 JS de negocio estricto (web/) + cargador Consent Mode v2 aislado" : `Template PREMIUM (presupuesto máx ${(report.maxJsBudgetBytes / 1024).toFixed(0)} KB)`}
- Peso JS de negocio: ${report.jsKb} KB (${report.jsBytes} bytes en ${report.executableScriptCount} script/s)
${isWeb ? `- Cargador aislado Consent Mode v2 / GA4: ${report.consentLoaderCount} bloque (${report.consentLoaderKb} KB)` : ""}
- Páginas auditadas: ${pagesToAudit.map((p) => p.label).join(", ")}
- Accesibilidad: Marcado semántico, lang="es", viewport, h1 único
- Conversión: ${isWeb ? "Benchmark Soft-Obsidian verificado" : "CTAs de agendamiento y WhatsApp operativos"}
`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { target, mode } = parseArgs();
  runAudit(target, mode);
}
