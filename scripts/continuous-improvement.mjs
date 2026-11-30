#!/usr/bin/env node
/**
 * scripts/continuous-improvement.mjs
 * Motor de Mejora Continua conectado a Supabase (public.leads, public.active_clients,
 * public.autonomous_events, metadata.email_outreach Cubeta A/B y metadata.telemetry de /api/ping),
 * con soporte retrocompatible para filas legacy de Google Sheets.
 */

import { pathToFileURL } from 'node:url';
import {
  createSupabaseLeadStore,
  defaultLeadStore,
  fetchSheetKpiBlock,
  mapSheetRowToLeadEntity,
  normalizeLeadFunnelStatus,
  normalizeLeadResponseStatus
} from './sheets-sync.mjs';

export { fetchSheetKpiBlock };

/**
 * Resuelve la cubeta comercial (Cubeta A: sin web / redes; Cubeta B: web propia) de un lead.
 */
export function resolveLeadBucket(lead = {}) {
  const meta = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {};
  const emailOutreach = meta.email_outreach && typeof meta.email_outreach === 'object' ? meta.email_outreach : {};
  const candidates = [
    emailOutreach.bucket,
    meta.website_bucket,
    meta.websiteBucket,
    lead.website_bucket,
    lead.websiteBucket
  ];

  for (const candidate of candidates) {
    const raw = String(candidate || '').trim().toLowerCase();
    if (!raw) continue;
    if (/cubeta[_\s-]*a\b/.test(raw)) return 'Cubeta A';
    if (/cubeta[_\s-]*b\b/.test(raw)) return 'Cubeta B';
  }

  return 'Sin clasificar';
}

function createEmptyGroupMetrics() {
  return {
    total: 0,
    contacted: 0,
    uncontacted: 0,
    zohoSent: 0,
    leadsWithViews: 0,
    previewViews: 0,
    ctaClicks: 0,
    themeSwitches: 0,
    hotLeads: 0,
    replied: 0,
    consultations: 0,
    meetings: 0,
    discarded: 0,
    activeClients: 0,
    openRatePct: 0,
    responseRatePct: 0,
    consultationRatePct: 0
  };
}

function finalizeGroupRates(group) {
  const openDenom = group.zohoSent > 0 ? group.zohoSent : group.contacted;
  group.openRatePct = openDenom > 0 ? Math.round((group.leadsWithViews / openDenom) * 100) : 0;
  group.responseRatePct = group.contacted > 0 ? Math.round((group.replied / group.contacted) * 100) : 0;
  group.consultationRatePct = group.contacted > 0 ? Math.round((group.consultations / group.contacted) * 100) : 0;
}

function buildSupabaseRecommendations({
  totalLeads,
  contactedCount,
  uncontactedCount,
  hotLeadsPendingCount,
  responseRatePct,
  byNiche,
  byBucket,
  activeClientsCount
}) {
  const recommendations = [];

  if (totalLeads === 0) {
    recommendations.push(
      'Todavía no hay prospectos registrados en Supabase para analizar. Cargá un lote nuevo con intake-maps o verificá la conexión de red.'
    );
    return recommendations;
  }

  if (uncontactedCount > 0) {
    recommendations.push(
      `Tenés ${uncontactedCount} prospecto(s) en etapa '1. Prospecto Identificado' sin primer envío. Priorizá el mensaje inicial con su preview personalizada.`
    );
  }

  if (hotLeadsPendingCount > 0) {
    recommendations.push(
      `Hay ${hotLeadsPendingCount} Hot-Lead(s) que abrieron su preview o probaron paletas pero todavía no agendaron consultoría. Escribiles por WhatsApp hoy mencionando el estilo elegido.`
    );
  }

  const sortedNiches = Object.entries(byNiche).sort((a, b) => {
    if (b[1].consultations !== a[1].consultations) return b[1].consultations - a[1].consultations;
    return b[1].responseRatePct - a[1].responseRatePct;
  });
  if (sortedNiches.length > 0) {
    const [bestNiche, stats] = sortedNiches[0];
    recommendations.push(
      `El vertical con mejor tracción actual es '${bestNiche}' (${stats.responseRatePct}% de respuesta, ${stats.consultations} consultoría(s), ${stats.activeClients} prestador(es) activo(s)). Priorizá el próximo lote en este rubro.`
    );
  }

  const bucketA = byBucket['Cubeta A'];
  const bucketB = byBucket['Cubeta B'];
  if (bucketA && bucketB && bucketA.contacted > 0 && bucketB.contacted > 0) {
    const leader = bucketA.responseRatePct >= bucketB.responseRatePct ? 'Cubeta A' : 'Cubeta B';
    recommendations.push(
      `Comparativa Cubeta A/B: Cubeta A (${bucketA.responseRatePct}% resp., ${bucketA.previewViews} vistas) vs Cubeta B (${bucketB.responseRatePct}% resp., ${bucketB.previewViews} vistas). Reforzá el pitch de ${leader}.`
    );
  }

  if (responseRatePct < 25 && contactedCount >= 3) {
    recommendations.push(
      `La tasa de respuesta global (${responseRatePct}%) está por debajo del 25%. Activá el seguimiento de 48hs antes del vencimiento TTL de 7 días.`
    );
  } else if (activeClientsCount > 0) {
    recommendations.push(
      `Contás con ${activeClientsCount} prestador(es) activo(s). Verificá entregas dentro de las 72h hábiles y solicitá reseñas 5 estrellas con el link directo de Google Maps.`
    );
  } else {
    recommendations.push(
      'Mantené la cadencia de seguimiento en los días 5 y 6 para capitalizar la baja automática de previews a los 7 días.'
    );
  }

  return recommendations;
}

/**
 * Calcula métricas integrales del embudo desde Supabase cruzando leads, telemetría /api/ping,
 * email_outreach (Cubeta A/B), active_clients y autonomous_events.
 */
export function computeSupabaseMetricsSummary({
  leads = [],
  activeClients = [],
  autonomousEvents = []
} = {}) {
  const validLeads = Array.isArray(leads) ? leads.filter((l) => l && typeof l === 'object') : [];
  const validActiveClients = Array.isArray(activeClients) ? activeClients.filter((c) => c && typeof c === 'object') : [];
  const validEvents = Array.isArray(autonomousEvents) ? autonomousEvents.filter((e) => e && typeof e === 'object') : [];

  const activeByLeadId = new Set();
  const activeBySlug = new Set();
  const activeClientsByTier = {
    starter_tier1: 0,
    autonomous_tier2: 0,
    growth_tier3: 0
  };

  for (const client of validActiveClients) {
    const leadIdNum = Number(client.lead_id);
    if (Number.isFinite(leadIdNum) && leadIdNum > 0) {
      activeByLeadId.add(leadIdNum);
    }
    if (client.slug) {
      activeBySlug.add(String(client.slug).trim());
    }
    const tier = String(client.tier || 'starter_tier1').trim();
    activeClientsByTier[tier] = (activeClientsByTier[tier] || 0) + 1;
  }

  const totals = createEmptyGroupMetrics();
  const byNiche = {};
  const byBucket = {};
  const themePreferences = {};
  let hotLeadsPendingCount = 0;

  for (const lead of validLeads) {
    const niche = String(lead.niche || lead.rubro || 'General').trim() || 'General';
    const bucket = resolveLeadBucket(lead);
    const funnelStatus = normalizeLeadFunnelStatus(lead.funnel_status || lead.lead_status || '1. Prospecto Identificado');
    const responseStatus = normalizeLeadResponseStatus(lead.response_status || 'Sin Contactar');
    const businessStatus = String(lead.business_status || '').trim();
    const meta = lead.metadata && typeof lead.metadata === 'object' ? lead.metadata : {};
    const emailOutreach = meta.email_outreach && typeof meta.email_outreach === 'object' ? meta.email_outreach : {};
    const telemetry = meta.telemetry && typeof meta.telemetry === 'object' ? meta.telemetry : {};

    if (!byNiche[niche]) byNiche[niche] = createEmptyGroupMetrics();
    if (!byBucket[bucket]) byBucket[bucket] = createEmptyGroupMetrics();

    const targets = [totals, byNiche[niche], byBucket[bucket]];
    for (const g of targets) g.total += 1;

    const zohoSent = emailOutreach.status === 'sent';
    if (zohoSent) {
      for (const g of targets) g.zohoSent += 1;
    }

    const isDiscarded =
      funnelStatus === '6. Descartado' ||
      businessStatus.toLowerCase().includes('descartad');
    if (isDiscarded) {
      for (const g of targets) g.discarded += 1;
    }

    const hasBeenContacted =
      zohoSent ||
      responseStatus !== 'Sin Contactar' ||
      Boolean(lead.last_contact_date) ||
      (!isDiscarded && funnelStatus !== '1. Prospecto Identificado');

    if (hasBeenContacted) {
      for (const g of targets) g.contacted += 1;
    } else if (!isDiscarded && funnelStatus === '1. Prospecto Identificado') {
      for (const g of targets) g.uncontacted += 1;
    }

    const views = Math.max(0, Number(telemetry.views_count || 0) || 0);
    const ctaClicks = Math.max(0, Number(telemetry.cta_clicks || 0) || 0);
    const selectedTheme =
      typeof telemetry.selected_theme === 'string' && telemetry.selected_theme.trim()
        ? telemetry.selected_theme.trim()
        : null;
    const isHotLead = Boolean(telemetry.is_hot_lead || views > 0 || ctaClicks > 0 || selectedTheme);

    if (selectedTheme) {
      themePreferences[selectedTheme] = (themePreferences[selectedTheme] || 0) + 1;
    }

    for (const g of targets) {
      g.previewViews += views;
      g.ctaClicks += ctaClicks;
      if (views > 0) g.leadsWithViews += 1;
      if (selectedTheme) g.themeSwitches += 1;
      if (isHotLead) g.hotLeads += 1;
    }

    const hasPositiveReply =
      hasBeenContacted &&
      !isDiscarded &&
      (responseStatus === 'Interesado' ||
        responseStatus === 'Respondio' ||
        funnelStatus.startsWith('3.') ||
        funnelStatus.startsWith('4.') ||
        funnelStatus.startsWith('5.'));

    if (hasPositiveReply) {
      for (const g of targets) g.replied += 1;
    }

    const hasConsultation = Boolean(lead.meeting_booked) || funnelStatus.startsWith('3.');
    if (hasConsultation) {
      for (const g of targets) {
        g.consultations += 1;
        g.meetings += 1;
      }
    }

    if (isHotLead && !hasConsultation && !isDiscarded) {
      hotLeadsPendingCount += 1;
    }

    const isPromoted =
      (Number.isFinite(Number(lead.id)) && activeByLeadId.has(Number(lead.id))) ||
      (lead.slug && activeBySlug.has(String(lead.slug).trim()));
    if (isPromoted) {
      for (const g of targets) g.activeClients += 1;
    }
  }

  finalizeGroupRates(totals);
  for (const g of Object.values(byNiche)) finalizeGroupRates(g);
  for (const g of Object.values(byBucket)) finalizeGroupRates(g);

  const autonomousByType = {};
  let totalAutonomousEvents = 0;
  for (const ev of validEvents) {
    const type = String(ev.event_type || 'unknown').trim() || 'unknown';
    const delta = Math.max(0, Number(ev.count_delta ?? 1) || 0);
    autonomousByType[type] = (autonomousByType[type] || 0) + delta;
    totalAutonomousEvents += delta;
  }

  const activeClientsCount = validActiveClients.length;
  const promotionRatePct = totals.total > 0 ? Math.round((activeClientsCount / totals.total) * 100) : 0;

  const recommendations = buildSupabaseRecommendations({
    totalLeads: totals.total,
    contactedCount: totals.contacted,
    uncontactedCount: totals.uncontacted,
    hotLeadsPendingCount,
    responseRatePct: totals.responseRatePct,
    byNiche,
    byBucket,
    activeClientsCount
  });

  return {
    totalLeads: totals.total,
    contactedCount: totals.contacted,
    uncontactedCount: totals.uncontacted,
    zohoSentCount: totals.zohoSent,
    previewViewsTotal: totals.previewViews,
    leadsWithViewsCount: totals.leadsWithViews,
    ctaClicksTotal: totals.ctaClicks,
    themeSwitchesCount: totals.themeSwitches,
    hotLeadsCount: totals.hotLeads,
    hotLeadsPendingCount,
    repliedCount: totals.replied,
    consultationsCount: totals.consultations,
    meetingsCount: totals.meetings,
    discardedCount: totals.discarded,
    activeClientsCount,
    openRatePct: totals.openRatePct,
    responseRatePct: totals.responseRatePct,
    consultationRatePct: totals.consultationRatePct,
    meetingRatePct: totals.consultationRatePct,
    promotionRatePct,
    byNiche,
    byBucket,
    themePreferences,
    activeClientsByTier,
    autonomousEventsSummary: {
      totalEvents: totalAutonomousEvents,
      byType: autonomousByType
    },
    recommendations
  };
}

function readMappedFallbackLeads(store) {
  const rows = typeof store?.readRows === 'function' ? store.readRows() : [];
  return Array.isArray(rows) ? rows.map(mapSheetRowToLeadEntity).filter(Boolean) : [];
}

/**
 * Ejecuta el cálculo de Mejora Continua leyendo Supabase automáticamente (con fallback degradado sin red).
 */
export async function runContinuousImprovement({
  leadStore = defaultLeadStore,
  supabaseClient = null
} = {}) {
  const effectiveStore = supabaseClient
    ? createSupabaseLeadStore({ client: supabaseClient })
    : leadStore;

  if (effectiveStore && typeof effectiveStore.fetchOperationalData === 'function') {
    const opData = await effectiveStore.fetchOperationalData();

    if (opData.offline) {
      const mappedLeads = readMappedFallbackLeads(effectiveStore);
      if (mappedLeads.length > 0) {
        return {
          source: 'sheets-fallback',
          offline: true,
          warnings: opData.warnings || [],
          error: opData.error || null,
          summary: computeSupabaseMetricsSummary({ leads: mappedLeads })
        };
      }
    }

    return {
      source: opData.source || (opData.offline ? 'degraded' : 'supabase'),
      offline: Boolean(opData.offline),
      warnings: opData.warnings || [],
      error: opData.error || null,
      summary: computeSupabaseMetricsSummary({
        leads: opData.leads,
        activeClients: opData.activeClients,
        autonomousEvents: opData.autonomousEvents
      })
    };
  }

  return {
    source: 'sheets-fallback',
    offline: false,
    warnings: [],
    error: null,
    summary: computeSupabaseMetricsSummary({ leads: readMappedFallbackLeads(effectiveStore) })
  };
}

/**
 * Calcula métricas de embudo comercial y recomendaciones a partir de las filas B11:S1000.
 */
export function computeSheetMetricsSummary({ rows = [], kpiRows = [] } = {}) {
  const validRows = rows.filter((r) => Array.isArray(r) && r.length >= 2 && String(r[1] || '').trim() !== '');
  const totalLeads = validRows.length;

  let contactedCount = 0;
  let repliedCount = 0;
  let meetingsCount = 0;
  let discardedCount = 0;
  let uncontactedCount = 0;

  const byNiche = {};

  for (const row of validRows) {
    const nicho = String(row[2] || 'General').trim();
    const leadStatus = String(row[8] || '1. Prospecto Identificado').trim();
    const replyText = String(row[11] || 'Sin Contactar').trim();
    const hasMeeting = String(row[12] || 'No').trim().toLowerCase();
    const bizStatus = String(row[15] || '').trim();

    if (!byNiche[nicho]) {
      byNiche[nicho] = {
        total: 0,
        contacted: 0,
        replied: 0,
        meetings: 0,
        discarded: 0,
        responseRatePct: 0
      };
    }

    byNiche[nicho].total += 1;

    const isDiscarded =
      leadStatus.toLowerCase().includes('descartado') ||
      bizStatus.toLowerCase().includes('descartado');
    if (isDiscarded) {
      discardedCount += 1;
      byNiche[nicho].discarded += 1;
    }

    const isUncontacted =
      leadStatus.startsWith('1.') &&
      (replyText === '' || replyText.toLowerCase() === 'sin contactar');

    if (isUncontacted) {
      uncontactedCount += 1;
    } else {
      contactedCount += 1;
      byNiche[nicho].contacted += 1;
    }

    const hasPositiveReply =
      !isUncontacted &&
      !isDiscarded &&
      replyText !== '' &&
      !['sin contactar', 'sin respuesta', 'no respondio', 'no respondió'].includes(replyText.toLowerCase());

    if (hasPositiveReply || leadStatus.startsWith('3.') || leadStatus.startsWith('4.')) {
      repliedCount += 1;
      byNiche[nicho].replied += 1;
    }

    if (hasMeeting === 'sí' || hasMeeting === 'si' || leadStatus.toLowerCase().includes('reunión')) {
      meetingsCount += 1;
      byNiche[nicho].meetings += 1;
    }
  }

  for (const n of Object.values(byNiche)) {
    n.responseRatePct = n.contacted > 0 ? Math.round((n.replied / n.contacted) * 100) : 0;
  }

  const responseRatePct = contactedCount > 0 ? Math.round((repliedCount / contactedCount) * 100) : 0;
  const meetingRatePct = contactedCount > 0 ? Math.round((meetingsCount / contactedCount) * 100) : 0;

  const recommendations = [];

  if (uncontactedCount > 0) {
    recommendations.push(
      `Tenés ${uncontactedCount} prospecto(s) en estado '1. Prospecto Identificado' sin primer contacto enviado. Priorizá el envío del link de WhatsApp con demo.`
    );
  }

  const sortedNiches = Object.entries(byNiche).sort(
    (a, b) => b[1].responseRatePct - a[1].responseRatePct
  );
  if (sortedNiches.length > 0) {
    const [bestNiche, stats] = sortedNiches[0];
    recommendations.push(
      `El nicho con mejor tasa de respuesta actual es '${bestNiche}' (${stats.responseRatePct}% de respuesta, ${stats.meetings} reunión/es). Duplicá el lote de prospección en este vertical.`
    );
  }

  if (responseRatePct < 25 && contactedCount >= 3) {
    recommendations.push(
      `La tasa de respuesta global (${responseRatePct}%) es menor al 25%. Activá el mensaje de seguimiento de urgencia de 48hs antes de la expiración de 7 días.`
    );
  } else {
    recommendations.push(
      `Mantené la cadencia de seguimiento a los días 5 y 6 para capitalizar la política de expiración de demos a los 7 días.`
    );
  }

  return {
    totalLeads,
    contactedCount,
    uncontactedCount,
    repliedCount,
    meetingsCount,
    discardedCount,
    responseRatePct,
    meetingRatePct,
    kpiHeaderCaptured: kpiRows.length > 0,
    byNiche,
    recommendations
  };
}

async function main() {
  const jsonFlag = process.argv.includes('--json');
  const result = await runContinuousImprovement();

  if (jsonFlag) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const { summary, source, offline, error, warnings } = result;
  const sourceLabel = offline ? `${source} (modo offline degradado)` : source;

  console.log(`\n\x1b[36m📈 NexoBow — Motor de Mejora Continua (Fuente: ${sourceLabel})\x1b[0m`);
  if (offline && error) {
    console.log(`\x1b[33m[AVISO]\x1b[0m No se pudo conectar a Supabase (${error}).`);
  }
  for (const w of warnings || []) {
    console.log(`\x1b[33m[AVISO]\x1b[0m ${w}`);
  }

  console.log(`- Total Prospectos: ${summary.totalLeads} | Contactados: ${summary.contactedCount} | Sin 1er contacto: ${summary.uncontactedCount}`);
  console.log(`- Zoho Mail Enviados: ${summary.zohoSentCount} | Aperturas (/api/ping): ${summary.leadsWithViewsCount} (${summary.openRatePct}%, ${summary.previewViewsTotal} vistas)`);
  console.log(`- Interacciones Preview: ${summary.ctaClicksTotal} clic(s) CTA | ${summary.themeSwitchesCount} cambio(s) de paleta | ${summary.hotLeadsCount} Hot-Lead(s)`);
  console.log(`- Respuestas Activas: ${summary.repliedCount} (${summary.responseRatePct}%) | Consultorías Agendadas: ${summary.consultationsCount} (${summary.consultationRatePct}%)`);
  console.log(`- Prestadores Activos: ${summary.activeClientsCount} (${summary.promotionRatePct}%) | Descartados / Expirados: ${summary.discardedCount}`);
  console.log(`- Eventos Gate 1 (autonomous_events): ${summary.autonomousEventsSummary.totalEvents}`);

  const nicheEntries = Object.entries(summary.byNiche);
  if (nicheEntries.length > 0) {
    console.log(`\n\x1b[1mDesglose por Vertical:\x1b[0m`);
    for (const [niche, stats] of nicheEntries) {
      console.log(
        `  • ${niche}: ${stats.total} leads | Zoho ${stats.zohoSent} | Vistas ${stats.previewViews} | Resp. ${stats.replied} (${stats.responseRatePct}%) | Consultorías ${stats.consultations} | Activos ${stats.activeClients}`
      );
    }
  }

  const bucketEntries = Object.entries(summary.byBucket);
  if (bucketEntries.length > 0) {
    console.log(`\n\x1b[1mDesglose Cubeta A / B:\x1b[0m`);
    for (const [bucket, stats] of bucketEntries) {
      console.log(
        `  • ${bucket}: ${stats.total} leads | Zoho ${stats.zohoSent} | Aperturas ${stats.leadsWithViews} (${stats.openRatePct}%) | Clics CTA ${stats.ctaClicks} | Resp. ${stats.responseRatePct}%`
      );
    }
  }

  const themeEntries = Object.entries(summary.themePreferences);
  if (themeEntries.length > 0) {
    console.log(`\n\x1b[1mPaletas elegidas en ThemeSwitcher:\x1b[0m ${themeEntries.map(([k, v]) => `${k} (${v})`).join(', ')}`);
  }

  console.log(`\n\x1b[1mRecomendaciones Accionables:\x1b[0m`);
  summary.recommendations.forEach((rec, i) => {
    console.log(`  ${i + 1}. ${rec}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[continuous-improvement ERROR] ${err.message}`);
    process.exit(1);
  });
}
