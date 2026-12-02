// tests/helpers/web-dist.mjs — Helper único cross-process de lock y compilación memoizada para web/dist
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const WEB_DIR = join(REPO_ROOT, "web");
export const WEB_DIST_DIR = join(WEB_DIR, "dist");
export const WEB_BUILD_STAMP_FILE = join(WEB_DIST_DIR, ".nexobow-build-stamp.json");
export const WEB_DIST_LOCK_DIR = join(tmpdir(), "nexobow-web-dist.lock");

export const REQUIRED_WEB_DIST_FILES = [
  "index.html",
  "terminos/index.html",
  "privacidad/index.html",
  "solicitud-enviada/index.html",
  "baja-email/index.html",
  "admin/index.html",
  "admin/clients/index.html",
  "sitemap.xml",
  "robots.txt",
  "_headers",
  "llms.txt",
];

const STAMP_SKIP_DIRS = new Set(["node_modules", "dist", ".astro", ".vite"]);
const WEB_ROOT_CONFIG_FILES = [
  "astro.config.mjs",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
];

function parsePublicDotEnv(content) {
  const out = {};
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key.startsWith("PUBLIC_")) continue;
    let val = line.slice(eqIndex + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const commentIdx = val.indexOf(" #");
      if (commentIdx !== -1) val = val.slice(0, commentIdx).trim();
    }
    out[key] = val;
  }
  return out;
}

function mergePublicVars(target, source) {
  for (const [key, val] of Object.entries(source || {})) {
    if (key.startsWith("PUBLIC_")) {
      target[key] = String(val ?? "");
    }
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === "ESRCH") return false;
    return true;
  }
}

function tryReadLockOwner(lockDir) {
  try {
    const raw = readFileSync(join(lockDir, "owner.json"), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Adquiere un lock de directorio atómico sobre `nexobow-web-dist.lock` con recuperación rápida ante PIDs muertos.
 */
export function acquireWebDistLock({
  lockDir = WEB_DIST_LOCK_DIR,
  timeoutMs = 180_000,
  staleMs = 180_000,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  const waitView = new Int32Array(new SharedArrayBuffer(4));

  while (true) {
    try {
      mkdirSync(lockDir);
      try {
        writeFileSync(
          join(lockDir, "owner.json"),
          JSON.stringify({ pid: process.pid, acquiredAt: Date.now() }),
          "utf8"
        );
      } catch {
        // Mejor esfuerzo; la existencia del directorio ya protege el lock
      }

      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          rmSync(lockDir, { recursive: true, force: true });
        } catch {
          // Ignorar errores al limpiar lock
        }
      };
    } catch (err) {
      if (err && err.code !== "EEXIST") throw err;

      const owner = tryReadLockOwner(lockDir);
      if (owner && Number.isInteger(owner.pid) && owner.pid !== process.pid && !isProcessAlive(owner.pid)) {
        try {
          rmSync(lockDir, { recursive: true, force: true });
          continue;
        } catch {
          // Reintentar en la siguiente iteración
        }
      }

      try {
        if (Date.now() - statSync(lockDir).mtimeMs > staleMs) {
          rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // El lock pudo haberse liberado en paralelo
      }

      if (Date.now() > deadline) {
        throw new Error("Timeout esperando lock de web/dist");
      }
      Atomics.wait(waitView, 0, 0, 100);
    }
  }
}

function collectSourceFilesSorted(dirPath, out = []) {
  if (!existsSync(dirPath)) return out;
  for (const entry of readdirSync(dirPath)) {
    if (STAMP_SKIP_DIRS.has(entry)) continue;
    const full = join(dirPath, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectSourceFilesSorted(full, out);
    } else if (st.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function comparePosixPath(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Calcula una firma SHA-256 determinista sobre las fuentes de `web/` y variables `PUBLIC_*`.
 */
export function computeWebBuildStamp({ webDir = WEB_DIR, env = process.env } = {}) {
  const candidateFiles = [
    ...collectSourceFilesSorted(join(webDir, "src")),
    ...collectSourceFilesSorted(join(webDir, "public")),
  ];

  for (const rootFile of WEB_ROOT_CONFIG_FILES) {
    const fullPath = join(webDir, rootFile);
    if (existsSync(fullPath) && statSync(fullPath).isFile()) {
      candidateFiles.push(fullPath);
    }
  }

  const normalizedEntries = candidateFiles
    .map((absPath) => ({
      absPath,
      relPosix: relative(webDir, absPath).replace(/\\/g, "/"),
    }))
    .sort((a, b) => comparePosixPath(a.relPosix, b.relPosix));

  const dotEnvPath = join(webDir, ".env");
  const dotEnvVars =
    existsSync(dotEnvPath) && statSync(dotEnvPath).isFile()
      ? parsePublicDotEnv(readFileSync(dotEnvPath, "utf8"))
      : {};
  const effectivePublicEnv = {};
  mergePublicVars(effectivePublicEnv, dotEnvVars);
  mergePublicVars(effectivePublicEnv, env);

  const envHasher = createHash("sha256");
  const publicKeys = Object.keys(effectivePublicEnv).sort(comparePosixPath);
  for (const key of publicKeys) {
    envHasher.update(`${key}=${effectivePublicEnv[key]}\0`);
  }
  const publicEnvFingerprint = envHasher.digest("hex");

  const sourceHasher = createHash("sha256");
  for (const entry of normalizedEntries) {
    sourceHasher.update(entry.relPosix);
    sourceHasher.update("\0");
    sourceHasher.update(readFileSync(entry.absPath));
    sourceHasher.update("\0");
  }
  sourceHasher.update("PUBLIC_ENV:");
  sourceHasher.update(publicEnvFingerprint);

  return {
    fingerprint: sourceHasher.digest("hex"),
    fileCount: normalizedEntries.length,
    publicEnvFingerprint,
  };
}

export function getMissingWebDistOutputs(
  distDir = WEB_DIST_DIR,
  requiredFiles = REQUIRED_WEB_DIST_FILES
) {
  if (!existsSync(distDir)) return [...requiredFiles, "_astro/"];
  const missing = requiredFiles.filter((rel) => !existsSync(join(distDir, rel)));
  if (!existsSync(join(distDir, "_astro"))) {
    missing.push("_astro/");
  }
  return missing;
}

export function hasRequiredWebDistOutputs(
  distDir = WEB_DIST_DIR,
  requiredFiles = REQUIRED_WEB_DIST_FILES
) {
  return getMissingWebDistOutputs(distDir, requiredFiles).length === 0;
}

export function readWebBuildStamp(distDir = WEB_DIST_DIR) {
  const stampPath = join(distDir, ".nexobow-build-stamp.json");
  if (!existsSync(stampPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(stampPath, "utf8"));
    return parsed && typeof parsed.fingerprint === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeWebBuildStampAtomic(distDir, stampPayload) {
  mkdirSync(distDir, { recursive: true });
  const targetPath = join(distDir, ".nexobow-build-stamp.json");
  const tmpPath = join(distDir, `.nexobow-build-stamp.${process.pid}.${Date.now()}.tmp`);
  const safePayload = {
    version: 1,
    fingerprint: String(stampPayload.fingerprint),
    fileCount: Number(stampPayload.fileCount || 0),
    builtAt: new Date().toISOString(),
  };
  writeFileSync(tmpPath, JSON.stringify(safePayload, null, 2) + "\n", "utf8");
  renameSync(tmpPath, targetPath);
  return targetPath;
}

/**
 * Compila `web/dist` una única vez por conjunto de fuentes sin cambios entre subprocesos.
 */
export function ensureWebDistBuiltOnce({
  webDir = WEB_DIR,
  distDir = join(webDir, "dist"),
  lockDir = WEB_DIST_LOCK_DIR,
  force = false,
  alreadyLocked = false,
  env = process.env,
  requiredFiles = REQUIRED_WEB_DIST_FILES,
  buildRunner = null,
} = {}) {
  const releaseLock = alreadyLocked ? () => {} : acquireWebDistLock({ lockDir });

  try {
    const stamp = computeWebBuildStamp({ webDir, env });
    const existingStamp = readWebBuildStamp(distDir);

    if (
      !force &&
      existingStamp?.fingerprint === stamp.fingerprint &&
      hasRequiredWebDistOutputs(distDir, requiredFiles)
    ) {
      return {
        rebuilt: false,
        cached: true,
        fingerprint: stamp.fingerprint,
        distDir,
        status: 0,
        stdout: "",
        stderr: "",
      };
    }

    const res =
      typeof buildRunner === "function"
        ? buildRunner({ webDir, distDir, env })
        : spawnSync("npm", ["run", "build"], {
            cwd: webDir,
            encoding: "utf8",
            env,
            shell: process.platform === "win32",
          });

    if (!res || res.status !== 0) {
      const detail = [res?.stderr, res?.stdout].filter(Boolean).join("\n").trim();
      throw new Error(
        `El build de web/ falló con código ${res?.status ?? "desconocido"}${detail ? `:\n${detail}` : ""}`
      );
    }

    const missingOutputs = getMissingWebDistOutputs(distDir, requiredFiles);
    if (missingOutputs.length > 0) {
      throw new Error(
        `Build de web/ incompleto; faltan artefactos requeridos: ${missingOutputs.join(", ")}`
      );
    }

    writeWebBuildStampAtomic(distDir, stamp);

    return {
      rebuilt: true,
      cached: false,
      fingerprint: stamp.fingerprint,
      distDir,
      status: 0,
      stdout: res.stdout || "",
      stderr: res.stderr || "",
    };
  } finally {
    releaseLock();
  }
}
