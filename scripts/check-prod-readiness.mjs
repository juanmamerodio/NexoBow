#!/usr/bin/env node
// scripts/check-prod-readiness.mjs — Auditor no-destructivo de entorno, Core Gate 0 vs Activación Progresiva y alineación de catálogo (Ticket #64)

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const CORE_GATE0_VARS = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "NEXOBOW_ROOT_DOMAIN",
  "SERPER_API_KEY",
  "PUBLIC_SUPABASE_URL",
  "PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ADMIN_OWNER_EMAIL",
  "UNSUBSCRIBE_SECRET",
  "AUTONOMOUS_INGEST_KEY",
];

export const PROGRESSIVE_OPTIONAL_VARS = [
  "ZOHO_SMTP_HOST",
  "ZOHO_SMTP_PORT",
  "ZOHO_SMTP_USER",
  "ZOHO_SMTP_PASS",
  "ZOHO_FROM_NAME",
  "RESEND_API_KEY",
  "RESEND_FROM_EMAIL",
  "PUBLIC_GA_MEASUREMENT_ID",
  "PUBLIC_GOOGLE_SITE_VERIFICATION",
  "ELEVENLABS_API_KEY",
  "ELEVENLABS_VOICE_ID",
];

export const EXPECTED_ACTIVE_DEMOS = [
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

export const EXPECTED_CATALOG_RULES = {
  demoLiveUrl: "https://preview.nexobow.site/demo-nutricionista/",
  template01DemoUrl: "https://preview.nexobow.site/demo-nutricionista/",
  obsidianAuthorityId: "04",
  obsidianAuthorityPalette: ["#f6f6f4", "#111111", "#f7f788"],
  deprecatedHosts: ["demo-nutri-sofia.pages.dev"],
};

const PLACEHOLDER_PATTERNS = [
  /reemplazar/i,
  /placeholder/i,
  /^tu_/i,
  /_aqui$/i,
  /^your_/i,
  /changeme/i,
  /change_me/i,
  /replace_me/i,
  /xxxx/i,
  /^<[^>]+>$/,
  /ejemplo\.invalid/i,
  /example\.(com|org|net|invalid)/i,
  /^G-X+$/i,
  /^re_tu_/i,
  /^sk_tu_/i,
];

const MIN_LENGTH_RULES = {
  UNSUBSCRIBE_SECRET: 32,
  AUTONOMOUS_INGEST_KEY: 32,
};

export function parseDotEnvContent(content) {
  const result = {};
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) {
      line = line.slice(7).trim();
    }
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();

    if (val.startsWith('"') || val.startsWith("'")) {
      const quote = val[0];
      let end = 1;
      while (end < val.length) {
        if (val[end] === quote && val[end - 1] !== "\\") break;
        end++;
      }
      if (end < val.length) {
        val = val.slice(1, end);
      }
    } else {
      const commentIndex = val.indexOf(" #");
      if (commentIndex !== -1) {
        val = val.slice(0, commentIndex).trim();
      }
    }
    result[key] = val;
  }
  return result;
}

export function classifyEnvVarValue(key, rawValue) {
  const val = String(rawValue ?? "").trim();
  if (!val) {
    return {
      key,
      status: "FALTANTE",
      configured: false,
      length: 0,
      reason: "Variable vacía o no definida",
    };
  }

  if (PLACEHOLDER_PATTERNS.some((re) => re.test(val))) {
    return {
      key,
      status: "PLACEHOLDER",
      configured: false,
      length: val.length,
      reason: "Contiene un marcador placeholder de ejemplo",
    };
  }

  const minLen = MIN_LENGTH_RULES[key];
  if (minLen && val.length < minLen) {
    return {
      key,
      status: "PLACEHOLDER",
      configured: false,
      length: val.length,
      reason: `Longitud insuficiente (mínimo ${minLen} caracteres)`,
    };
  }

  if (key === "PUBLIC_SUPABASE_URL" && !/^https:\/\//i.test(val)) {
    return {
      key,
      status: "PLACEHOLDER",
      configured: false,
      length: val.length,
      reason: "Debe ser una URL HTTPS válida",
    };
  }

  if (key === "ADMIN_OWNER_EMAIL" && !val.includes("@")) {
    return {
      key,
      status: "PLACEHOLDER",
      configured: false,
      length: val.length,
      reason: "Debe ser un correo electrónico válido",
    };
  }

  return {
    key,
    status: "CONFIGURADO",
    configured: true,
    length: val.length,
    reason: "OK",
  };
}

export function loadWebSiteConfig(configPath = join(REPO_ROOT, "web", "src", "config.ts")) {
  const rawText = readFileSync(configPath, "utf8");
  const scriptSource = rawText.replace(/\bexport\s+const\s+SITE\s*=/, "const SITE =") + "\nSITE;";
  const site = vm.runInNewContext(scriptSource, {});
  return { site, rawText };
}

export function evaluateCatalogIntegrity({
  catalogConfig = null,
  configRawText = null,
  cookieBannerRawText = null,
  existingDemos = null,
  repoRoot = REPO_ROOT,
  requireBuiltPreviews = true,
} = {}) {
  const errors = [];
  const missingDemos = [];
  let site = catalogConfig;
  let rawConfig = configRawText;
  let rawBanner = cookieBannerRawText;

  if (!site) {
    const configPath = join(repoRoot, "web", "src", "config.ts");
    if (!existsSync(configPath)) {
      return {
        ok: false,
        errors: ["Falta web/src/config.ts"],
        missingDemos: [...EXPECTED_ACTIVE_DEMOS],
        checkedDemosCount: EXPECTED_ACTIVE_DEMOS.length,
      };
    }
    const loaded = loadWebSiteConfig(configPath);
    site = loaded.site;
    if (rawConfig === null) rawConfig = loaded.rawText;
  }

  if (rawBanner === null && !catalogConfig) {
    const bannerPath = join(repoRoot, "web", "src", "components", "CookieConsentBanner.astro");
    if (existsSync(bannerPath)) {
      rawBanner = readFileSync(bannerPath, "utf8");
    }
  }

  if (site.demoLiveUrl !== EXPECTED_CATALOG_RULES.demoLiveUrl) {
    errors.push(
      `demoLiveUrl debe ser "${EXPECTED_CATALOG_RULES.demoLiveUrl}" (actual: "${site.demoLiveUrl || ""}")`
    );
  }

  const catalog = Array.isArray(site.templateCatalog) ? site.templateCatalog : [];
  const tpl01 = catalog.find((item) => item?.id === "01");
  if (!tpl01 || tpl01.demoUrl !== EXPECTED_CATALOG_RULES.template01DemoUrl) {
    errors.push(
      `templateCatalog[0] (#01) debe apuntar a "${EXPECTED_CATALOG_RULES.template01DemoUrl}"`
    );
  }

  const tpl04 = catalog.find(
    (item) =>
      item?.id === EXPECTED_CATALOG_RULES.obsidianAuthorityId ||
      /Obsidian Authority/i.test(String(item?.name || ""))
  );
  const actualPalette = Array.isArray(tpl04?.palette)
    ? tpl04.palette.map((hex) => String(hex).toLowerCase())
    : [];
  const expectedPalette = EXPECTED_CATALOG_RULES.obsidianAuthorityPalette;
  if (
    actualPalette.length !== expectedPalette.length ||
    actualPalette.some((hex, idx) => hex !== expectedPalette[idx])
  ) {
    errors.push(
      `Paleta de Obsidian Authority (#04) desalineada: esperado ${JSON.stringify(expectedPalette)}`
    );
  }

  const catalogText = JSON.stringify(site);
  for (const deprecated of EXPECTED_CATALOG_RULES.deprecatedHosts) {
    if (catalogText.includes(deprecated)) {
      errors.push(`Referencia obsoleta a "${deprecated}" en web/src/config.ts`);
    }
    if (rawConfig && rawConfig.includes(deprecated)) {
      errors.push(`Referencia obsoleta a "${deprecated}" en texto fuente de config.ts`);
    }
    if (rawBanner && rawBanner.includes(deprecated)) {
      errors.push(`Referencia obsoleta a "${deprecated}" en CookieConsentBanner.astro`);
    }
  }

  const expectedUrls = new Set(
    EXPECTED_ACTIVE_DEMOS.map((slug) => `https://preview.nexobow.site/${slug}/`)
  );
  const catalogDemoUrls = new Set(
    catalog.map((item) => item?.demoUrl).filter(Boolean)
  );
  for (const url of expectedUrls) {
    if (!catalogDemoUrls.has(url)) {
      errors.push(`Falta demo en vivo en templateCatalog: ${url}`);
    }
  }

  if (Array.isArray(existingDemos) || existingDemos instanceof Set) {
    const present = new Set(existingDemos);
    for (const slug of EXPECTED_ACTIVE_DEMOS) {
      if (!present.has(slug)) {
        missingDemos.push(slug);
        errors.push(`Demo faltante en inventario inyectado: ${slug}`);
      }
    }
  } else {
    for (const slug of EXPECTED_ACTIVE_DEMOS) {
      const ficheExists = existsSync(join(repoRoot, "clients", `${slug}.md`));
      const distExists = existsSync(
        join(repoRoot, "dist-previews", slug, "index.html")
      );
      if (!ficheExists) {
        missingDemos.push(slug);
        errors.push(`Falta ficha oficial: clients/${slug}.md`);
      } else if (requireBuiltPreviews && !distExists) {
        missingDemos.push(slug);
        errors.push(`Falta preview compilada: dist-previews/${slug}/index.html`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    missingDemos,
    checkedDemosCount: EXPECTED_ACTIVE_DEMOS.length,
  };
}

function normalizeEvaluateArgs(input, options) {
  if (
    input &&
    typeof input === "object" &&
    ("env" in input ||
      "catalogConfig" in input ||
      "existingDemos" in input ||
      "repoRoot" in input ||
      "strict" in input ||
      "dryRun" in input)
  ) {
    return input;
  }
  return { env: input || {}, ...(options || {}) };
}

export function evaluateProdReadiness(input = {}, options = {}) {
  const {
    env = {},
    catalogConfig = null,
    configRawText = null,
    cookieBannerRawText = null,
    existingDemos = null,
    repoRoot = REPO_ROOT,
    requireBuiltPreviews = true,
    strict = false,
    dryRun = false,
  } = normalizeEvaluateArgs(input, options);

  const coreVars = CORE_GATE0_VARS.map((key) => classifyEnvVarValue(key, env[key]));
  const progressiveVars = PROGRESSIVE_OPTIONAL_VARS.map((key) =>
    classifyEnvVarValue(key, env[key])
  );

  const coreOk = coreVars.every((v) => v.configured);
  const progressiveOk = progressiveVars.every((v) => v.configured);
  const catalog = evaluateCatalogIntegrity({
    catalogConfig,
    configRawText,
    cookieBannerRawText,
    existingDemos,
    repoRoot,
    requireBuiltPreviews,
  });

  const warnings = progressiveVars
    .filter((v) => !v.configured)
    .map((v) => `${v.key}: ${v.status} (Activación Progresiva opcional)`);

  let exitCode = 0;
  if (!coreOk || !catalog.ok) {
    exitCode = 1;
  } else if (strict && !progressiveOk) {
    exitCode = 2;
  }

  return {
    mode: strict ? "strict" : dryRun ? "dry-run" : "standard",
    strict: Boolean(strict),
    dryRun: Boolean(dryRun),
    coreOk,
    progressiveOk,
    exitCode,
    summary: {
      coreConfigured: coreVars.filter((v) => v.configured).length,
      coreTotal: coreVars.length,
      progressiveConfigured: progressiveVars.filter((v) => v.configured).length,
      progressiveTotal: progressiveVars.length,
    },
    coreVars,
    progressiveVars,
    catalog,
    warnings,
  };
}

export function formatReadinessReport(report, { json = false } = {}) {
  if (json) {
    return JSON.stringify(report, null, 2);
  }

  const lines = [
    `[check:prod] Preflight de Producción NexoBow (modo: ${report.mode})`,
    `Core Gate 0: ${report.summary.coreConfigured}/${report.summary.coreTotal} (${report.coreOk ? "OK" : "INCOMPLETO"})`,
  ];

  for (const item of report.coreVars) {
    lines.push(`  - ${item.key}: ${item.status} (len=${item.length})`);
  }

  lines.push(
    `Activación Progresiva (opcional): ${report.summary.progressiveConfigured}/${report.summary.progressiveTotal} (${report.progressiveOk ? "OK" : "PENDIENTE"})`
  );
  for (const item of report.progressiveVars) {
    lines.push(`  - ${item.key}: ${item.status} (len=${item.length})`);
  }

  lines.push(
    `Catálogo y Demos (${report.catalog.checkedDemosCount}): ${report.catalog.ok ? "OK" : "CON DESVÍOS"}`
  );
  for (const err of report.catalog.errors) {
    lines.push(`  ! ${err}`);
  }

  if (report.probes) {
    if (report.probes.skipped) {
      lines.push(`Probes remotos: omitidos (${report.probes.reason})`);
    } else {
      lines.push(`Probes remotos: ${report.probes.results.length} ejecutados`);
      for (const p of report.probes.results) {
        lines.push(`  - ${p.name}: ${p.ok ? "OK" : "FALLO"}${p.detail ? ` (${p.detail})` : ""}`);
      }
    }
  }

  lines.push(`Código de salida: ${report.exitCode}`);
  return lines.join("\n");
}

function resolveEnvMap({ env = null, envFile = null, repoRoot = REPO_ROOT } = {}) {
  if (env && typeof env === "object") {
    return env;
  }
  if (envFile) {
    if (!existsSync(envFile)) {
      throw new Error(`Archivo de entorno no encontrado: ${envFile}`);
    }
    return parseDotEnvContent(readFileSync(envFile, "utf8"));
  }
  const defaultEnvPath = join(repoRoot, ".env");
  const fromFile = existsSync(defaultEnvPath)
    ? parseDotEnvContent(readFileSync(defaultEnvPath, "utf8"))
    : {};
  return { ...process.env, ...fromFile };
}

export function createDefaultRemoteProbe({ fetchImpl = fetch } = {}) {
  return async (_report, { env }) => {
    const results = [];
    const supaUrl = String(env.PUBLIC_SUPABASE_URL || "").trim().replace(/\/+$/, "");
    const srvKey = String(env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
    if (supaUrl && srvKey) {
      for (const table of ["leads", "active_clients", "autonomous_events"]) {
        try {
          const res = await fetchImpl(`${supaUrl}/rest/v1/${table}?select=id&limit=1`, {
            method: "GET",
            headers: {
              apikey: srvKey,
              Authorization: `Bearer ${srvKey}`,
            },
            signal: AbortSignal.timeout(8000),
          });
          results.push({
            name: `supabase_table_${table}`,
            ok: res.ok,
            detail: res.ok ? "tabla accesible" : `HTTP ${res.status}`,
          });
        } catch (err) {
          results.push({
            name: `supabase_table_${table}`,
            ok: false,
            detail: err?.message || "error de red",
          });
        }
      }
    }
    return results;
  };
}

function sanitizeProbeDetail(detail, envValues) {
  let clean = String(detail ?? "");
  for (const val of envValues) {
    if (val && val.length >= 6 && clean.includes(val)) {
      clean = clean.split(val).join("[REDACTED]");
    }
  }
  return clean;
}

export async function runProdReadiness({
  env = null,
  envFile = null,
  repoRoot = REPO_ROOT,
  catalogConfig = null,
  configRawText = null,
  cookieBannerRawText = null,
  existingDemos = null,
  requireBuiltPreviews = true,
  strict = false,
  dryRun = false,
  probeRemote = false,
  probe = null,
} = {}) {
  const resolvedEnv = resolveEnvMap({ env, envFile, repoRoot });
  const baseReport = evaluateProdReadiness({
    env: resolvedEnv,
    catalogConfig,
    configRawText,
    cookieBannerRawText,
    existingDemos,
    repoRoot,
    requireBuiltPreviews,
    strict,
    dryRun,
  });

  let probes = { skipped: true, reason: "offline-default", results: [] };

  if (dryRun) {
    probes = { skipped: true, reason: "dry-run", results: [] };
  } else {
    const activeProbe =
      typeof probe === "function"
        ? probe
        : probeRemote
          ? createDefaultRemoteProbe()
          : null;

    if (activeProbe) {
      const envValues = Object.values(resolvedEnv)
        .map((v) => String(v ?? "").trim())
        .filter((v) => v.length >= 6);
      const raw = await activeProbe(baseReport, { env: resolvedEnv, strict });
      const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const results = list.map((item) => ({
        name: String(item?.name || "probe"),
        ok: Boolean(item?.ok),
        detail: item?.detail ? sanitizeProbeDetail(item.detail, envValues) : "",
      }));
      probes = { skipped: false, reason: "executed", results };
    }
  }

  let exitCode = baseReport.exitCode;
  if (!probes.skipped && probes.results.some((r) => !r.ok) && exitCode === 0) {
    exitCode = 2;
  }

  return {
    ...baseReport,
    exitCode,
    probes,
  };
}

function parseCliArgs(argv) {
  const opts = {
    strict: false,
    json: false,
    dryRun: false,
    probeRemote: false,
    envFile: null,
    repoRoot: REPO_ROOT,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") opts.strict = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--probe-remote" || arg === "--probe") opts.probeRemote = true;
    else if (arg === "--env-file" && argv[i + 1]) {
      opts.envFile = resolve(process.cwd(), argv[++i]);
    } else if (arg === "--repo-root" && argv[i + 1]) {
      opts.repoRoot = resolve(process.cwd(), argv[++i]);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const report = await runProdReadiness(opts);
  process.stdout.write(formatReadinessReport(report, { json: opts.json }) + "\n");
  process.exit(report.exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    process.stderr.write(`[check:prod ERROR] ${err?.message || String(err)}\n`);
    process.exit(1);
  });
}
