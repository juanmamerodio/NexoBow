// tests/test-infra-guardrails.test.mjs — Suite TDD (Ticket #67: Helpers compartidos, Runner de Templates, CI & Hook pre-commit)
import test from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parse as parseYaml } from "yaml";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function createFakeWebFixture(rootDir) {
  const webDir = join(rootDir, "web");
  const srcDir = join(webDir, "src", "pages");
  const publicDir = join(webDir, "public");
  const distDir = join(webDir, "dist");
  const lockDir = join(rootDir, "nexobow-web-dist.lock");

  mkdirSync(srcDir, { recursive: true });
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(join(srcDir, "index.astro"), "<html><body>Hola NexoBow</body></html>\n", "utf8");
  writeFileSync(join(publicDir, "robots.txt"), "User-agent: *\nAllow: /\n", "utf8");
  writeFileSync(join(webDir, "astro.config.mjs"), "export default {};\n", "utf8");
  writeFileSync(join(webDir, "package.json"), JSON.stringify({ name: "fake-web" }), "utf8");

  return { webDir, srcDir, publicDir, distDir, lockDir };
}

function populateRequiredDistFiles(distDir, requiredFiles) {
  for (const rel of requiredFiles) {
    const target = join(distDir, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `<!-- ${rel} -->\n`, "utf8");
  }
  mkdirSync(join(distDir, "_astro"), { recursive: true });
}

test("T67 (Seam 1): tests/helpers/web-dist.mjs — lock con PID muerto y build memoizado cross-process", async (t) => {
  const webDistMod = await import("./helpers/web-dist.mjs");
  const {
    REQUIRED_WEB_DIST_FILES,
    acquireWebDistLock,
    computeWebBuildStamp,
    ensureWebDistBuiltOnce,
    readWebBuildStamp,
  } = webDistMod;

  await t.test("1. acquireWebDistLock crea owner.json, libera idempotente y recupera lock de PID inexistente sin esperar 180s", () => {
    const tmp = mkdtempSync(join(tmpdir(), "t67-lock-"));
    try {
      const lockDir = join(tmp, "nexobow-web-dist.lock");
      const release = acquireWebDistLock({ lockDir, timeoutMs: 2000 });
      assert.equal(existsSync(lockDir), true, "Debe crear el directorio lockDir");
      const ownerPath = join(lockDir, "owner.json");
      assert.equal(existsSync(ownerPath), true, "Debe escribir owner.json dentro del lock");
      const owner = JSON.parse(readFileSync(ownerPath, "utf8"));
      assert.equal(owner.pid, process.pid);
      assert.equal(typeof owner.acquiredAt, "number");

      release();
      release(); // idempotente
      assert.equal(existsSync(lockDir), false, "release() debe eliminar lockDir");

      // Simular lock obsoleto de un proceso muerto (PID 99999999)
      mkdirSync(lockDir, { recursive: true });
      writeFileSync(
        ownerPath,
        JSON.stringify({ pid: 99999999, acquiredAt: Date.now() }),
        "utf8"
      );

      const t0 = Date.now();
      const recoveredRelease = acquireWebDistLock({
        lockDir,
        timeoutMs: 2000,
        staleMs: 180_000,
      });
      const elapsed = Date.now() - t0;
      assert.ok(elapsed < 1000, `Debe recuperar lock de PID muerto de inmediato (tardó ${elapsed}ms)`);
      const nextOwner = JSON.parse(readFileSync(ownerPath, "utf8"));
      assert.equal(nextOwner.pid, process.pid);
      recoveredRelease();
      assert.equal(existsSync(lockDir), false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test("2. computeWebBuildStamp reacciona a cambios en src/, public/ y variables PUBLIC_*", () => {
    const tmp = mkdtempSync(join(tmpdir(), "t67-stamp-"));
    try {
      const { webDir, srcDir, publicDir } = createFakeWebFixture(tmp);
      const baseEnv = { PUBLIC_SUPABASE_URL: "https://uno.supabase.co", PRIVATE_TOKEN: "ignorado" };

      const s1 = computeWebBuildStamp({ webDir, env: baseEnv });
      const s2 = computeWebBuildStamp({
        webDir,
        env: { PUBLIC_SUPABASE_URL: "https://uno.supabase.co", PRIVATE_TOKEN: "distinto" },
      });
      assert.equal(s1.fingerprint, s2.fingerprint, "Variables no-PUBLIC_* no deben alterar la estampa");
      assert.ok(s1.fileCount >= 4);

      writeFileSync(join(srcDir, "index.astro"), "<html><body>Cambio en src</body></html>\n", "utf8");
      const s3 = computeWebBuildStamp({ webDir, env: baseEnv });
      assert.notEqual(s3.fingerprint, s1.fingerprint, "Cambio en web/src/ debe cambiar la estampa");

      writeFileSync(join(publicDir, "robots.txt"), "User-agent: *\nDisallow: /admin/\n", "utf8");
      const s4 = computeWebBuildStamp({ webDir, env: baseEnv });
      assert.notEqual(s4.fingerprint, s3.fingerprint, "Cambio en web/public/ debe cambiar la estampa");

      const s5 = computeWebBuildStamp({
        webDir,
        env: { PUBLIC_SUPABASE_URL: "https://dos.supabase.co" },
      });
      assert.notEqual(s5.fingerprint, s4.fingerprint, "Cambio en PUBLIC_* debe cambiar la estampa");

      // Estabilidad cross-process: .env cargado en process.env vs proceso sin loadEnvFile
      writeFileSync(join(webDir, ".env"), 'PUBLIC_SUPABASE_URL="https://uno.supabase.co"\n', "utf8");
      const withoutLoadedEnv = computeWebBuildStamp({ webDir, env: {} });
      const withLoadedEnv = computeWebBuildStamp({
        webDir,
        env: { PUBLIC_SUPABASE_URL: "https://uno.supabase.co" },
      });
      assert.equal(
        withoutLoadedEnv.fingerprint,
        withLoadedEnv.fingerprint,
        "Estampa debe ser idéntica con o sin process.loadEnvFile('.env')"
      );

      // Cambiar credenciales privadas en .env NO debe invalidar web/dist, pero cambiar PUBLIC_* en .env SÍ
      writeFileSync(
        join(webDir, ".env"),
        'PUBLIC_SUPABASE_URL="https://uno.supabase.co"\nZOHO_SMTP_PASS="cambiada"\n',
        "utf8"
      );
      const afterPrivateDotEnvChange = computeWebBuildStamp({ webDir, env: {} });
      assert.equal(
        afterPrivateDotEnvChange.fingerprint,
        withoutLoadedEnv.fingerprint,
        "Credenciales privadas en .env no deben invalidar el build de web/dist"
      );

      writeFileSync(
        join(webDir, ".env"),
        'PUBLIC_SUPABASE_URL="https://tres.supabase.co"\nZOHO_SMTP_PASS="cambiada"\n',
        "utf8"
      );
      const afterPublicDotEnvChange = computeWebBuildStamp({ webDir, env: {} });
      assert.notEqual(
        afterPublicDotEnvChange.fingerprint,
        withoutLoadedEnv.fingerprint,
        "Cambiar PUBLIC_* en .env sí debe invalidar el build de web/dist"
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  await t.test("3. ensureWebDistBuiltOnce memoiza en disco, invalida al faltar salida o forzar, y propaga fallos liberando el lock", () => {
    const tmp = mkdtempSync(join(tmpdir(), "t67-memo-"));
    try {
      const { webDir, srcDir, distDir, lockDir } = createFakeWebFixture(tmp);
      const env = { PUBLIC_GA_MEASUREMENT_ID: "G-TEST123456" };
      let calls = 0;

      const okRunner = () => {
        calls++;
        populateRequiredDistFiles(distDir, REQUIRED_WEB_DIST_FILES);
        return { status: 0, stdout: "build ok", stderr: "" };
      };

      const first = ensureWebDistBuiltOnce({
        webDir,
        distDir,
        lockDir,
        env,
        buildRunner: okRunner,
      });
      assert.equal(calls, 1);
      assert.equal(first.rebuilt, true);
      assert.equal(first.cached, false);
      assert.equal(existsSync(lockDir), false, "El lock debe quedar liberado tras build");

      const stampObj = readWebBuildStamp(distDir);
      assert.ok(stampObj && stampObj.fingerprint === first.fingerprint);
      const stampRaw = JSON.stringify(stampObj);
      assert.equal(
        stampRaw.includes("G-TEST123456"),
        false,
        "La estampa en disco no debe exponer valores de entorno"
      );

      // 2da llamada sin cambios -> caché
      const second = ensureWebDistBuiltOnce({
        webDir,
        distDir,
        lockDir,
        env,
        buildRunner: okRunner,
      });
      assert.equal(calls, 1, "No debe recompilar si fuentes y salidas están intactas");
      assert.equal(second.rebuilt, false);
      assert.equal(second.cached, true);

      // Falta salida obligatoria -> recompila
      rmSync(join(distDir, "baja-email", "index.html"), { force: true });
      const third = ensureWebDistBuiltOnce({
        webDir,
        distDir,
        lockDir,
        env,
        buildRunner: okRunner,
      });
      assert.equal(calls, 2);
      assert.equal(third.rebuilt, true);
      assert.equal(third.cached, false);

      // Modificación en fuente -> recompila
      writeFileSync(join(srcDir, "index.astro"), "<html><body>Actualizado</body></html>\n", "utf8");
      const fourth = ensureWebDistBuiltOnce({
        webDir,
        distDir,
        lockDir,
        env,
        buildRunner: okRunner,
      });
      assert.equal(calls, 3);
      assert.equal(fourth.rebuilt, true);

      // force: true -> recompila aunque coincida estampa
      const fifth = ensureWebDistBuiltOnce({
        webDir,
        distDir,
        lockDir,
        env,
        force: true,
        buildRunner: okRunner,
      });
      assert.equal(calls, 4);
      assert.equal(fifth.rebuilt, true);

      // Fallo de build -> lanza error y libera el lock
      assert.throws(
        () =>
          ensureWebDistBuiltOnce({
            webDir,
            distDir,
            lockDir,
            env,
            force: true,
            buildRunner: () => ({ status: 1, stdout: "", stderr: "astro build failed" }),
          }),
        /astro build failed/i
      );
      assert.equal(existsSync(lockDir), false, "El lock debe liberarse incluso cuando falla el build");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

test("T67 (Seam 2): tests/helpers/humanization-guards.mjs — fuente única sin duplicación en tests/*.test.mjs", async (t) => {
  const guardsMod = await import("./helpers/humanization-guards.mjs");
  const {
    HUMANIZATION_GUARDS,
    FORBIDDEN_PATTERNS,
    GOOGLE_PROHIBITED_INCENTIVES_RE,
    collectHumanizationHits,
    collectHumanizationFiles,
    scanFilesForHumanization,
    assertHumanizedText,
  } = guardsMod;

  await t.test("1. Exporta los 8 patrones, detecta frases construidas sintéticamente y aprueba copy +40 limpio", () => {
    assert.equal(HUMANIZATION_GUARDS.length, 8);
    assert.equal(FORBIDDEN_PATTERNS.length, 8);
    assert.ok(GOOGLE_PROHIBITED_INCENTIVES_RE instanceof RegExp);
    assert.equal(typeof collectHumanizationFiles, "function");
    assert.equal(typeof scanFilesForHumanization, "function");
    assert.equal(typeof assertHumanizedText, "function");

    const syntheticBad = [
      "Línea uno limpia en español argentino.",
      `Oferta con ${"si" + "lla"} ${"vac" + "ía"} y enfoque ${"disrup" + "tivo"}.`,
    ].join("\n");

    const hits = collectHumanizationHits(syntheticBad, "fixture.txt");
    assert.equal(hits.length, 2);
    assert.ok(hits[0].startsWith("fixture.txt:2 "));
    assert.ok(hits[1].startsWith("fixture.txt:2 "));

    const cleanText = "Turnos ordenados por WhatsApp para consultorios médicos y estudios jurídicos.";
    assert.deepEqual(collectHumanizationHits(cleanText, "clean.txt"), []);
    assert.doesNotThrow(() => assertHumanizedText(cleanText, "clean.txt"));
    assert.throws(() => assertHumanizedText(syntheticBad, "fixture.txt"));
  });

  await t.test("2. Guardrail anti-regresión: 0 copias locales de acquireWebDistLock o guardias de humanización en tests/*.test.mjs", () => {
    const testsDir = join(REPO_ROOT, "tests");
    const testFiles = readdirSync(testsDir).filter((name) => name.endsWith(".test.mjs"));
    assert.ok(testFiles.length >= 30);

    const localLockDeclRe =
      /^\s*(?:(?:async\s+)?function\s+acquireWebDistLock\s*\(|(?:const|let|var)\s+acquireWebDistLock\s*=)/m;
    const localGuardDeclRe =
      /^\s*(?:const|let|var)\s+(?:HUMANIZATION_GUARDS|FORBIDDEN_PATTERNS)\s*=/m;
    const offenders = [];

    for (const fileName of testFiles) {
      const content = readFileSync(join(testsDir, fileName), "utf8");
      if (localLockDeclRe.test(content)) {
        offenders.push(`${fileName}: declara acquireWebDistLock local`);
      }
      if (localGuardDeclRe.test(content)) {
        offenders.push(`${fileName}: declara HUMANIZATION_GUARDS/FORBIDDEN_PATTERNS local`);
      }
    }

    assert.deepEqual(
      offenders,
      [],
      `Se detectaron definiciones duplicadas en tests/:\n${offenders.join("\n")}`
    );
  });
});

test("T67 (Seam 3): scripts/run-template-tests.mjs y scripts de package.json ejecutan las 20 suites de templates", async () => {
  const runnerMod = await import("../scripts/run-template-tests.mjs");
  const { discoverTemplateTestSuites, runTemplateTests } = runnerMod;

  const discovered = discoverTemplateTestSuites(join(REPO_ROOT, "templates"));
  assert.deepEqual(discovered.templates, [
    "abogado",
    "clinica",
    "construccion",
    "corporativo",
    "deportes",
    "dermatologia",
    "nutricionista",
    "producto",
    "propiedades",
    "tech",
  ]);
  assert.equal(discovered.files.length, 20, "Debe descubrir exactamente 20 suites (*.test.ts) en templates/");

  const abogadoOnly = runTemplateTests({
    templatesDir: join(REPO_ROOT, "templates"),
    filterTemplate: "abogado",
    json: true,
  });
  assert.equal(abogadoOnly.ok, true);
  assert.equal(abogadoOnly.exitCode, 0);
  assert.equal(abogadoOnly.suiteFilesCount, 2);
  assert.deepEqual(abogadoOnly.templates, ["abogado"]);

  const failedRun = runTemplateTests({
    templatesDir: join(REPO_ROOT, "templates"),
    runner: () => ({ status: 1, stdout: "", stderr: "template failure" }),
    json: true,
  });
  assert.equal(failedRun.ok, false);
  assert.equal(failedRun.exitCode, 1);

  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts.test, "node --test --test-concurrency=1 tests/*.test.mjs");
  assert.equal(pkg.scripts["test:templates"], "node scripts/run-template-tests.mjs");
  assert.equal(
    pkg.scripts.check,
    "npm test && npm run test:templates && node scripts/audit-site.mjs web"
  );
  assert.equal(pkg.scripts["hooks:install"], "node scripts/install-git-hooks.mjs");
});

test("T67 (Seam 4): .github/workflows/ci.yml y scripts/install-git-hooks.mjs cumplen guardrails y humanización", async () => {
  const { collectHumanizationHits } = await import("./helpers/humanization-guards.mjs");

  const ciPath = join(REPO_ROOT, ".github", "workflows", "ci.yml");
  assert.equal(existsSync(ciPath), true, "Debe existir .github/workflows/ci.yml");
  const ciRaw = readFileSync(ciPath, "utf8");
  assert.deepEqual(
    collectHumanizationHits(ciRaw, ".github/workflows/ci.yml"),
    [],
    "ci.yml no debe contener expresiones prohibidas"
  );

  const ciDoc = parseYaml(ciRaw);
  assert.equal(ciDoc.permissions?.contents, "read");
  assert.deepEqual(ciDoc.on?.push?.branches, ["main"]);
  assert.deepEqual(ciDoc.on?.pull_request?.branches, ["main"]);

  const checkJob = ciDoc.jobs?.check;
  assert.ok(checkJob, "ci.yml debe definir job check");
  const steps = checkJob.steps || [];
  const checkoutStep = steps.find((s) => String(s.uses || "").startsWith("actions/checkout@v4"));
  assert.ok(checkoutStep, "ci.yml debe usar actions/checkout@v4");
  assert.equal(checkoutStep.with?.["fetch-depth"], 0, "Debe usar fetch-depth: 0 para leer tags template/*");

  const nodeStep = steps.find((s) => String(s.uses || "").startsWith("actions/setup-node@v4"));
  assert.ok(nodeStep, "ci.yml debe usar actions/setup-node@v4");
  assert.equal(String(nodeStep.with?.["node-version"]), "22");

  const allRuns = steps
    .map((s) => String(s.run || ""))
    .filter(Boolean)
    .join("\n");
  for (const requiredCmd of [
    "npm ci",
    "npm --prefix web ci",
    "npm --prefix templates/clinica ci",
    "npm --prefix templates/nutricionista ci",
    "npm run check",
  ]) {
    assert.ok(allRuns.includes(requiredCmd), `ci.yml debe ejecutar ${requiredCmd}`);
  }

  // Hook pre-commit opt-in en directorio .git temporal
  const hooksMod = await import("../scripts/install-git-hooks.mjs");
  const {
    PRE_COMMIT_MARKER,
    buildPreCommitHookScript,
    installPreCommitHook,
    uninstallPreCommitHook,
  } = hooksMod;

  const hookScript = buildPreCommitHookScript();
  assert.ok(hookScript.includes(PRE_COMMIT_MARKER));
  assert.deepEqual(collectHumanizationHits(hookScript, "pre-commit"), []);

  const tmpGitRoot = mkdtempSync(join(tmpdir(), "t67-hooks-"));
  try {
    const fakeGitDir = join(tmpGitRoot, ".git");
    mkdirSync(join(fakeGitDir, "hooks"), { recursive: true });
    const hookFile = join(fakeGitDir, "hooks", "pre-commit");

    const dryRes = installPreCommitHook({ gitDir: fakeGitDir, dryRun: true });
    assert.equal(dryRes.dryRun, true);
    assert.equal(existsSync(hookFile), false, "dryRun no debe escribir archivos");

    const installRes = installPreCommitHook({ gitDir: fakeGitDir });
    assert.equal(installRes.installed, true);
    assert.equal(existsSync(hookFile), true);
    assert.notEqual(statSync(hookFile).mode & 0o111, 0, "El hook pre-commit debe ser ejecutable");

    const bashCheck = spawnSync("bash", ["-n", hookFile], { encoding: "utf8" });
    assert.equal(bashCheck.status, 0, `Error de sintaxis bash en hook: ${bashCheck.stderr}`);

    // Hook personalizado ajeno: no se sobreescribe sin --force
    writeFileSync(hookFile, "#!/usr/bin/env bash\necho custom\n", "utf8");
    chmodSync(hookFile, 0o755);

    const blocked = installPreCommitHook({ gitDir: fakeGitDir });
    assert.equal(blocked.installed, false);
    assert.equal(blocked.reason, "existing-custom-hook");

    const keptCustom = uninstallPreCommitHook({ gitDir: fakeGitDir });
    assert.equal(keptCustom.removed, false);
    assert.equal(existsSync(hookFile), true, "No debe borrar hooks ajenos sin marcador");

    // Con force: true reemplaza y luego uninstall lo borra limpio
    const forced = installPreCommitHook({ gitDir: fakeGitDir, force: true });
    assert.equal(forced.installed, true);
    assert.ok(readFileSync(hookFile, "utf8").includes(PRE_COMMIT_MARKER));

    const removed = uninstallPreCommitHook({ gitDir: fakeGitDir });
    assert.equal(removed.removed, true);
    assert.equal(existsSync(hookFile), false);
  } finally {
    rmSync(tmpGitRoot, { recursive: true, force: true });
  }
});
