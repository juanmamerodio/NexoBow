#!/usr/bin/env node
// scripts/lead-lifecycle.mjs
// Motor de Ciclo de Vida y Expiración de 7 Días (TTL) conectado a Supabase (con fallback legacy).
// - Normaliza "Sin contactar" a "1. Prospecto Identificado".
// - Renueva +7 días si el estado en Supabase avanzó respecto al .md.
// - Emite alertas de urgencia en los días 5 y 6 de inactividad (<48hs antes de baja).
// - Purga automáticamente /clients/{id}-*.md, /sites/{id}-*, /assets/{id}-* y /dist-previews/{id}-*
//   si lleva >=7 días sin actividad o está "Descartado" (protegiendo _ficha-template.md y demo-*),
//   conservando el registro 90 días en public.leads bajo '6. Descartado' / 'Descartado (Expiró 7d)'.

import { readdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import {
  buildPreviewUrl,
  createSupabaseLeadStore,
  defaultLeadStore,
  normalizeLeadFunnelStatus,
  normalizePhone
} from './sheets-sync.mjs';
import { addDaysToIsoDate } from './generate-client-fiche.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function normalizeDateIsoDay(val = '', fallback = '') {
  const raw = String(val || '').trim();
  if (!raw) return fallback;
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return fallback;
}

export function isProtectedClientIdentifier(nameOrSlug = '') {
  const clean = String(nameOrSlug).trim().toLowerCase().replace(/\.md$/i, '');
  if (!clean) return true;
  if (clean === '_ficha-template' || clean.startsWith('_')) return true;
  if (clean.startsWith('demo-')) return true;
  return false;
}

function getStageRank(status = '') {
  const clean = String(status).trim().toLowerCase();
  const numMatch = clean.match(/^(\d+)/);
  if (numMatch) return Number(numMatch[1]);
  if (clean.includes('cerrado') || clean.includes('activo') || clean.includes('cliente')) return 5;
  if (clean.includes('reuni')) return 3;
  if (clean.includes('contactado') || clean.includes('respond')) return 2;
  return 1;
}

export function diffDays(fromIso, toIso) {
  const from = new Date(`${fromIso}T00:00:00Z`);
  const to = new Date(`${toIso}T00:00:00Z`);
  return Math.round((to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24));
}

export function buildUrgencyWhatsAppLink({ nombre = 'Profesional', whatsapp = '', slug = '' } = {}) {
  const digits = normalizePhone(whatsapp).replace(/\+/g, '');
  const demoUrl = slug ? buildPreviewUrl(slug) : 'tu demo personalizada';
  const msg = `Hola ${nombre}! Te escribo cortito para avisarte que en 48 hs nuestro sistema da de baja automática la demo que armé para tu consultorio (${demoUrl}) para liberar espacio en el servidor. Si querés que la mantengamos activa con los 3 bonos bonificados, avisame por acá.`;
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : '';
}

const STAGE_IDENTIFIED = '1. Prospecto Identificado';
const STAGE_DISCARDED = '6. Descartado';
const EXPIRED_BUSINESS_STATUS = 'Descartado (Expiró 7d)';

function upsertRemoteLookup(remoteById, remoteBySlug, { rowId, slug, rawStatus, businessStatus, lastActivityDay = '' }) {
  const isDiscarded =
    String(rawStatus || '').toLowerCase().includes('descartad') ||
    String(businessStatus || '').toLowerCase().includes('descartad');
  const status = isDiscarded
    ? 'Descartado'
    : normalizeLeadFunnelStatus(rawStatus || STAGE_IDENTIFIED);
  const entry = { rowId, status, lastActivityDay };

  if (Number.isFinite(rowId) && rowId > 0) {
    remoteById.set(rowId, entry);
  }
  if (slug) {
    remoteBySlug.set(String(slug).trim(), entry);
  }
}

function createPendingSyncRecord(item, errorMsg) {
  return {
    id: Number(item.sheet_id || item.id) || 0,
    slug: item.slug,
    targetFunnelStatus: item.targetFunnelStatus,
    targetBusinessStatus: item.targetBusinessStatus,
    error: errorMsg || 'Sin conexión a Supabase'
  };
}

/**
 * Evalúa de forma pura el estado de todos los prospectos locales contra Supabase (y filas legacy).
 */
export function evaluateLeadLifecycle({
  clients = [],
  sheetRows = [],
  supabaseLeads = [],
  today = new Date().toISOString().split('T')[0]
} = {}) {
  const remoteById = new Map();
  const remoteBySlug = new Map();

  for (const row of sheetRows) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const rowId = Number(row[0]);
    const demoUrl = String(row[5] || '').replace(/\/+$/, '');
    const slugMatch = demoUrl.match(/\/([^/?#]+)$/);
    upsertRemoteLookup(remoteById, remoteBySlug, {
      rowId,
      slug: slugMatch ? slugMatch[1] : '',
      rawStatus: String(row[8] || '').trim(),
      businessStatus: String(row[15] || '').trim(),
      lastActivityDay: ''
    });
  }

  for (const lead of supabaseLeads) {
    if (!lead || typeof lead !== 'object') continue;
    upsertRemoteLookup(remoteById, remoteBySlug, {
      rowId: Number(lead.id),
      slug: lead.slug || '',
      rawStatus: String(lead.funnel_status || lead.lead_status || '').trim(),
      businessStatus: String(lead.business_status || '').trim(),
      lastActivityDay: normalizeDateIsoDay(lead.last_activity_at || lead.created_at)
    });
  }

  const active = [];
  const renewed = [];
  const alerts = [];
  const toPurge = [];
  const remoteToExpire = [];
  const skippedProtected = [];
  const localIds = new Set();
  const localSlugs = new Set();

  for (const client of clients) {
    const identifier = client.slug || client.fileName || '';
    if (client.sheet_id && Number(client.sheet_id) > 0) localIds.add(Number(client.sheet_id));
    if (client.slug) localSlugs.add(String(client.slug).trim());

    if (isProtectedClientIdentifier(identifier) || client.estado === 'activo') {
      skippedProtected.push(client);
      continue;
    }

    const remoteMatch =
      (client.sheet_id && remoteById.get(Number(client.sheet_id))) ||
      remoteBySlug.get(client.slug) ||
      null;

    const currentLocalStatus = normalizeLeadFunnelStatus(client.lead_status || STAGE_IDENTIFIED);
    const remoteStatus = remoteMatch ? remoteMatch.status : currentLocalStatus;

    // 1. Si en Supabase/Sheet se marcó como "Descartado", purga inmediata
    if (remoteStatus.toLowerCase().includes('descartado')) {
      toPurge.push({
        ...client,
        lead_status: currentLocalStatus,
        reason: 'Marcado como Descartado en origen de datos',
        sheetStatus: remoteStatus,
        targetFunnelStatus: STAGE_DISCARDED,
        targetBusinessStatus: EXPIRED_BUSINESS_STATUS,
        targetSheetStatus: EXPIRED_BUSINESS_STATUS
      });
      continue;
    }

    // 2. Si el estado remoto avanzó positivamente respecto al archivo .md, renovar +7 días
    const isPositiveChange =
      remoteMatch &&
      remoteStatus &&
      remoteStatus !== currentLocalStatus &&
      getStageRank(remoteStatus) >= getStageRank(currentLocalStatus);

    if (isPositiveChange) {
      const newExpiresAt = addDaysToIsoDate(today, 7);
      renewed.push({
        ...client,
        lead_status: currentLocalStatus,
        previousStatus: currentLocalStatus,
        newStatus: remoteStatus,
        last_activity_at: today,
        expires_at: newExpiresAt
      });
      continue;
    }

    // 3. Evaluar días de inactividad desde la actividad más reciente (local o Supabase)
    const localLastActivity = normalizeDateIsoDay(client.last_activity_at || client.created_at, today);
    const remoteLastActivity = remoteMatch?.lastActivityDay || '';
    const lastActivity =
      remoteLastActivity && diffDays(localLastActivity, remoteLastActivity) > 0
        ? remoteLastActivity
        : localLastActivity;
    const inactivityDays = diffDays(lastActivity, today);

    if (inactivityDays >= 7) {
      toPurge.push({
        ...client,
        lead_status: currentLocalStatus,
        inactivityDays,
        reason: `Inactividad de ${inactivityDays} días (>= 7 días TTL)`,
        targetFunnelStatus: STAGE_DISCARDED,
        targetBusinessStatus: EXPIRED_BUSINESS_STATUS,
        targetSheetStatus: EXPIRED_BUSINESS_STATUS
      });
    } else if (inactivityDays >= 5) {
      alerts.push({
        ...client,
        lead_status: currentLocalStatus,
        inactivityDays,
        daysRemaining: 7 - inactivityDays,
        urgencyWaLink: buildUrgencyWhatsAppLink({
          nombre: client.nombre,
          whatsapp: client.whatsapp,
          slug: client.slug
        })
      });
    } else {
      active.push({
        ...client,
        lead_status: currentLocalStatus,
        inactivityDays,
        daysRemaining: 7 - inactivityDays
      });
    }
  }

  for (const lead of supabaseLeads) {
    if (!lead || typeof lead !== 'object') continue;
    const leadId = Number(lead.id);
    const leadSlug = String(lead.slug || '').trim();
    if (isProtectedClientIdentifier(leadSlug)) continue;
    if ((Number.isFinite(leadId) && leadId > 0 && localIds.has(leadId)) || (leadSlug && localSlugs.has(leadSlug))) {
      continue;
    }

    const normStatus = normalizeLeadFunnelStatus(lead.funnel_status || STAGE_IDENTIFIED);
    const bizStatus = String(lead.business_status || '').toLowerCase();
    if (
      normStatus === STAGE_DISCARDED ||
      normStatus === '5. Negociación / Cierre' ||
      bizStatus.includes('descartad') ||
      bizStatus.includes('ganado') ||
      bizStatus.includes('activo')
    ) {
      continue;
    }

    const lastActivity = normalizeDateIsoDay(lead.last_activity_at || lead.created_at, today);
    const inactivityDays = diffDays(lastActivity, today);
    if (inactivityDays >= 7) {
      remoteToExpire.push({
        id: Number.isFinite(leadId) ? leadId : 0,
        sheet_id: Number.isFinite(leadId) ? leadId : 0,
        slug: leadSlug,
        nombre: lead.name || leadSlug || 'Profesional',
        inactivityDays,
        reason: `Inactividad remota de ${inactivityDays} días (>= 7 días TTL)`,
        targetFunnelStatus: STAGE_DISCARDED,
        targetBusinessStatus: EXPIRED_BUSINESS_STATUS
      });
    }
  }

  return {
    today,
    active,
    renewed,
    alerts,
    toPurge,
    remoteToExpire,
    skippedProtected
  };
}

export function loadLocalClients(clientsDir = join(REPO_ROOT, 'clients')) {
  if (!existsSync(clientsDir)) return [];
  const files = readdirSync(clientsDir).filter((f) => f.endsWith('.md'));
  const list = [];

  for (const fileName of files) {
    const fullPath = join(clientsDir, fileName);
    const raw = readFileSync(fullPath, 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const data = m ? parseYaml(m[1]) ?? {} : {};
    const slug = data.slug || fileName.replace(/\.md$/i, '');
    list.push({
      fileName,
      fullPath,
      raw,
      slug,
      sheet_id: data.sheet_id ?? data.id ?? 0,
      nombre: data.nombre || slug,
      whatsapp: data.whatsapp || '',
      estado: data.estado || 'prospecto',
      lead_status: normalizeLeadFunnelStatus(data.lead_status || '1. Prospecto Identificado'),
      created_at: normalizeDateIsoDay(data.created_at),
      last_activity_at: normalizeDateIsoDay(data.last_activity_at),
      expires_at: normalizeDateIsoDay(data.expires_at)
    });
  }
  return list;
}

function updateRenewedClientFile(renewedItem) {
  if (!renewedItem.fullPath || !existsSync(renewedItem.fullPath)) return;
  let content = readFileSync(renewedItem.fullPath, 'utf8');

  const replaceOrInsert = (key, valStr) => {
    const regex = new RegExp(`^${key}:.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, `${key}: ${valStr}`);
    } else {
      content = content.replace(/^---\r?\n/, `---\n${key}: ${valStr}\n`);
    }
  };

  replaceOrInsert('lead_status', `"${renewedItem.newStatus}"`);
  replaceOrInsert('last_activity_at', `"${renewedItem.last_activity_at}"`);
  replaceOrInsert('expires_at', `"${renewedItem.expires_at}"`);

  writeFileSync(renewedItem.fullPath, content, 'utf8');
}

export function purgeExpiredLeadResources(item, repoRoot = REPO_ROOT) {
  if (isProtectedClientIdentifier(item.slug) || isProtectedClientIdentifier(item.fileName)) {
    return;
  }
  const fichePath = join(repoRoot, 'clients', `${item.slug}.md`);
  const siteDir = join(repoRoot, 'sites', item.slug);
  const assetsDir = join(repoRoot, 'assets', item.slug);
  const previewDir = join(repoRoot, 'dist-previews', item.slug);

  if (existsSync(fichePath)) rmSync(fichePath, { force: true });
  if (existsSync(siteDir)) rmSync(siteDir, { recursive: true, force: true });
  if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true, force: true });
  if (existsSync(previewDir)) rmSync(previewDir, { recursive: true, force: true });
}

/**
 * Ejecuta el ciclo de vida TTL 7d sincronizado con Supabase, purgando clones locales vencidos
 * y conservando el registro 90d como '6. Descartado' ('Descartado (Expiró 7d)').
 */
export async function runLeadLifecycle({
  dryRun = false,
  today = new Date().toISOString().split('T')[0],
  repoRoot = REPO_ROOT,
  clientsDir = join(repoRoot, 'clients'),
  leadStore = defaultLeadStore,
  supabaseClient = null
} = {}) {
  const effectiveStore = supabaseClient
    ? createSupabaseLeadStore({ client: supabaseClient })
    : leadStore;

  let source = 'sheets-fallback';
  let offline = false;
  let error = null;
  let supabaseLeads = [];
  let sheetRows = [];

  if (effectiveStore && typeof effectiveStore.hydrate === 'function') {
    const hydrateRes = await effectiveStore.hydrate();
    source = hydrateRes.source || 'supabase';
    offline = Boolean(hydrateRes.offline);
    error = hydrateRes.error || null;
    supabaseLeads = hydrateRes.leads || [];
    if (offline && typeof effectiveStore.readRows === 'function') {
      sheetRows = effectiveStore.readRows();
    }
  } else if (effectiveStore && typeof effectiveStore.readRows === 'function') {
    sheetRows = effectiveStore.readRows();
  }

  const clients = loadLocalClients(clientsDir);
  const report = evaluateLeadLifecycle({ clients, sheetRows, supabaseLeads, today });

  const purgedLocal = [];
  const syncedRemote = [];
  const pendingRemoteSync = [];

  if (!dryRun) {
    for (const r of report.renewed) {
      updateRenewedClientFile(r);
    }

    const syncTargetToSupabase = async (item) => {
      if (!effectiveStore?.isSupabaseStore || typeof effectiveStore.updateLeadAsync !== 'function') {
        return;
      }
      if (offline) {
        pendingRemoteSync.push(createPendingSyncRecord(item, error));
        return;
      }
      const res = await effectiveStore.updateLeadAsync(
        { id: item.sheet_id || item.id, slug: item.slug },
        {
          funnel_status: item.targetFunnelStatus,
          business_status: item.targetBusinessStatus
        }
      );
      if (res.persisted) {
        syncedRemote.push(item.slug);
      } else {
        offline = offline || Boolean(res.offline);
        pendingRemoteSync.push(createPendingSyncRecord(item, res.error));
      }
    };

    for (const p of report.toPurge) {
      purgeExpiredLeadResources(p, repoRoot);
      purgedLocal.push(p.slug);
      await syncTargetToSupabase(p);
    }

    for (const remoteItem of report.remoteToExpire) {
      if (!offline) {
        await syncTargetToSupabase(remoteItem);
      }
    }
  }

  return {
    dryRun,
    today,
    source,
    offline,
    error,
    report,
    purgedLocal,
    syncedRemote,
    pendingRemoteSync
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const jsonFlag = process.argv.includes('--json');
  const result = await runLeadLifecycle({ dryRun });

  if (jsonFlag) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const { today, source, offline, error, report, pendingRemoteSync } = result;
  const sourceLabel = offline ? `${source} (modo offline degradado)` : source;

  console.log(`\n\x1b[36m⏱️  NexoBow — Motor de Ciclo de Vida & Expiración 7 Días (${today} · Fuente: ${sourceLabel})\x1b[0m`);
  if (offline && error) {
    console.log(`\x1b[33m[AVISO]\x1b[0m No se pudo conectar a Supabase (${error}).`);
  }

  console.log(`- Fichas protegidas (templates/demos/activos): ${report.skippedProtected.length}`);
  console.log(`- Leads dentro de ventana activa (0–4 días): ${report.active.length}`);
  console.log(`- Leads renovados (+7 días por avance): ${report.renewed.length}`);
  console.log(`- Leads en ventana de alerta (5–6 días · <48hs): ${report.alerts.length}`);
  console.log(`- Leads candidatos a purga (>=7 días o Descartado): ${report.toPurge.length}`);
  console.log(`- Registros remotos a cerrar en Supabase (90d retención): ${report.remoteToExpire.length}\n`);

  for (const r of report.renewed) {
    console.log(`\x1b[32m[RENOVADO +7d]\x1b[0m ${r.slug}: ${r.previousStatus} → ${r.newStatus} (vence ${r.expires_at})`);
  }

  for (const a of report.alerts) {
    console.log(`\x1b[33m[ALERTA <48HS]\x1b[0m ${a.nombre} (${a.slug}) — ${a.inactivityDays} días sin actividad.`);
    console.log(`   👉 Seguimiento Urgencia WhatsApp: ${a.urgencyWaLink}`);
  }

  for (const p of report.toPurge) {
    console.log(
      `\x1b[31m[PURGA 7D]\x1b[0m ${p.slug} (ID #${p.sheet_id || '?'}) — Motivo: ${p.reason} → Estado 90d: "${p.targetFunnelStatus}" / "${p.targetBusinessStatus}"`
    );
    if (!dryRun) {
      console.log(`   ✓ Eliminados clients/${p.slug}.md, sites/${p.slug}/, assets/${p.slug}/ y dist-previews/${p.slug}/`);
    }
  }

  for (const r of report.remoteToExpire) {
    console.log(
      `\x1b[35m[CIERRE REMOTO 90D]\x1b[0m ${r.slug} (ID #${r.id || '?'}) — ${r.reason} → "${r.targetFunnelStatus}" / "${r.targetBusinessStatus}"`
    );
  }

  if (pendingRemoteSync.length > 0) {
    console.log(`\n\x1b[33m[SINCRONIZACIÓN REMOTA PENDIENTE (${pendingRemoteSync.length})]\x1b[0m`);
    console.log(`Las copias locales fueron purgadas, pero no hubo conexión saliente hacia Supabase.`);
    console.log(`Ejecutá desde una terminal con internet: npm run lead-lifecycle`);
    for (const pending of pendingRemoteSync) {
      console.log(`  - #${pending.id} (${pending.slug}) → ${pending.targetFunnelStatus} / ${pending.targetBusinessStatus}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[lead-lifecycle ERROR] ${err.message}`);
    process.exit(1);
  });
}
