#!/usr/bin/env node
// scripts/run-template-tests.mjs — Runner unificado para las suites de prueba dentro de templates/*/tests/ (Ticket #67)
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEST_FILE_RE = /\.test\.(ts|mts|js|mjs)$/i;
const compareAscii = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Descubre en orden determinista todas las suites alojadas en cada carpeta de tests bajo templates.
 */
export function discoverTemplateTestSuites(templatesDir = join(REPO_ROOT, "templates")) {
  if (!existsSync(templatesDir)) {
    return { templates: [], files: [], suitesByTemplate: {} };
  }

  const templateEntries = readdirSync(templatesDir)
    .filter((name) => {
      const full = join(templatesDir, name);
      return statSync(full).isDirectory() && existsSync(join(full, "tests"));
    })
    .sort(compareAscii);

  const templates = [];
  const files = [];
  const suitesByTemplate = {};

  for (const tplName of templateEntries) {
    const testsDir = join(templatesDir, tplName, "tests");
    const suiteFiles = readdirSync(testsDir)
      .filter((entry) => TEST_FILE_RE.test(entry) && statSync(join(testsDir, entry)).isFile())
      .sort(compareAscii)
      .map((entry) => join(testsDir, entry));

    if (suiteFiles.length > 0) {
      templates.push(tplName);
      suitesByTemplate[tplName] = suiteFiles;
      files.push(...suiteFiles);
    }
  }

  return { templates, files, suitesByTemplate };
}

/**
 * Ejecuta las suites de templates en una única invocación de Node con `--experimental-strip-types`.
 */
export function runTemplateTests({
  templatesDir = join(REPO_ROOT, "templates"),
  filterTemplate = null,
  json = false,
  runner = null,
  nodeExec = process.execPath,
} = {}) {
  const discovered = discoverTemplateTestSuites(templatesDir);
  const selectedTemplates = filterTemplate
    ? discovered.templates.filter((name) => name === filterTemplate)
    : discovered.templates;
  const selectedFiles = selectedTemplates.flatMap(
    (name) => discovered.suitesByTemplate[name] || []
  );

  if (selectedFiles.length === 0) {
    const reason = filterTemplate
      ? `No se encontraron suites para el template "${filterTemplate}".`
      : `No se encontraron suites en ${templatesDir}.`;
    return {
      ok: false,
      exitCode: 1,
      templatesCount: 0,
      suiteFilesCount: 0,
      durationMs: 0,
      templates: [],
      files: [],
      stdout: "",
      stderr: reason,
    };
  }

  const args = ["--experimental-strip-types", "--test", ...selectedFiles];
  const start = Date.now();
  const execRes =
    typeof runner === "function"
      ? runner({ nodeExec, args, files: selectedFiles, cwd: REPO_ROOT })
      : spawnSync(nodeExec, args, {
          cwd: REPO_ROOT,
          stdio: json ? "pipe" : "inherit",
          encoding: "utf8",
        });
  const durationMs = Date.now() - start;
  const exitCode = typeof execRes?.status === "number" ? execRes.status : 1;

  return {
    ok: exitCode === 0,
    exitCode,
    templatesCount: selectedTemplates.length,
    suiteFilesCount: selectedFiles.length,
    durationMs,
    templates: selectedTemplates,
    files: selectedFiles,
    stdout: execRes?.stdout || "",
    stderr: execRes?.stderr || "",
  };
}

function parseCliArgs(argv) {
  let filterTemplate = null;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--template" && argv[i + 1]) {
      filterTemplate = argv[i + 1].trim();
      i++;
    } else if (arg.startsWith("--template=")) {
      filterTemplate = arg.slice("--template=".length).trim();
    }
  }
  return { filterTemplate, json };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { filterTemplate, json } = parseCliArgs(process.argv.slice(2));
  const result = runTemplateTests({ filterTemplate, json });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `\x1b[32m[test:templates] ✓\x1b[0m ${result.suiteFilesCount} suites en ${result.templatesCount} templates aprobadas en ${(result.durationMs / 1000).toFixed(2)}s.`
    );
  } else {
    console.error(
      `\x1b[31m[test:templates FALLÓ]\x1b[0m ${result.stderr || `Salida ${result.exitCode} tras ${(result.durationMs / 1000).toFixed(2)}s.`}`
    );
  }
  process.exit(result.exitCode);
}
