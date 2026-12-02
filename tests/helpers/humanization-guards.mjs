// tests/helpers/humanization-guards.mjs — Fuente única de guardarraíles de humanización +40 (Ticket #55 / #67)
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Patrones construidos por fragmentos para no disparar falsos positivos al escanear tests/
export const HUMANIZATION_GUARDS = Object.freeze([
  {
    id: "guard-01",
    label: "si" + "lla vac" + "ía",
    regex: new RegExp(["si" + "lla", "vac[ií]a"].join("\\s+"), "i"),
  },
  {
    id: "guard-02",
    label: "si" + "llas vac" + "ías",
    regex: new RegExp(["si" + "llas", "vac[ií]as"].join("\\s+"), "i"),
  },
  {
    id: "guard-03",
    label: "An" + "ti-Si" + "lla Vac" + "ía",
    regex: new RegExp(["an" + "ti-si" + "lla", "vac[ií]a"].join("\\s+"), "i"),
  },
  {
    id: "guard-04",
    label: "Ce" + "ro-Secre" + "taria",
    regex: new RegExp("ce" + "ro-" + "secre" + "taria", "i"),
  },
  {
    id: "guard-05",
    label: "esta" + "llar tu agenda",
    regex: new RegExp(["esta" + "llar", "tu", "agenda"].join("\\s+"), "i"),
  },
  {
    id: "guard-06",
    label: "revoluc" + "ionario",
    regex: new RegExp("\\b" + "revoluc" + "ionario\\b", "i"),
  },
  {
    id: "guard-07",
    label: "secr" + "etos",
    regex: new RegExp("\\b" + "secr" + "etos\\b", "i"),
  },
  {
    id: "guard-08",
    label: "disrup" + "tivo",
    regex: new RegExp("\\b" + "disrup" + "tivo\\b", "i"),
  },
]);

export const FORBIDDEN_PATTERNS = HUMANIZATION_GUARDS;

export const GOOGLE_PROHIBITED_INCENTIVES_RE =
  /descuento|sorteo|premio|regalo|cup[oó]n|gratis|reintegro|cashback|a cambio de/i;

export const HUMANIZATION_SOURCE_EXT_RE =
  /\.(astro|ts|tsx|mjs|js|json|css|html|yml|yaml|sql|example|md|txt)$/i;

export const HUMANIZATION_SKIP_DIRS = new Set(["node_modules", "dist", ".astro", ".vite"]);

/**
 * Busca expresiones prohibidas línea a línea y devuelve coincidencias formateadas.
 */
export function collectHumanizationHits(text, fileLabel = "<input>") {
  const hits = [];
  const lines = String(text || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const guard of HUMANIZATION_GUARDS) {
      const m = line.match(guard.regex);
      if (m) {
        hits.push(`${fileLabel}:${i + 1} [${guard.label}] -> ${m[0]}`);
      }
    }
  }
  return hits;
}

/**
 * Recolecta archivos fuente auditables dentro de un directorio sin descender a build/deps.
 */
export function collectHumanizationFiles(
  dir,
  { excludeBasenames = new Set(), extRe = HUMANIZATION_SOURCE_EXT_RE } = {}
) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    if (HUMANIZATION_SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectHumanizationFiles(full, { excludeBasenames, extRe }));
    } else if (extRe.test(entry) && !excludeBasenames.has(entry)) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Escanea una lista de archivos y devuelve todas las violaciones de humanización encontradas.
 */
export function scanFilesForHumanization(filePaths, { repoRoot = null } = {}) {
  const hits = [];
  for (const filePath of filePaths) {
    const fileLabel = repoRoot ? relative(repoRoot, filePath) : filePath;
    const content = readFileSync(filePath, "utf8");
    hits.push(...collectHumanizationHits(content, fileLabel));
  }
  return hits;
}

/**
 * Verifica que un texto cumpla el estándar +40 (y opcionalmente sin incentivos prohibidos de Google).
 */
export function assertHumanizedText(
  text,
  label = "<input>",
  { checkGoogleIncentives = false } = {}
) {
  const hits = collectHumanizationHits(text, label);
  assert.deepEqual(
    hits,
    [],
    `${label} contiene expresiones prohibidas de humanización:\n${hits.join("\n")}`
  );
  if (checkGoogleIncentives) {
    assert.doesNotMatch(
      String(text || ""),
      GOOGLE_PROHIBITED_INCENTIVES_RE,
      `${label} no debe prometer incentivos económicos prohibidos por Google`
    );
  }
}
