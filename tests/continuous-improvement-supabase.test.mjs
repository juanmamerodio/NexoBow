// tests/continuous-improvement-supabase.test.mjs — Suite TDD Ticket #63 (Mejora Continua Supabase & Purga TTL 7d)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  resolveSupabaseConfig,
  createDefaultLeadStore,
  createSupabaseLeadStore,
  createInMemoryLeadStore,
  normalizeLeadFunnelStatus,
} from "../scripts/sheets-sync.mjs";
import {
  computeSupabaseMetricsSummary,
  runContinuousImprovement,
} from "../scripts/continuous-improvement.mjs";
import {
  loadLocalClients,
  evaluateLeadLifecycle,
  runLeadLifecycle,
} from "../scripts/lead-lifecycle.mjs";

function createFakeSupabaseClient({
  leads = [],
  activeClients = [],
  autonomousEvents = [],
  failTable = null,
  failError = new TypeError("fetch failed"),
} = {}) {
  const tables = {
    leads: leads.map((r) => structuredClone(r)),
    active_clients: activeClients.map((r) => structuredClone(r)),
    autonomous_events: autonomousEvents.map((r) => structuredClone(r)),
  };
  const operations = [];

  return {
    operations,
    getRows(table) {
      return (tables[table] || []).map((r) => structuredClone(r));
    },
    from(tableName) {
      return {
        select(columns = "*") {
          const buildResult = async () => {
            if (failTable === "*" || failTable === tableName) {
              throw failError;
            }
            const rows = (tables[tableName] || []).map((r) => structuredClone(r));
            operations.push({ op: "select", table: tableName, columns });
            return { data: rows, error: null };
          };
          const promise = buildResult();
          return {
            order(col, opts = {}) {
              return promise.then((res) => {
                const asc = opts.ascending !== false;
                const sorted = [...res.data].sort((a, b) => {
                  const va = a?.[col] ?? 0;
                  const vb = b?.[col] ?? 0;
                  if (va < vb) return asc ? -1 : 1;
                  if (va > vb) return asc ? 1 : -1;
                  return 0;
                });
                return { data: sorted, error: null };
              });
            },
            then: promise.then.bind(promise),
            catch: promise.catch.bind(promise),
          };
        },
        update(patch) {
          return {
            async eq(column, value) {
              operations.push({ op: "update", table: tableName, column, value, patch: structuredClone(patch) });
              if (failTable === "*" || failTable === tableName || failTable === "update") {
                throw failError;
              }
              const list = tables[tableName] || [];
              const updated = [];
              for (let i = 0; i < list.length; i++) {
                if (list[i]?.[column] === value) {
                  list[i] = { ...list[i], ...structuredClone(patch) };
                  updated.push(structuredClone(list[i]));
                }
              }
              return { data: updated, error: null };
            },
          };
        },
        upsert(payload) {
          operations.push({ op: "upsert", table: tableName, payload: structuredClone(payload) });
          return Promise.resolve({ data: Array.isArray(payload) ? payload : [payload], error: null });
        },
        delete() {
          return {
            async eq(column, value) {
              operations.push({ op: "delete", table: tableName, column, value });
              throw new Error(`Operación delete prohibida en ${tableName}: debe conservarse el registro 90d`);
            },
          };
        },
      };
    },
  };
}

test("T63.1 - resolveSupabaseConfig, createDefaultLeadStore automático y hydrate/updateLeadAsync en Supabase", async (t) => {
  await t.test("resolveSupabaseConfig valida credenciales y rechaza vacíos o placeholders", () => {
    assert.equal(resolveSupabaseConfig({}), null);
    assert.equal(
      resolveSupabaseConfig({
        PUBLIC_SUPABASE_URL: "https://your-project.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "your_service_role_key_here",
      }),
      null
    );
    assert.equal(
      resolveSupabaseConfig({
        PUBLIC_SUPABASE_URL: "ftp://invalid.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid_token_payload",
      }),
      null
    );
    assert.equal(
      resolveSupabaseConfig({
        PUBLIC_SUPABASE_URL: "https://henpyuwguwvflhgbxmvn.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "placeholder_key",
      }),
      null
    );

    const valid = resolveSupabaseConfig({
      PUBLIC_SUPABASE_URL: "https://henpyuwguwvflhgbxmvn.supabase.co/",
      SUPABASE_SERVICE_ROLE_KEY: "sb_service_role_test_credential_value_1234567890",
    });
    assert.deepEqual(valid, {
      url: "https://henpyuwguwvflhgbxmvn.supabase.co",
      serviceRoleKey: "sb_service_role_test_credential_value_1234567890",
    });
  });

  await t.test("createDefaultLeadStore selecciona Supabase automáticamente cuando hay credenciales sin flag extra", () => {
    const fallbackStore = createInMemoryLeadStore();
    const clientCalls = [];
    const fakeClient = createFakeSupabaseClient();

    const store = createDefaultLeadStore({
      env: {
        PUBLIC_SUPABASE_URL: "https://henpyuwguwvflhgbxmvn.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "sb_service_role_test_credential_value_1234567890",
      },
      createClientFn: (url, key, opts) => {
        clientCalls.push({ url, key, opts });
        return fakeClient;
      },
      fallbackStore,
    });

    assert.equal(store.isSupabaseStore, true);
    assert.equal(clientCalls.length, 1);
    assert.equal(clientCalls[0].url, "https://henpyuwguwvflhgbxmvn.supabase.co");
    assert.equal(clientCalls[0].opts?.auth?.persistSession, false);
    assert.equal(clientCalls[0].opts?.auth?.autoRefreshToken, false);

    // Sin credenciales cae al fallback sin invocar createClientFn
    const noCredsCalls = [];
    const degradedStore = createDefaultLeadStore({
      env: {},
      createClientFn: (...args) => {
        noCredsCalls.push(args);
        return fakeClient;
      },
      fallbackStore,
    });
    assert.equal(Boolean(degradedStore.isSupabaseStore), false);
    assert.equal(noCredsCalls.length, 0);
  });

  await t.test("hydrate() / sync() hidrata leads preservando metadata y degrada limpio sin red", async () => {
    const fakeClient = createFakeSupabaseClient({
      leads: [
        {
          id: 14,
          slug: "14-melisa-ciccioli-nutri",
          name: "Lic. Melisa Ciccioli",
          niche: "nutricionista",
          funnel_status: "Sin contactar",
          business_status: "En Proceso",
          last_activity_at: "2026-11-11T12:00:00.000Z",
          expires_at: "2026-11-18T23:59:59.000Z",
          metadata: {
            website_bucket: "cubeta_a",
            telemetry: { views_count: 3, cta_clicks: 1, selected_theme: "Clinical Cyan", is_hot_lead: true },
          },
        },
        {
          id: 33,
          slug: "33-irigoyen-abogado",
          name: "Estudio Irigoyen",
          niche: "abogado",
          funnel_status: "2. Contactado",
          business_status: "En Proceso",
          last_activity_at: "2026-11-11T12:00:00.000Z",
          expires_at: "2026-11-18T23:59:59.000Z",
          metadata: {
            email_outreach: { status: "sent", bucket: "Cubeta B" },
          },
        },
      ],
    });

    const store = createSupabaseLeadStore({ client: fakeClient });
    const hydrateRes = await store.hydrate();
    assert.equal(hydrateRes.source, "supabase");
    assert.equal(hydrateRes.synced, true);
    assert.equal(hydrateRes.offline, false);
    assert.equal(hydrateRes.count, 2);

    const leads = store.listLeads();
    assert.equal(leads.length, 2);
    assert.equal(leads[0].funnel_status, "1. Prospecto Identificado");
    assert.equal(leads[0].metadata.telemetry.selected_theme, "Clinical Cyan");
    assert.equal(store.readRows().length, 2);

    // Alias sync()
    const syncRes = await store.sync();
    assert.equal(syncRes.synced, true);
    assert.equal(syncRes.count, 2);

    // Degradación limpia offline
    const offlineClient = createFakeSupabaseClient({
      failTable: "*",
      failError: new TypeError("fetch failed"),
    });
    const offlineStore = createSupabaseLeadStore({ client: offlineClient });
    const offlineRes = await offlineStore.hydrate();
    assert.equal(offlineRes.source, "degraded");
    assert.equal(offlineRes.synced, false);
    assert.equal(offlineRes.offline, true);
    assert.match(offlineRes.error, /fetch failed/i);
  });

  await t.test("updateLeadAsync persiste actualizaciones sin borrar registros y reporta offline si falla", async () => {
    const fakeClient = createFakeSupabaseClient({
      leads: [
        {
          id: 14,
          slug: "14-melisa-ciccioli-nutri",
          name: "Lic. Melisa Ciccioli",
          niche: "nutricionista",
          funnel_status: "1. Prospecto Identificado",
          business_status: "En Proceso",
        },
      ],
    });
    const store = createSupabaseLeadStore({ client: fakeClient });
    await store.hydrate();

    const updateRes = await store.updateLeadAsync(
      { id: 14, slug: "14-melisa-ciccioli-nutri" },
      { funnel_status: "6. Descartado", business_status: "Descartado (Expiró 7d)" }
    );
    assert.equal(updateRes.ok, true);
    assert.equal(updateRes.persisted, true);
    assert.equal(updateRes.offline, false);
    assert.equal(store.getLeadById(14).funnel_status, "6. Descartado");
    assert.equal(fakeClient.getRows("leads")[0].business_status, "Descartado (Expiró 7d)");
    assert.equal(fakeClient.operations.some((op) => op.op === "delete"), false);

    // Offline update failure
    const failingClient = createFakeSupabaseClient({
      leads: [{ id: 14, slug: "14-melisa-ciccioli-nutri", funnel_status: "1. Prospecto Identificado" }],
      failTable: "update",
      failError: new TypeError("fetch failed"),
    });
    const failingStore = createSupabaseLeadStore({ client: failingClient });
    await failingStore.hydrate();
    const failRes = await failingStore.updateLeadAsync(14, { funnel_status: "6. Descartado" });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.persisted, false);
    assert.equal(failRes.offline, true);
    assert.match(failRes.error, /fetch failed/i);
    assert.equal(failingStore.getLeadById(14).funnel_status, "1. Prospecto Identificado");
  });

  await t.test("normalizeLeadFunnelStatus normaliza 'Sin contactar' y variantes de etapa 1", () => {
    assert.equal(normalizeLeadFunnelStatus("Sin contactar"), "1. Prospecto Identificado");
    assert.equal(normalizeLeadFunnelStatus("No contactado"), "1. Prospecto Identificado");
    assert.equal(normalizeLeadFunnelStatus(""), "1. Prospecto Identificado");
  });
});

test("T63.2 - computeSupabaseMetricsSummary cruza leads, telemetry (/api/ping), Cubeta A/B, active_clients y autonomous_events", () => {
  const leads = [
    {
      id: 10,
      slug: "10-lucila-fagnani-nutri",
      name: "Lic. Lucila Fagnani",
      niche: "nutricionista",
      funnel_status: "Sin contactar",
      response_status: "Sin Contactar",
      meeting_booked: false,
      business_status: "En Proceso",
      metadata: {
        website_bucket: "cubeta_a",
        email_outreach: { status: "skipped_no_email" },
      },
    },
    {
      id: 14,
      slug: "14-melisa-ciccioli-nutri",
      name: "Lic. Melisa Ciccioli",
      niche: "nutricionista",
      funnel_status: "2. Contactado",
      response_status: "Esperando Respuesta",
      meeting_booked: false,
      business_status: "En Proceso",
      metadata: {
        website_bucket: "cubeta_a",
        email_outreach: { status: "sent", bucket: "Cubeta A" },
        telemetry: {
          views_count: 3,
          cta_clicks: 1,
          selected_theme: "Clinical Cyan",
          is_hot_lead: true,
        },
      },
    },
    {
      id: 22,
      slug: "22-daniela-ramunno-nutri",
      name: "Lic. Daniela Ramunno",
      niche: "nutricionista",
      funnel_status: "5. Negociación / Cierre",
      response_status: "Interesado",
      meeting_booked: true,
      business_status: "Ganado",
      metadata: {
        email_outreach: { status: "sent", bucket: "Cubeta A" },
        telemetry: {
          views_count: 5,
          cta_clicks: 2,
          selected_theme: "Obsidian Gold",
          is_hot_lead: true,
        },
      },
    },
    {
      id: 33,
      slug: "33-irigoyen-abogado",
      name: "Estudio Irigoyen",
      niche: "abogado",
      funnel_status: "3. Reunión Agendada",
      response_status: "Respondio",
      meeting_booked: true,
      business_status: "En Proceso",
      metadata: {
        website_bucket: "cubeta_b",
        email_outreach: { status: "sent", bucket: "Cubeta B" },
        telemetry: {
          views_count: 2,
          cta_clicks: 0,
          selected_theme: "Clinical Cyan",
          is_hot_lead: true,
        },
      },
    },
    {
      id: 35,
      slug: "35-estudio-juridico-abogado",
      name: "Estudio Jurídico Sur",
      niche: "abogado",
      funnel_status: "6. Descartado",
      response_status: "No Interesado",
      meeting_booked: false,
      business_status: "Descartado (Expiró 7d)",
      metadata: {
        website_bucket: "cubeta_b",
        email_outreach: { status: "skipped_unsubscribed", bucket: "Cubeta B" },
        telemetry: { views_count: 0, cta_clicks: 0 },
      },
    },
  ];

  const activeClients = [
    {
      id: "ac-1",
      lead_id: 22,
      slug: "22-daniela-ramunno-nutri",
      niche: "nutricionista",
      tier: "starter_tier1",
    },
    {
      id: "ac-2",
      lead_id: 33,
      slug: "33-irigoyen-abogado",
      niche: "abogado",
      tier: "autonomous_tier2",
    },
  ];

  const autonomousEvents = [
    { client_slug: "33-irigoyen-abogado", event_type: "appointment_confirmed", count_delta: 4 },
    { client_slug: "33-irigoyen-abogado", event_type: "waitlist_filled", count_delta: 1 },
    { client_slug: "33-irigoyen-abogado", event_type: "review_invite_sent", count_delta: 3 },
    { client_slug: "33-irigoyen-abogado", event_type: "heartbeat", count_delta: 1 },
  ];

  const summary = computeSupabaseMetricsSummary({ leads, activeClients, autonomousEvents });

  assert.equal(summary.totalLeads, 5);
  assert.equal(summary.uncontactedCount, 1);
  assert.equal(summary.contactedCount, 4);
  assert.equal(summary.zohoSentCount, 3);
  assert.equal(summary.previewViewsTotal, 10);
  assert.equal(summary.leadsWithViewsCount, 3);
  assert.equal(summary.ctaClicksTotal, 3);
  assert.equal(summary.themeSwitchesCount, 3);
  assert.equal(summary.hotLeadsCount, 3);
  assert.equal(summary.repliedCount, 2);
  assert.equal(summary.consultationsCount, 2);
  assert.equal(summary.meetingsCount, 2);
  assert.equal(summary.discardedCount, 1);
  assert.equal(summary.activeClientsCount, 2);
  assert.equal(summary.promotionRatePct, 40);

  assert.equal(summary.byNiche.nutricionista.total, 3);
  assert.equal(summary.byNiche.nutricionista.zohoSent, 2);
  assert.equal(summary.byNiche.nutricionista.previewViews, 8);
  assert.equal(summary.byNiche.nutricionista.ctaClicks, 3);
  assert.equal(summary.byNiche.nutricionista.activeClients, 1);
  assert.equal(summary.byNiche.nutricionista.responseRatePct, 50);

  assert.equal(summary.byNiche.abogado.total, 2);
  assert.equal(summary.byNiche.abogado.discarded, 1);
  assert.equal(summary.byNiche.abogado.consultations, 1);
  assert.equal(summary.byNiche.abogado.activeClients, 1);

  assert.equal(summary.byBucket["Cubeta A"].total, 3);
  assert.equal(summary.byBucket["Cubeta A"].zohoSent, 2);
  assert.equal(summary.byBucket["Cubeta A"].previewViews, 8);
  assert.equal(summary.byBucket["Cubeta A"].ctaClicks, 3);
  assert.equal(summary.byBucket["Cubeta B"].total, 2);
  assert.equal(summary.byBucket["Cubeta B"].zohoSent, 1);
  assert.equal(summary.byBucket["Cubeta B"].consultations, 1);

  assert.deepEqual(summary.themePreferences, {
    "Clinical Cyan": 2,
    "Obsidian Gold": 1,
  });

  assert.equal(summary.autonomousEventsSummary.totalEvents, 9);
  assert.equal(summary.autonomousEventsSummary.byType.appointment_confirmed, 4);
  assert.equal(summary.autonomousEventsSummary.byType.waitlist_filled, 1);
  assert.equal(summary.autonomousEventsSummary.byType.review_invite_sent, 3);
  assert.equal(summary.autonomousEventsSummary.byType.heartbeat, 1);

  assert.ok(Array.isArray(summary.recommendations) && summary.recommendations.length > 0);
  assert.equal(
    summary.recommendations.some((r) => /\bcliente\(s\)\b/i.test(r)),
    false,
    "Las recomendaciones deben respetar GLOSSARY.md ('prestador', nunca 'cliente')"
  );

  // Leads descartados sin contacto previo (ej. #14-#23 expirados) no deben inflar contactedCount
  // y una consultoría en un lead no-hot no debe ocultar un hot lead sin consultoría
  const edgeSummary = computeSupabaseMetricsSummary({
    leads: [
      {
        id: 14,
        slug: "14-melisa-ciccioli-nutri",
        niche: "nutricionista",
        funnel_status: "6. Descartado",
        response_status: "Sin Contactar",
        business_status: "Descartado (Expiró 7d)",
        metadata: { website_bucket: "cubeta_a", email_outreach: { status: "skipped_no_email" } },
      },
      {
        id: 15,
        slug: "15-franco-diaz-nutri",
        niche: "nutricionista",
        funnel_status: "2. Contactado",
        response_status: "Esperando Respuesta",
        metadata: {
          website_bucket: "cubeta_a",
          email_outreach: { status: "sent", bucket: "Cubeta A" },
          telemetry: { views_count: 2, cta_clicks: 0, is_hot_lead: true },
        },
      },
      {
        id: 16,
        slug: "16-en-cuerpo-y-alma-nutri",
        niche: "nutricionista",
        funnel_status: "3. Reunión Agendada",
        response_status: "Respondio",
        meeting_booked: true,
        metadata: { website_bucket: "cubeta_a", email_outreach: { status: "sent", bucket: "Cubeta A" } },
      },
    ],
  });
  assert.equal(edgeSummary.totalLeads, 3);
  assert.equal(edgeSummary.discardedCount, 1);
  assert.equal(edgeSummary.contactedCount, 2);
  assert.equal(edgeSummary.uncontactedCount, 0);
  assert.equal(edgeSummary.hotLeadsPendingCount, 1);
});

test("T63.3 - runContinuousImprovement consulta Supabase online y degrada limpio sin red", async () => {
  const fakeClient = createFakeSupabaseClient({
    leads: [
      {
        id: 10,
        slug: "10-lucila-fagnani-nutri",
        name: "Lic. Lucila Fagnani",
        niche: "nutricionista",
        funnel_status: "2. Contactado",
        response_status: "Interesado",
        meeting_booked: true,
        metadata: {
          website_bucket: "cubeta_a",
          email_outreach: { status: "sent", bucket: "Cubeta A" },
          telemetry: { views_count: 2, cta_clicks: 1, selected_theme: "Original", is_hot_lead: true },
        },
      },
    ],
    activeClients: [
      { id: "ac-1", lead_id: 10, slug: "10-lucila-fagnani-nutri", niche: "nutricionista", tier: "starter_tier1" },
    ],
    autonomousEvents: [
      { client_slug: "10-lucila-fagnani-nutri", event_type: "review_invite_sent", count_delta: 2 },
    ],
  });

  const onlineRes = await runContinuousImprovement({ supabaseClient: fakeClient });
  assert.equal(onlineRes.source, "supabase");
  assert.equal(onlineRes.offline, false);
  assert.equal(onlineRes.summary.totalLeads, 1);
  assert.equal(onlineRes.summary.activeClientsCount, 1);
  assert.equal(onlineRes.summary.autonomousEventsSummary.totalEvents, 2);

  // Offline degradation
  const offlineClient = createFakeSupabaseClient({
    failTable: "*",
    failError: new TypeError("fetch failed"),
  });
  const offlineRes = await runContinuousImprovement({ supabaseClient: offlineClient });
  assert.equal(offlineRes.offline, true);
  assert.equal(offlineRes.summary.totalLeads, 0);
  assert.ok(Array.isArray(offlineRes.summary.recommendations));
});

test("T63.4 - loadLocalClients normaliza 'Sin contactar' y evaluateLeadLifecycle clasifica desde Supabase sin falsas renovaciones", (t) => {
  const tempClientsDir = mkdtempSync(join(tmpdir(), "nexobow-lifecycle-eval-"));
  t.after(() => rmSync(tempClientsDir, { recursive: true, force: true }));

  writeFileSync(
    join(tempClientsDir, "_ficha-template.md"),
    '---\nsheet_id: 0\nnombre: Plantilla\nlead_status: "1. Prospecto Identificado"\n---\n',
    "utf8"
  );
  writeFileSync(
    join(tempClientsDir, "demo-clinica.md"),
    '---\nsheet_id: 0\nslug: demo-clinica\nnombre: Demo Clínica\nlead_status: "1. Prospecto Identificado"\n---\n',
    "utf8"
  );
  writeFileSync(
    join(tempClientsDir, "14-melisa-ciccioli-nutri.md"),
    '---\nsheet_id: 14\nslug: 14-melisa-ciccioli-nutri\nnombre: Lic. Melisa Ciccioli\nwhatsapp: "+5491164855933"\nlead_status: Sin contactar\nlast_activity_at: "2026-11-11"\nexpires_at: "2026-11-18"\n---\n',
    "utf8"
  );
  writeFileSync(
    join(tempClientsDir, "24-centro-odontologico-odonto.md"),
    '---\nsheet_id: 24\nslug: 24-centro-odontologico-odonto\nnombre: Centro Odonto\nwhatsapp: "+5491144445555"\nlead_status: "1. Prospecto Identificado"\nlast_activity_at: "2026-11-24"\nexpires_at: "2026-12-01"\n---\n',
    "utf8"
  );
  writeFileSync(
    join(tempClientsDir, "25-san-isidro-odonto.md"),
    '---\nsheet_id: 25\nslug: 25-san-isidro-odonto\nnombre: San Isidro Odonto\nwhatsapp: "+5491155556666"\nlead_status: "1. Prospecto Identificado"\nlast_activity_at: "2026-11-25"\nexpires_at: "2026-12-02"\n---\n',
    "utf8"
  );

  const clients = loadLocalClients(tempClientsDir);
  assert.equal(clients.length, 5);
  const client14 = clients.find((c) => c.slug === "14-melisa-ciccioli-nutri");
  assert.equal(client14.lead_status, "1. Prospecto Identificado");

  const supabaseLeads = [
    {
      id: 14,
      slug: "14-melisa-ciccioli-nutri",
      name: "Lic. Melisa Ciccioli",
      funnel_status: "1. Prospecto Identificado",
      business_status: "En Proceso",
      last_activity_at: "2026-11-11T12:00:00.000Z",
    },
    {
      id: 24,
      slug: "24-centro-odontologico-odonto",
      name: "Centro Odonto",
      funnel_status: "2. Contactado",
      business_status: "En Proceso",
      last_activity_at: "2026-11-24T12:00:00.000Z",
    },
    {
      id: 25,
      slug: "25-san-isidro-odonto",
      name: "San Isidro Odonto",
      funnel_status: "1. Prospecto Identificado",
      business_status: "En Proceso",
      last_activity_at: "2026-11-25T12:00:00.000Z",
    },
    {
      id: 9,
      slug: "9-lucia-vega-nutri",
      name: "Lic. Lucía Vega",
      funnel_status: "1. Prospecto Identificado",
      business_status: "En Proceso",
      last_activity_at: "2026-11-11T12:00:00.000Z",
    },
    {
      id: 10,
      slug: "10-lucila-fagnani-nutri",
      name: "Lic. Lucila Fagnani",
      funnel_status: "5. Negociación / Cierre",
      business_status: "Ganado",
      last_activity_at: "2026-11-11T12:00:00.000Z",
    },
  ];

  const report = evaluateLeadLifecycle({
    clients,
    supabaseLeads,
    today: "2026-11-30",
  });

  assert.equal(report.skippedProtected.length, 2);
  assert.equal(report.renewed.length, 1);
  assert.equal(report.renewed[0].slug, "24-centro-odontologico-odonto");
  assert.equal(report.renewed[0].newStatus, "2. Contactado");
  assert.equal(report.renewed[0].expires_at, "2026-12-07");

  assert.equal(report.alerts.length, 1);
  assert.equal(report.alerts[0].slug, "25-san-isidro-odonto");
  assert.equal(report.alerts[0].inactivityDays, 5);
  assert.equal(report.alerts[0].daysRemaining, 2);
  assert.match(report.alerts[0].urgencyWaLink, /^https:\/\/wa\.me\/5491155556666\?text=/);

  assert.equal(report.toPurge.length, 1);
  assert.equal(report.toPurge[0].slug, "14-melisa-ciccioli-nutri");
  assert.equal(report.toPurge[0].inactivityDays, 19);
  assert.equal(report.toPurge[0].targetFunnelStatus, "6. Descartado");
  assert.equal(report.toPurge[0].targetBusinessStatus, "Descartado (Expiró 7d)");

  assert.equal(report.remoteToExpire.length, 1);
  assert.equal(report.remoteToExpire[0].slug, "9-lucia-vega-nutri");
  assert.equal(report.remoteToExpire[0].targetFunnelStatus, "6. Descartado");
});

test("T63.5 - runLeadLifecycle purga clones vencidos locales y conserva registro 90d en Supabase como 6. Descartado", async (t) => {
  function seedTempRepo(prefix) {
    const repo = mkdtempSync(join(tmpdir(), prefix));
    t.after(() => rmSync(repo, { recursive: true, force: true }));

    mkdirSync(join(repo, "clients"), { recursive: true });
    mkdirSync(join(repo, "sites", "demo-clinica"), { recursive: true });
    mkdirSync(join(repo, "dist-previews", "demo-clinica"), { recursive: true });
    mkdirSync(join(repo, "sites", "14-melisa-ciccioli-nutri"), { recursive: true });
    mkdirSync(join(repo, "assets", "14-melisa-ciccioli-nutri"), { recursive: true });
    mkdirSync(join(repo, "dist-previews", "14-melisa-ciccioli-nutri"), { recursive: true });

    writeFileSync(join(repo, "clients", "_ficha-template.md"), "---\nsheet_id: 0\n---\n", "utf8");
    writeFileSync(join(repo, "clients", "demo-clinica.md"), "---\nsheet_id: 0\nslug: demo-clinica\n---\n", "utf8");
    writeFileSync(join(repo, "sites", "demo-clinica", "index.html"), "<html>demo</html>", "utf8");
    writeFileSync(join(repo, "dist-previews", "demo-clinica", "index.html"), "<html>demo</html>", "utf8");

    writeFileSync(
      join(repo, "clients", "14-melisa-ciccioli-nutri.md"),
      '---\nsheet_id: 14\nslug: 14-melisa-ciccioli-nutri\nnombre: Lic. Melisa Ciccioli\nlead_status: Sin contactar\nlast_activity_at: "2026-11-11"\nexpires_at: "2026-11-18"\n---\n',
      "utf8"
    );
    writeFileSync(join(repo, "sites", "14-melisa-ciccioli-nutri", "index.html"), "<html>14</html>", "utf8");
    writeFileSync(join(repo, "assets", "14-melisa-ciccioli-nutri", "lead-raw.json"), "{}", "utf8");
    writeFileSync(join(repo, "dist-previews", "14-melisa-ciccioli-nutri", "index.html"), "<html>14</html>", "utf8");

    return repo;
  }

  const tempRepo = seedTempRepo("nexobow-lifecycle-e2e-");
  const fakeClient = createFakeSupabaseClient({
    leads: [
      {
        id: 14,
        slug: "14-melisa-ciccioli-nutri",
        name: "Lic. Melisa Ciccioli",
        funnel_status: "Sin contactar",
        business_status: "En Proceso",
        last_activity_at: "2026-11-11T12:00:00.000Z",
        expires_at: "2026-11-18T23:59:59.000Z",
      },
    ],
  });

  // 1. Dry-run no borra ni muta Supabase
  const dryRes = await runLeadLifecycle({
    dryRun: true,
    today: "2026-11-30",
    repoRoot: tempRepo,
    supabaseClient: fakeClient,
  });
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.report.toPurge.length, 1);
  assert.equal(existsSync(join(tempRepo, "clients", "14-melisa-ciccioli-nutri.md")), true);
  assert.equal(existsSync(join(tempRepo, "sites", "14-melisa-ciccioli-nutri")), true);
  assert.equal(fakeClient.operations.some((op) => op.op === "update" || op.op === "delete"), false);

  // 2. Purga real elimina clon local y marca 6. Descartado sin borrar registro Supabase
  const realRes = await runLeadLifecycle({
    dryRun: false,
    today: "2026-11-30",
    repoRoot: tempRepo,
    supabaseClient: fakeClient,
  });
  assert.equal(realRes.dryRun, false);
  assert.equal(realRes.purgedLocal.length, 1);
  assert.equal(realRes.pendingRemoteSync.length, 0);
  assert.equal(existsSync(join(tempRepo, "clients", "14-melisa-ciccioli-nutri.md")), false);
  assert.equal(existsSync(join(tempRepo, "sites", "14-melisa-ciccioli-nutri")), false);
  assert.equal(existsSync(join(tempRepo, "assets", "14-melisa-ciccioli-nutri")), false);
  assert.equal(existsSync(join(tempRepo, "dist-previews", "14-melisa-ciccioli-nutri")), false);

  // Protegidos intactos
  assert.equal(existsSync(join(tempRepo, "clients", "_ficha-template.md")), true);
  assert.equal(existsSync(join(tempRepo, "clients", "demo-clinica.md")), true);
  assert.equal(existsSync(join(tempRepo, "sites", "demo-clinica", "index.html")), true);
  assert.equal(existsSync(join(tempRepo, "dist-previews", "demo-clinica", "index.html")), true);

  // Registro conservado 90 días en Supabase como 6. Descartado
  const sbRows = fakeClient.getRows("leads");
  assert.equal(sbRows.length, 1);
  assert.equal(sbRows[0].funnel_status, "6. Descartado");
  assert.equal(sbRows[0].business_status, "Descartado (Expiró 7d)");
  assert.equal(fakeClient.operations.some((op) => op.op === "delete"), false);

  // 3. Sin red purga clones locales y emite parte estructurado pendingRemoteSync
  const offlineRepo = seedTempRepo("nexobow-lifecycle-offline-");
  const offlineClient = createFakeSupabaseClient({
    failTable: "*",
    failError: new TypeError("fetch failed"),
  });
  const offlineRes = await runLeadLifecycle({
    dryRun: false,
    today: "2026-11-30",
    repoRoot: offlineRepo,
    supabaseClient: offlineClient,
  });
  assert.equal(offlineRes.offline, true);
  assert.equal(existsSync(join(offlineRepo, "clients", "14-melisa-ciccioli-nutri.md")), false);
  assert.equal(existsSync(join(offlineRepo, "clients", "demo-clinica.md")), true);
  assert.equal(offlineRes.pendingRemoteSync.length, 1);
  assert.equal(offlineRes.pendingRemoteSync[0].slug, "14-melisa-ciccioli-nutri");
  assert.equal(offlineRes.pendingRemoteSync[0].targetFunnelStatus, "6. Descartado");
  assert.equal(offlineRes.pendingRemoteSync[0].targetBusinessStatus, "Descartado (Expiró 7d)");
});
