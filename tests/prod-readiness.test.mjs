// tests/prod-readiness.test.mjs — Seam: Production Readiness & Catalog Integrity Seam (Ticket #64)
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  CORE_GATE0_VARS,
  PROGRESSIVE_OPTIONAL_VARS,
  EXPECTED_ACTIVE_DEMOS,
  parseDotEnvContent,
  evaluateCatalogIntegrity,
  evaluateProdReadiness,
  formatReadinessReport,
  runProdReadiness,
} from "../scripts/check-prod-readiness.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function makeValidCoreEnv(overrides = {}) {
  return {
    CLOUDFLARE_API_TOKEN: "cf_tok_test_valid_1234567890abcdef",
    CLOUDFLARE_ACCOUNT_ID: "acc_test_1234567890abcdef123456",
    NEXOBOW_ROOT_DOMAIN: "nexobow.site",
    SERPER_API_KEY: "serper_test_key_valid_1234567890",
    PUBLIC_SUPABASE_URL: "https://henpyuwguwvflhgbxmvn.supabase.co",
    PUBLIC_SUPABASE_ANON_KEY: "anon_jwt_valid_test_payload_1234567890",
    SUPABASE_SERVICE_ROLE_KEY: "srv_jwt_valid_test_payload_1234567890",
    ADMIN_OWNER_EMAIL: "juanma@nexobow.site",
    UNSUBSCRIBE_SECRET: "a".repeat(64),
    AUTONOMOUS_INGEST_KEY: "b".repeat(64),
    ...overrides,
  };
}

function makeValidCatalogFixture() {
  const demoUrlBySlug = {
    "demo-nutricionista": "https://preview.nexobow.site/demo-nutricionista/",
    "demo-dermatologia": "https://preview.nexobow.site/demo-dermatologia/",
    "demo-clinica": "https://preview.nexobow.site/demo-clinica/",
    "demo-abogado": "https://preview.nexobow.site/demo-abogado/",
    "demo-deportes": "https://preview.nexobow.site/demo-deportes/",
    "demo-corporativo": "https://preview.nexobow.site/demo-corporativo/",
    "demo-tech": "https://preview.nexobow.site/demo-tech/",
    "demo-producto": "https://preview.nexobow.site/demo-producto/",
    "demo-construccion": "https://preview.nexobow.site/demo-construccion/",
  };

  return {
    catalogConfig: {
      demoLiveUrl: "https://preview.nexobow.site/demo-nutricionista/",
      templateCatalog: [
        {
          id: "01",
          name: "Editorial Delta",
          palette: ["#fcf3ed", "#35221a", "#e70025"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-nutricionista"],
        },
        {
          id: "02",
          name: "Clinical Pure",
          palette: ["#F8FAFC", "#0F172A", "#0284C7"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-dermatologia"],
        },
        {
          id: "03",
          name: "Architectural Prestige",
          palette: ["#e8e7e5", "#003934", "#1a9e8f"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-clinica"],
        },
        {
          id: "04",
          name: "Obsidian Authority",
          palette: ["#f6f6f4", "#111111", "#f7f788"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-abogado"],
        },
        {
          id: "05",
          name: "Kinetic Performance",
          palette: ["#0F1419", "#FFFFFF", "#10B981"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-deportes"],
        },
        {
          id: "08",
          name: "High-Ticket Consulting (Tactical Matrix)",
          palette: ["#090909", "#F4F4F4", "#FF891D"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-corporativo"],
        },
        {
          id: "11",
          name: "Tech & Digital Systems (Think Editorial)",
          palette: ["#fdffee", "#031b36", "#ff2c17"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-tech"],
        },
        {
          id: "12",
          name: "Minimalist Hardware (Precision Craft)",
          palette: ["#0a0a0a", "#fafafa", "#2563eb"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-producto"],
        },
        {
          id: "13",
          name: "Industrial Authority (Heavy Infrastructure)",
          palette: ["#1c1917", "#fafaf9", "#f59e0b"],
          status: "En Vivo (Demo)",
          demoUrl: demoUrlBySlug["demo-construccion"],
        },
      ],
    },
    existingDemos: [...EXPECTED_ACTIVE_DEMOS],
  };
}

test("T64-S1.1: Clasifica Core Gate 0 vs Activación Progresiva (exitCode 0 normal/dry-run y 2 en --strict)", () => {
  assert.equal(CORE_GATE0_VARS.length, 10);
  assert.equal(PROGRESSIVE_OPTIONAL_VARS.length, 11);

  const fixture = makeValidCatalogFixture();
  const env = makeValidCoreEnv();

  const normalReport = evaluateProdReadiness({
    env,
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    strict: false,
    dryRun: false,
  });
  assert.equal(normalReport.coreOk, true);
  assert.equal(normalReport.progressiveOk, false);
  assert.equal(normalReport.catalog.ok, true);
  assert.equal(normalReport.exitCode, 0);

  const dryRunReport = evaluateProdReadiness({
    env,
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    strict: false,
    dryRun: true,
  });
  assert.equal(dryRunReport.coreOk, true);
  assert.equal(dryRunReport.progressiveOk, false);
  assert.equal(dryRunReport.exitCode, 0);

  const strictReport = evaluateProdReadiness({
    env,
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    strict: true,
    dryRun: false,
  });
  assert.equal(strictReport.coreOk, true);
  assert.equal(strictReport.progressiveOk, false);
  assert.equal(strictReport.exitCode, 2);
});

test("T64-S1.2: Falla con exitCode 1 ante Core faltante, placeholder o clave criptográfica corta", () => {
  const fixture = makeValidCatalogFixture();

  const cases = [
    {
      label: "UNSUBSCRIBE_SECRET faltante",
      env: makeValidCoreEnv({ UNSUBSCRIBE_SECRET: "" }),
    },
    {
      label: "AUTONOMOUS_INGEST_KEY placeholder",
      env: makeValidCoreEnv({
        AUTONOMOUS_INGEST_KEY: "reemplazar_con_clave_privada_compartida_de_64_hex",
      }),
    },
    {
      label: "UNSUBSCRIBE_SECRET corta",
      env: makeValidCoreEnv({ UNSUBSCRIBE_SECRET: "short" }),
    },
  ];

  for (const c of cases) {
    for (const flags of [
      { strict: false, dryRun: false },
      { strict: true, dryRun: false },
      { strict: false, dryRun: true },
    ]) {
      const report = evaluateProdReadiness({
        env: c.env,
        catalogConfig: fixture.catalogConfig,
        existingDemos: fixture.existingDemos,
        ...flags,
      });
      assert.equal(report.coreOk, false, `${c.label} debe marcar coreOk=false`);
      assert.equal(report.exitCode, 1, `${c.label} debe devolver exitCode=1`);
    }
  }
});

test("T64-S1.3: Enmascaramiento total sin filtrar valores ni fragmentos de 8 caracteres en reporte o JSON", () => {
  const fixture = makeValidCatalogFixture();
  const canaries = {
    CLOUDFLARE_API_TOKEN: "CANARY_CF_TOKEN_9911223344",
    UNSUBSCRIBE_SECRET: "CANARY_HMAC_77665544332211009988776655443322",
    AUTONOMOUS_INGEST_KEY: "CANARY_INGEST_11223344556677889900112233445566",
    ZOHO_SMTP_PASS: "CANARY_ZOHO_PASS_55443322",
    RESEND_API_KEY: "CANARY_RESEND_44332211",
    SUPABASE_SERVICE_ROLE_KEY: "CANARY_SUPA_SVC_8877665544",
  };

  const report = evaluateProdReadiness({
    env: makeValidCoreEnv(canaries),
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
  });

  const outputs = [
    JSON.stringify(report),
    formatReadinessReport(report, { json: false }),
    formatReadinessReport(report, { json: true }),
  ];

  const canaryFragments = Object.values(canaries).flatMap((val) => {
    const frags = [val];
    for (let i = 0; i <= val.length - 8; i += 4) {
      frags.push(val.slice(i, i + 8));
    }
    return frags;
  });

  for (const out of outputs) {
    for (const frag of canaryFragments) {
      assert.equal(
        out.includes(frag),
        false,
        `La salida expuso fragmento sensible (${frag.slice(0, 4)}...)`
      );
    }
  }
});

function makeFullValidEnv(overrides = {}) {
  return {
    ...makeValidCoreEnv(),
    ZOHO_SMTP_HOST: "smtp.zoho.com",
    ZOHO_SMTP_PORT: "465",
    ZOHO_SMTP_USER: "juanma@nexobow.site",
    ZOHO_SMTP_PASS: "zoho_app_pass_valid_123456",
    ZOHO_FROM_NAME: "Juanma Merodio · NexoBow",
    RESEND_API_KEY: "re_valid_test_key_1234567890",
    RESEND_FROM_EMAIL: "NexoBow <hola@nexobow.site>",
    PUBLIC_GA_MEASUREMENT_ID: "G-TEST123456",
    PUBLIC_GOOGLE_SITE_VERIFICATION: "google_site_verify_token_abc",
    ELEVENLABS_API_KEY: "sk_valid_elevenlabs_key_1234567890",
    ELEVENLABS_VOICE_ID: "voice_id_valid_123456",
    ...overrides,
  };
}

test("T64-S2.1: runProdReadiness respeta --dry-run (omite probe) y propaga fallos de probe en --strict (exitCode 2)", async () => {
  const fixture = makeValidCatalogFixture();
  let probeCalls = 0;

  const dryReport = await runProdReadiness({
    env: makeValidCoreEnv(),
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    dryRun: true,
    strict: false,
    probe: async () => {
      probeCalls += 1;
      return [{ ok: false, name: "should_not_run" }];
    },
  });
  assert.equal(probeCalls, 0, "--dry-run no debe invocar probes remotos");
  assert.equal(dryReport.probes.skipped, true);
  assert.equal(dryReport.probes.reason, "dry-run");
  assert.deepEqual(dryReport.probes.results, []);
  assert.equal(dryReport.exitCode, 0);

  const failingProbeReport = await runProdReadiness({
    env: makeFullValidEnv(),
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    dryRun: false,
    strict: true,
    probe: async () => [{ ok: false, name: "supabase_tables", detail: "falta active_clients" }],
  });
  assert.equal(failingProbeReport.probes.skipped, false);
  assert.equal(failingProbeReport.probes.results[0].ok, false);
  assert.equal(failingProbeReport.exitCode, 2);

  const passingProbeReport = await runProdReadiness({
    env: makeFullValidEnv(),
    catalogConfig: fixture.catalogConfig,
    existingDemos: fixture.existingDemos,
    dryRun: false,
    strict: true,
    probe: async () => [{ ok: true, name: "supabase_tables", detail: "8/8 tablas" }],
  });
  assert.equal(passingProbeReport.probes.skipped, false);
  assert.equal(passingProbeReport.probes.results[0].ok, true);
  assert.equal(passingProbeReport.exitCode, 0);
});

test("T64-S2.2: CLI real con --env-file, --dry-run, --strict y --json devuelve 0/1/2 y enmascara credenciales", () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "nexobow-prod-readiness-cli-"));
  try {
    const repoFixture = join(tmpDir, "repo");
    mkdirSync(join(repoFixture, "web", "src", "components"), { recursive: true });
    mkdirSync(join(repoFixture, "clients"), { recursive: true });
    for (const slug of EXPECTED_ACTIVE_DEMOS) {
      writeFileSync(join(repoFixture, "clients", `${slug}.md`), `---\nslug: "${slug}"\n---\n`, "utf8");
      mkdirSync(join(repoFixture, "dist-previews", slug), { recursive: true });
      writeFileSync(join(repoFixture, "dist-previews", slug, "index.html"), "<html></html>", "utf8");
    }

    const fixture = makeValidCatalogFixture();
    writeFileSync(
      join(repoFixture, "web", "src", "config.ts"),
      `export const SITE = ${JSON.stringify(fixture.catalogConfig, null, 2)};\n`,
      "utf8"
    );
    writeFileSync(
      join(repoFixture, "web", "src", "components", "CookieConsentBanner.astro"),
      `<script>if (href.indexOf("preview.nexobow.site") !== -1) {}</script>\n`,
      "utf8"
    );

    const canaryCoreEnvPath = join(tmpDir, "core-only.env");
    const coreEnvLines = Object.entries(
      makeValidCoreEnv({
        UNSUBSCRIBE_SECRET: "CANARY_CLI_HMAC_99887766554433221100998877665544",
        AUTONOMOUS_INGEST_KEY: "CANARY_CLI_INGEST_11002233445566778899001122334455",
      })
    ).map(([k, v]) => `${k}="${v}"`);
    writeFileSync(canaryCoreEnvPath, coreEnvLines.join("\n") + "\n", "utf8");

    const okDry = spawnSync(
      "node",
      [
        "scripts/check-prod-readiness.mjs",
        "--env-file",
        canaryCoreEnvPath,
        "--repo-root",
        repoFixture,
        "--dry-run",
        "--json",
      ],
      { encoding: "utf8" }
    );
    assert.equal(okDry.status, 0, okDry.stderr || okDry.stdout);
    const parsedOk = JSON.parse(okDry.stdout);
    assert.equal(parsedOk.coreOk, true);
    assert.equal(parsedOk.progressiveOk, false);
    assert.equal(parsedOk.probes.skipped, true);
    assert.equal(okDry.stdout.includes("CANARY_CLI_"), false);
    assert.equal(okDry.stderr.includes("CANARY_CLI_"), false);

    const strictMissingOpt = spawnSync(
      "node",
      [
        "scripts/check-prod-readiness.mjs",
        "--env-file",
        canaryCoreEnvPath,
        "--repo-root",
        repoFixture,
        "--strict",
        "--json",
      ],
      { encoding: "utf8" }
    );
    assert.equal(strictMissingOpt.status, 2);

    const incompleteCoreEnvPath = join(tmpDir, "incomplete.env");
    writeFileSync(
      incompleteCoreEnvPath,
      'CLOUDFLARE_API_TOKEN="cf_tok_test"\nUNSUBSCRIBE_SECRET="short"\n',
      "utf8"
    );
    const failCore = spawnSync(
      "node",
      [
        "scripts/check-prod-readiness.mjs",
        "--env-file",
        incompleteCoreEnvPath,
        "--repo-root",
        repoFixture,
        "--dry-run",
        "--json",
      ],
      { encoding: "utf8" }
    );
    assert.equal(failCore.status, 1);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("T64-S3.1: Catálogo real del repositorio alineado (9 demos en dist-previews, demo-nutricionista, Obsidian Authority v2.0.0 y 0 demo-nutri-sofia.pages.dev)", () => {
  const catalog = evaluateCatalogIntegrity({ repoRoot: REPO_ROOT });
  assert.equal(
    catalog.ok,
    true,
    `Desvíos de catálogo detectados:\n${catalog.errors.join("\n")}`
  );
  assert.equal(catalog.checkedDemosCount, 9);
  assert.deepEqual(catalog.missingDemos, []);
});

test("T64-S3.2: Detecta drift sintético de paleta, dominio obsoleto o demo faltante (exitCode 1) y parsea comillas con comentario", () => {
  const parsed = parseDotEnvContent('SUPABASE_SERVICE_ROLE_KEY="tok_abc_123" # nota local\n');
  assert.equal(parsed.SUPABASE_SERVICE_ROLE_KEY, "tok_abc_123");

  const baseFixture = makeValidCatalogFixture();
  const oldPaletteCfg = structuredClone(baseFixture.catalogConfig);
  oldPaletteCfg.templateCatalog[3].palette = ["#090D16", "#F1F5F9", "#D97706"];

  const driftPalette = evaluateProdReadiness({
    env: makeValidCoreEnv(),
    catalogConfig: oldPaletteCfg,
    existingDemos: baseFixture.existingDemos,
  });
  assert.equal(driftPalette.catalog.ok, false);
  assert.equal(driftPalette.exitCode, 1);

  const deadHostCfg = structuredClone(baseFixture.catalogConfig);
  deadHostCfg.demoLiveUrl = "https://demo-nutri-sofia.pages.dev/";
  const driftDeadHost = evaluateProdReadiness({
    env: makeValidCoreEnv(),
    catalogConfig: deadHostCfg,
    existingDemos: baseFixture.existingDemos,
  });
  assert.equal(driftDeadHost.catalog.ok, false);
  assert.equal(driftDeadHost.exitCode, 1);

  const missingDemo = evaluateProdReadiness({
    env: makeValidCoreEnv(),
    catalogConfig: baseFixture.catalogConfig,
    existingDemos: baseFixture.existingDemos.filter((s) => s !== "demo-nutricionista"),
  });
  assert.equal(missingDemo.catalog.ok, false);
  assert.equal(missingDemo.exitCode, 1);
});

test("T64-S4: Wizard bash (scripts/wizard-prod-setup.sh) y checklist GBP cumplen estándar wizard y humanización", () => {
  const wizardPath = join(REPO_ROOT, "scripts", "wizard-prod-setup.sh");
  const templatePath = join(REPO_ROOT, ".agents", "skills", "wizard", "template.sh");
  const checklistPath = join(REPO_ROOT, "docs", "google-business-profile-checklist.md");

  assert.ok(statSync(wizardPath).isFile(), "Debe existir scripts/wizard-prod-setup.sh");
  assert.notEqual(
    statSync(wizardPath).mode & 0o111,
    0,
    "scripts/wizard-prod-setup.sh debe tener permiso ejecutable (+x)"
  );

  const bashCheck = spawnSync("bash", ["-n", wizardPath], { encoding: "utf8" });
  assert.equal(bashCheck.status, 0, `Error de sintaxis bash: ${bashCheck.stderr}`);

  const wizardContent = readFileSync(wizardPath, "utf8");
  const templateContent = readFileSync(templatePath, "utf8");
  const stagesMarker = "# STAGES:";
  const templateMarkerIdx = templateContent.indexOf(stagesMarker);
  assert.notEqual(templateMarkerIdx, -1, "El template wizard debe contener marcador # STAGES:");
  const templateHeaderEnd = templateContent.indexOf("\nrun_wizard()", templateMarkerIdx);
  const expectedLibraryPrefix = templateContent.slice(0, templateHeaderEnd);
  assert.equal(
    wizardContent.startsWith(expectedLibraryPrefix),
    true,
    "La librería del wizard sobre el marcador # STAGES: debe copiarse verbatim sin ediciones manuales"
  );

  assert.match(wizardContent, /\bTOTAL_STAGES=5\b/);
  const stageCalls = wizardContent.match(/^\s*stage\s+"/gm) || [];
  assert.equal(stageCalls.length, 5, "El wizard debe declarar exactamente 5 etapas con stage");

  for (const requiredToken of [
    "UNSUBSCRIBE_SECRET",
    "AUTONOMOUS_INGEST_KEY",
    "nexobow-previews",
    "henpyuwguwvflhgbxmvn",
    "20261121000000_active_clients_and_autonomous_events.sql",
    "docs/google-business-profile-checklist.md",
    "PUBLIC_GOOGLE_SITE_VERIFICATION",
  ]) {
    assert.ok(
      wizardContent.includes(requiredToken),
      `El wizard debe cubrir ${requiredToken}`
    );
  }

  const checklistContent = readFileSync(checklistPath, "utf8");
  assert.ok(
    checklistContent.includes("scripts/wizard-prod-setup.sh"),
    "El checklist GBP debe referenciar scripts/wizard-prod-setup.sh"
  );
  assert.ok(
    checklistContent.includes("npm run check:prod"),
    "El checklist GBP debe referenciar npm run check:prod"
  );
  assert.match(
    checklistContent,
    /gsheets.*gcalendar|gcalendar.*gsheets/i,
    "El checklist GBP debe documentar que no requiere reconectar gsheets/gcalendar"
  );

  // Patrones de Ticket #55 construidos por fragmentos para cumplir con copy-humanization.test.mjs
  const forbiddenHumanizationGuards = [
    new RegExp(["si" + "lla", "vac[ií]a"].join("\\s+"), "i"),
    new RegExp(["si" + "llas", "vac[ií]as"].join("\\s+"), "i"),
    new RegExp(["an" + "ti-si" + "lla", "vac[ií]a"].join("\\s+"), "i"),
    new RegExp("ce" + "ro-" + "secre" + "taria", "i"),
    new RegExp(["esta" + "llar", "tu", "agenda"].join("\\s+"), "i"),
    new RegExp("\\b" + "revoluc" + "ionario\\b", "i"),
    new RegExp("\\b" + "secr" + "etos\\b", "i"),
    new RegExp("\\b" + "disrup" + "tivo\\b", "i"),
  ];
  for (const guardRe of forbiddenHumanizationGuards) {
    assert.doesNotMatch(
      wizardContent,
      guardRe,
      "El wizard no debe contener expresiones prohibidas (usar credenciales/claves privadas)"
    );
    assert.doesNotMatch(
      checklistContent,
      guardRe,
      "El checklist GBP no debe contener expresiones prohibidas"
    );
  }
});
