#!/usr/bin/env node
// scripts/install-git-hooks.mjs — Instalador opt-in del hook pre-commit local de NexoBow (Ticket #67)
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PRE_COMMIT_MARKER = "# nexobow-managed-pre-commit-v1";

/**
 * Devuelve el script bash del hook pre-commit para validación rápida local.
 */
export function buildPreCommitHookScript() {
  return [
    "#!/usr/bin/env bash",
    PRE_COMMIT_MARKER,
    "set -euo pipefail",
    "",
    'echo "[NexoBow pre-commit] Ejecutando suites de templates y guardias de humanización..."',
    "npm run test:templates",
    "node --test tests/copy-humanization.test.mjs",
    "",
    'staged_web=$(git diff --cached --name-only -- web/ || true)',
    'if [ -n "$staged_web" ]; then',
    '  echo "[NexoBow pre-commit] Cambios detectados en web/: ejecutando audit-site web..."',
    "  node scripts/audit-site.mjs web",
    "fi",
    "",
  ].join("\n");
}

/**
 * Instala el hook pre-commit gestionado sin sobrescribir hooks personalizados ajenos salvo `--force`.
 */
export function installPreCommitHook({
  gitDir = join(REPO_ROOT, ".git"),
  force = false,
  dryRun = false,
} = {}) {
  const hooksDir = join(gitDir, "hooks");
  const hookPath = join(hooksDir, "pre-commit");

  if (!existsSync(gitDir)) {
    return { installed: false, dryRun, reason: "missing-git-dir", hookPath };
  }

  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, "utf8");
    if (!existing.includes(PRE_COMMIT_MARKER) && !force) {
      return { installed: false, dryRun, reason: "existing-custom-hook", hookPath };
    }
  }

  if (dryRun) {
    return { installed: false, dryRun: true, reason: "dry-run", hookPath };
  }

  mkdirSync(hooksDir, { recursive: true });
  writeFileSync(hookPath, buildPreCommitHookScript(), "utf8");
  chmodSync(hookPath, 0o755);

  return { installed: true, dryRun: false, hookPath };
}

/**
 * Desinstala únicamente el hook pre-commit gestionado por NexoBow.
 */
export function uninstallPreCommitHook({ gitDir = join(REPO_ROOT, ".git") } = {}) {
  const hookPath = join(gitDir, "hooks", "pre-commit");
  if (!existsSync(hookPath)) {
    return { removed: false, reason: "not-found", hookPath };
  }

  const existing = readFileSync(hookPath, "utf8");
  if (!existing.includes(PRE_COMMIT_MARKER)) {
    return { removed: false, reason: "existing-custom-hook", hookPath };
  }

  rmSync(hookPath, { force: true });
  return { removed: true, hookPath };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const force = args.has("--force");
  const uninstall = args.has("--uninstall");

  if (uninstall) {
    const res = uninstallPreCommitHook();
    if (res.removed) {
      console.log(`\x1b[32m[hooks] ✓\x1b[0m Hook pre-commit removido: ${res.hookPath}`);
      process.exit(0);
    }
    console.log(`[hooks] Sin cambios (${res.reason}): ${res.hookPath}`);
    process.exit(res.reason === "existing-custom-hook" ? 1 : 0);
  }

  const res = installPreCommitHook({ force, dryRun });
  if (res.installed) {
    console.log(`\x1b[32m[hooks] ✓\x1b[0m Hook pre-commit instalado en ${res.hookPath}`);
    process.exit(0);
  }
  if (res.dryRun) {
    console.log(`[hooks DRY-RUN] Se instalaría el hook pre-commit en ${res.hookPath}`);
    process.exit(0);
  }
  console.error(
    `\x1b[31m[hooks ERROR]\x1b[0m No se instaló (${res.reason}) en ${res.hookPath}. Usá --force si querés reemplazar un hook existente.`
  );
  process.exit(1);
}
