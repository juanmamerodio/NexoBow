// tests/admin-cockpit-e2e.test.mjs — Suite de Integración Punta a Punta, Settings & Verificación 0-JS (Ticket 46)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  acquireWebDistLock,
  ensureWebDistBuiltOnce,
  WEB_DIST_DIR,
} from "./helpers/web-dist.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function assertPublicPageZeroJs(auditHtmlDocument, relPage, { exactConsentLoader = false } = {}) {
  const pagePath = join(WEB_DIST_DIR, relPage);
  assert.ok(existsSync(pagePath), `Debe existir la página pública compilada ${relPage}`);
  const html = readFileSync(pagePath, "utf8");
  const report = auditHtmlDocument(html, {
    mode: "web",
    distDir: WEB_DIST_DIR,
    requireWhatsappCta: false,
  });

  assert.equal(
    report.ok,
    true,
    `Auditoría fallida en ${relPage}: ${report.errors.join("; ")}`
  );
  assert.equal(
    report.executableScriptCount,
    0,
    `${relPage} debe tener exactamente 0 scripts ejecutables de negocio`
  );
  assert.equal(
    report.jsBytes,
    0,
    `${relPage} debe tener 0 bytes de JS de negocio`
  );
  if (exactConsentLoader) {
    assert.equal(
      report.consentLoaderCount,
      1,
      `${relPage} debe incluir únicamente 1 cargador aislado de consentimiento`
    );
  } else {
    assert.ok(
      report.consentLoaderCount <= 1,
      `${relPage} puede incluir como máximo 1 cargador aislado de consentimiento`
    );
  }
  assert.doesNotMatch(
    html,
    /<script\b[^>]*src=["'][^"']*googletagmanager\.com\/gtag\/js/i,
    `No debe precargarse gtag.js sin consentimiento previo en ${relPage}`
  );
  assert.doesNotMatch(
    html,
    /\/_astro\/[^"']*\.js/i,
    `${relPage} no debe referenciar ni precargar chunks JS del panel administrativo`
  );
  return html;
}

test("T46: End-to-End Integration, Settings & Verificación de Aislamiento 0-JS", async (t) => {
  // -------------------------------------------------------------
  // 1. Diagnóstico de Plataforma y Healthcheck (web/src/lib/settings.ts)
  // -------------------------------------------------------------
  await t.test("1. Módulo settings.ts: tablas, ofuscación, variables de entorno y healthcheck", async () => {
    const {
      ADMIN_DATABASE_TABLES,
      maskSecretKey,
      getEnvironmentDiagnostics,
      getZeroJsAuditSummary,
      checkSupabaseHealth,
      clearPlatformCache,
    } = await import("../web/src/lib/settings.ts");

    // Verificar las 8 tablas del Cockpit y Gate 1
    assert.equal(ADMIN_DATABASE_TABLES.length, 8, "Deben existir exactamente 8 tablas registradas");
    const tableNames = ADMIN_DATABASE_TABLES.map((t) => t.name);
    assert.deepEqual(
      tableNames.sort(),
      [
        "active_clients",
        "alaynow_videos",
        "autonomous_events",
        "financial_transactions",
        "habit_logs",
        "habits",
        "leads",
        "schedule_blocks",
      ].sort(),
      "Las tablas deben coincidir con los 8 módulos registrados en Admin"
    );

    // Verificar enmascaramiento seguro
    assert.equal(maskSecretKey(null), "No configurado");
    assert.equal(maskSecretKey(""), "No configurado");
    assert.equal(maskSecretKey("https://demo-project.supabase.co/rest/v1"), "https://demo-project.supabase.co");
    assert.equal(maskSecretKey("juanma@nexobow.site"), "j***a@nexobow.site");
    assert.equal(maskSecretKey("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret"), "eyJh••••••••cret");

    // Verificar diagnóstico de variables de entorno
    const envReports = getEnvironmentDiagnostics({
      PUBLIC_SUPABASE_URL: "https://custom-project.supabase.co",
      PUBLIC_SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummykey1234",
      ADMIN_OWNER_EMAIL: "juanma@nexobow.site",
      NEXOBOW_ROOT_DOMAIN: "nexobow.site",
    });

    assert.equal(envReports.length, 4);
    const urlReport = envReports.find((e) => e.key === "PUBLIC_SUPABASE_URL");
    assert.ok(urlReport?.configured);
    assert.equal(urlReport?.maskedValue, "https://custom-project.supabase.co");

    // Verificar auditoría de arquitectura 0-JS
    const zeroJsSummary = getZeroJsAuditSummary();
    assert.equal(zeroJsSummary.isolated, true);
    assert.equal(zeroJsSummary.publicLanding0Js, true);
    assert.equal(zeroJsSummary.adminIslandMounted, true);
    assert.equal(zeroJsSummary.publicScriptsCount, 0);
    assert.equal(zeroJsSummary.maxAssetBudgetMb, 25);

    // Ejecutar healthcheck de Supabase con mock client
    const mockSupabase = {
      from(tableName) {
        return {
          select(_cols, _opts) {
            return Promise.resolve({
              count: tableName === "leads" ? 25 : 10,
              data: null,
              error: null,
            });
          },
        };
      },
    };

    const health = await checkSupabaseHealth({
      supabaseClient: mockSupabase,
      user: {
        id: "owner-123",
        email: "juanma@nexobow.site",
        user_metadata: { role: "admin" },
      },
    });

    assert.ok(health.connected, "El healthcheck debe reportar conexión exitosa");
    assert.ok(health.latencyMs >= 0, "Debe medir la latencia en ms");
    assert.equal(health.session.isOwner, true, "El usuario juanma@nexobow.site debe ser identificado como owner");
    assert.equal(health.tables.length, 8, "Debe reportar el conteo de las 8 tablas");
    const leadsTable = health.tables.find((t) => t.name === "leads");
    assert.equal(leadsTable?.count, 25);

    // Verificar limpieza segura de caché
    assert.equal(clearPlatformCache(), true);
  });

  // -------------------------------------------------------------
  // 2. Supabase Realtime Channel (web/src/lib/realtime.ts)
  // -------------------------------------------------------------
  await t.test("2. Sincronización en tiempo real con Supabase Realtime y gestión de canales", async () => {
    const { subscribeToAdminRealtime } = await import("../web/src/lib/realtime.ts");

    let statusReceived = "";
    const receivedEvents = [];

    const channel = subscribeToAdminRealtime(null, {
      channelName: "e2e-test-channel",
      onStatusChange: (status) => {
        statusReceived = status;
      },
      onEvent: (event) => {
        receivedEvents.push(event);
      },
    });

    assert.equal(channel.channelName, "e2e-test-channel");
    assert.equal(channel.tables.length, 8);
    assert.ok(channel.tables.includes("active_clients"));
    assert.ok(channel.tables.includes("autonomous_events"));

    // Esperar tick asíncrono para status
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(statusReceived, "SUBSCRIBED");
    assert.equal(channel.status, "SUBSCRIBED");

    // Simular mutación en tiempo real en la tabla leads
    channel.simulateEvent({
      table: "leads",
      eventType: "INSERT",
      new: { id: 99, slug: "nuevo-lead", name: "Dr. Mock" },
    });

    assert.equal(receivedEvents.length, 1);
    assert.equal(receivedEvents[0].table, "leads");
    assert.equal(receivedEvents[0].eventType, "INSERT");
    assert.equal(receivedEvents[0].new.id, 99);
    assert.ok(receivedEvents[0].timestamp);

    // Desuscribir canal
    await channel.unsubscribe();
    assert.equal(channel.status, "CLOSED");
    assert.equal(statusReceived, "CLOSED");
  });

  // -------------------------------------------------------------
  // 3. Flujo E2E de Autenticación, Navegación y Rutas del Cockpit
  // -------------------------------------------------------------
  await t.test("3. Resolución de rutas protegidas y navegación de los 8 submódulos administrativos", async () => {
    const { resolveAdminRouteState } = await import("../web/src/lib/supabase.ts");
    const ownerEmail = "juanma@nexobow.site";

    // A. Sin usuario -> Redirección a login
    const anonState = resolveAdminRouteState({
      user: null,
      ownerEmail,
      currentPath: "/admin",
    });
    assert.equal(anonState.state, "unauthenticated");
    assert.equal(anonState.authorized, false);
    assert.equal(anonState.redirect, "/admin/login");

    // B. Usuario no autorizado -> forbidden
    const intruderState = resolveAdminRouteState({
      user: { id: "hacker-1", email: "extraño@gmail.com" },
      ownerEmail,
      currentPath: "/admin/settings",
    });
    assert.equal(intruderState.state, "forbidden");
    assert.equal(intruderState.authorized, false);

    // C. Owner con mayúsculas y espacios -> autorizado
    const ownerUser = { id: "owner-juanma", email: "  JUANMA@NEXOBOW.SITE  " };
    const allRoutes = [
      "/admin",
      "/admin/crm",
      "/admin/clients",
      "/admin/finances",
      "/admin/calendar",
      "/admin/alaynow",
      "/admin/habits",
      "/admin/settings",
    ];

    for (const route of allRoutes) {
      const state = resolveAdminRouteState({
        user: ownerUser,
        ownerEmail,
        currentPath: route,
      });
      assert.equal(state.state, "authorized", `Ruta ${route} debe ser autorizada para el owner`);
      assert.equal(state.authorized, true);
    }
  });

  // -------------------------------------------------------------
  // 4. Mutaciones Cruzadas y Reflejo Inmediato en el Cockpit
  // -------------------------------------------------------------
  await t.test("4. Mutaciones en CRM, Finanzas, Hábitos y Calendario se consolidan en el Cockpit", async () => {
    const { aggregateCockpitData } = await import("../web/src/lib/cockpit.ts");

    const todayDate = new Date("2026-11-03T10:00:00.000Z");

    // 1. Mutación en CRM: Lead próximo a vencer (<48hs)
    const testLeads = [
      {
        id: 101,
        slug: "101-roberto-gomez-abog",
        name: "Dr. Roberto Gómez",
        niche: "abogado",
        funnel_status: "2. Contactado / Demo Enviada",
        phone: "+54 9 11 4455-6677",
        last_activity_at: "2026-10-28T09:00:00.000Z",
        expires_at: "2026-11-04T09:00:00.000Z", // Vence en 23h (<48hs)
      },
    ];

    // 2. Mutación en Finanzas: Transacción de ingreso en ARS
    const testTransactions = [
      {
        id: "tx-1",
        business_unit: "nexobow",
        flow_type: "ingreso",
        recurrence: "one_off",
        category: "setup_web",
        description: "Cobro Setup Plan Core - Dr. Gómez",
        amount: 189999,
        currency: "ARS",
        transaction_date: "2026-11-02",
      },
      {
        id: "tx-2",
        business_unit: "gastos_operativos",
        flow_type: "gasto",
        recurrence: "recurring",
        category: "infraestructura",
        description: "Cloudflare Pages & Domains",
        amount: 20000,
        currency: "ARS",
        transaction_date: "2026-11-01",
      },
    ];

    // 3. Mutación en Calendario: Bloque para el día de hoy
    const testBlocks = [
      {
        id: "block-today-1",
        day_of_week: 2, // Martes 2026-11-03
        category: "prospeccion",
        start_time: "09:00",
        end_time: "11:00",
        title: "Prospección CABA Nutricionistas",
        is_completed: true,
      },
    ];

    // 4. Mutación en Hábitos: Hábito completado hoy
    const testHabits = [
      {
        id: "habit-entrenamiento",
        name: "Entrenamiento de Fuerza",
        title: "Entrenamiento de Fuerza",
        pillar: "salud",
        icon: "Dumbbell",
        color: "#10B981",
        weekly_frequency: 5,
        created_at: "2026-10-01",
      },
    ];
    const testHabitLogs = [
      {
        id: "log-1",
        habit_id: "habit-entrenamiento",
        completed_date: "2026-11-03",
        created_at: "2026-11-03T08:00:00.000Z",
      },
    ];

    // Ejecutar agregación del Cockpit
    const cockpit = aggregateCockpitData({
      leads: testLeads,
      habits: testHabits,
      habitLogs: testHabitLogs,
      scheduleBlocks: testBlocks,
      videos: [],
      transactions: testTransactions,
      today: todayDate,
    });

    // Verificaciones de reflejo inmediato en el Cockpit:
    // A. Alerta TTL de urgencia
    assert.equal(cockpit.ttlAlerts.length, 1);
    assert.equal(cockpit.ttlAlerts[0].id, 101);
    assert.ok(cockpit.ttlAlerts[0].whatsappUrl.includes("5491144556677"));
    assert.equal(cockpit.urgentAlertsCount, 1);

    // B. Cashflow consolidado del mes
    assert.equal(cockpit.cashflow.incomeArs, 189999);
    assert.equal(cockpit.cashflow.expenseArs, 20000);
    assert.equal(cockpit.cashflow.netCashflowArs, 169999);
    assert.ok(cockpit.cashflow.netMarginPercentage > 80);

    // C. Agenda de hoy
    assert.equal(cockpit.todayBlocks.length, 1);
    assert.equal(cockpit.todayBlocks[0].title, "Prospección CABA Nutricionistas");
    assert.equal(cockpit.todayBlocks[0].isCompleted, true);

    // D. Hábitos de hoy y completitud
    assert.equal(cockpit.todayHabits.length, 1);
    assert.equal(cockpit.todayHabits[0].title, "Entrenamiento de Fuerza");
    assert.equal(cockpit.todayHabits[0].isCompleted, true);
    assert.equal(cockpit.habitsTodayProgress, 100);
  });

  // -------------------------------------------------------------
  // 5. Verificación de Aislamiento Estricto 0-JS en web/
  // -------------------------------------------------------------
  await t.test("5. Aislamiento Estricto 0-JS: web/dist/index.html sin scripts ejecutables y bundle confinado a /admin", async () => {
    const webDistPath = join(WEB_DIST_DIR, "index.html");
    const adminAstroPath = join(REPO_ROOT, "web", "src", "pages", "admin", "[...all].astro");
    const adminAppPath = join(REPO_ROOT, "web", "src", "components", "admin", "AdminApp.tsx");
    const settingsViewPath = join(REPO_ROOT, "web", "src", "components", "admin", "views", "SettingsView.tsx");

    assert.ok(existsSync(adminAstroPath), "web/src/pages/admin/[...all].astro debe existir");
    assert.ok(existsSync(adminAppPath), "AdminApp.tsx debe existir");
    assert.ok(existsSync(settingsViewPath), "SettingsView.tsx debe existir");

    // Verificar que AdminApp enruta a SettingsView y ClientsView
    const adminAppContent = readFileSync(adminAppPath, "utf8");
    assert.ok(adminAppContent.includes("SettingsView"), "AdminApp debe importar SettingsView");
    assert.ok(adminAppContent.includes("ClientsView"), "AdminApp debe importar ClientsView");
    assert.ok(
      adminAppContent.includes('currentPath === "/admin/settings"'),
      "AdminApp debe enrutar /admin/settings"
    );
    assert.ok(
      adminAppContent.includes('currentPath === "/admin/clients"'),
      "AdminApp debe enrutar /admin/clients"
    );

    const releaseWebDistLock = acquireWebDistLock();
    try {
      ensureWebDistBuiltOnce({ alreadyLocked: true });
      assert.ok(existsSync(webDistPath), "web/dist/index.html debe existir para la verificación");
      assert.ok(
        existsSync(join(WEB_DIST_DIR, "admin", "settings", "index.html")),
        "web/dist/admin/settings/index.html debe generarse en el build"
      );
      assert.ok(
        existsSync(join(WEB_DIST_DIR, "admin", "clients", "index.html")),
        "web/dist/admin/clients/index.html debe generarse en el build"
      );

      const { auditHtmlDocument } = await import("../scripts/audit-site.mjs");
      assertPublicPageZeroJs(auditHtmlDocument, "index.html", { exactConsentLoader: true });

      const adminDistPath = join(WEB_DIST_DIR, "admin", "index.html");
      if (existsSync(adminDistPath)) {
        const adminHtml = readFileSync(adminDistPath, "utf8");
        assert.doesNotMatch(
          adminHtml,
          /data-nexobow-consent-loader/i,
          "La ruta /admin debe excluir explícitamente el cargador de consentimiento/GA4"
        );
      }
    } finally {
      releaseWebDistLock();
    }
  });

  // -------------------------------------------------------------
  // 6. Frente F E2E: Rutina Escuela + Prospección, Tiers Routemap y Sustantivo por Rubro
  // -------------------------------------------------------------
  await t.test("6. Frente F E2E: SCHOOL_AND_PROSPECTING_PRESET se refleja en Cockpit Diario junto con Tiers y alertas contextuales", async () => {
    const { SCHOOL_AND_PROSPECTING_PRESET } = await import(
      join(REPO_ROOT, "web", "src", "lib", "schedule.ts")
    );
    const { CATEGORIES_BY_UNIT } = await import(
      join(REPO_ROOT, "web", "src", "lib", "finances.ts")
    );
    const { aggregateCockpitData } = await import(
      join(REPO_ROOT, "web", "src", "lib", "cockpit.ts")
    );

    const monday = new Date("2026-11-02T12:00:00Z"); // Lunes = 1
    const summary = aggregateCockpitData({
      leads: [
        {
          id: 55,
          slug: "55-benitez-abogado",
          name: "Dr. Gonzalo Benítez",
          niche: "abogado",
          phone: "+5491148209123",
          funnel_status: "1. Prospecto Identificado",
          expires_at: new Date(monday.getTime() + 18 * 60 * 60 * 1000).toISOString(),
        },
      ],
      habits: [],
      habitLogs: [],
      scheduleBlocks: SCHOOL_AND_PROSPECTING_PRESET,
      videos: [],
      transactions: [
        {
          id: 1,
          business_unit: "nexobow",
          flow_type: "ingreso",
          category: CATEGORIES_BY_UNIT.nexobow[1], // Tier 2 · Setup Autonomous ($549.999 ARS)
          description: "Setup Autonomous Estudio Benítez",
          amount: 549999,
          currency: "ARS",
          exchange_rate: 1250,
          recurrence: "unico",
          transaction_date: "2026-11-02",
        },
      ],
      today: monday,
    });

    assert.equal(summary.todayBlocks.length, 2, "El lunes debe tener 2 bloques (Escuela + Prospección)");
    assert.equal(summary.todayBlocks[0].title, "Cursada Escuela (Mañana)");
    assert.equal(summary.todayBlocks[1].title, "Sprint Prospección NexoBow (45m)");
    assert.equal(summary.cashflow.netCashflowArs, 549999);
    assert.ok(decodeURIComponent(summary.ttlAlerts[0].whatsappUrl).includes("tu estudio"));
  });

  // -------------------------------------------------------------
  // 7. Ticket #53 Gate 0 E2E: Verdad Única en Cockpit, Hot-Leads y Cierre Frente G
  // -------------------------------------------------------------
  await t.test("7. Ticket #53 Gate 0 E2E: fetchDailyCockpitSummary sin datos fantasma cuando Supabase está online (error === null), Hot-Leads y cierre de Frente G", async () => {
    const { fetchDailyCockpitSummary } = await import(
      join(REPO_ROOT, "web", "src", "lib", "cockpit.ts")
    );

    const createMockSupabaseClient = (tableRows = {}) => ({
      from(tableName) {
        const result = { data: tableRows[tableName] ?? [], error: null };
        const builder = {
          select() { return builder; },
          eq() { return builder; },
          gte() { return builder; },
          lte() { return builder; },
          order() { return builder; },
          then(resolve, reject) {
            return Promise.resolve(result).then(resolve, reject);
          },
        };
        return builder;
      },
    });

    const today = new Date("2026-11-17T12:00:00Z");

    // A. Supabase online vacío en las 8 tablas (error === null, data === []) -> 0 datos fantasma
    const emptyOnlineClient = createMockSupabaseClient({
      leads: [],
      active_clients: [],
      autonomous_events: [],
      habits: [],
      habit_logs: [],
      schedule_blocks: [],
      alaynow_videos: [],
      financial_transactions: [],
    });

    const emptySummary = await fetchDailyCockpitSummary(today, emptyOnlineClient);
    assert.equal(emptySummary.isOffline, false);
    assert.equal(emptySummary.ttlAlerts.length, 0);
    assert.equal(emptySummary.hotLeads.length, 0);
    assert.equal(emptySummary.activeClientsCount, 0);
    assert.equal(emptySummary.operationalAlerts.length, 0);
    assert.equal(emptySummary.gate1Summary.totalEvents, 0);
    assert.equal(emptySummary.todayHabits.length, 0);
    assert.equal(emptySummary.todayBlocks.length, 0);
    assert.equal(emptySummary.activeVideo, null);
    assert.equal(emptySummary.cashflow.incomeArs, 0);

    // B. Supabase online con Hot-Lead desde /api/ping
    const liveHotLeadClient = createMockSupabaseClient({
      leads: [
        {
          id: 24,
          slug: "24-centro-odonto-palermo",
          name: "Centro Odonto Palermo",
          niche: "odontologo",
          phone: "+5491160001111",
          funnel_status: "2. Contactado",
          demo_url: "https://preview.nexobow.site/24-centro-odonto-palermo/",
          expires_at: "2026-11-22T12:00:00Z",
          metadata: {
            email: "turnos@centropalermo.com.ar",
            email_outreach: { status: "sent", provider: "zoho_mail" },
            telemetry: {
              views_count: 4,
              cta_clicks: 1,
              selected_theme: "Obsidian Gold",
              last_event: "theme_switch",
              last_viewed_at: "2026-11-17T11:55:00Z",
              is_hot_lead: true,
            },
          },
        },
      ],
      habits: [],
      habit_logs: [],
      schedule_blocks: [],
      alaynow_videos: [],
      financial_transactions: [],
    });

    const hotSummary = await fetchDailyCockpitSummary(today, liveHotLeadClient);
    assert.equal(hotSummary.isOffline, false);
    assert.equal(hotSummary.hotLeads.length, 1);
    assert.equal(hotSummary.hotLeads[0].selectedTheme, "Obsidian Gold");
    assert.ok(hotSummary.hotLeads[0].whatsappUrl.includes("Obsidian%20Gold"));

    // C. Documentación de cierre Frente G / Ticket #53
    const ticketsMd = readFileSync(join(REPO_ROOT, "tickets.md"), "utf8");
    const memoryMd = readFileSync(join(REPO_ROOT, "memory.md"), "utf8");
    const brainMd = readFileSync(join(REPO_ROOT, "brain.md"), "utf8");
    assert.match(ticketsMd, /- \[x\] \[53:.*?\(`done`\)/, "tickets.md debe marcar el Ticket #53 como done");
    assert.match(memoryMd, /Ticket #53/i, "memory.md debe documentar el Ticket #53");
    assert.match(brainMd, /Ticket #53/i, "brain.md debe documentar el Ticket #53");
  });

  // -------------------------------------------------------------
  // 8. Ticket #68: Code-Splitting /admin (React.lazy + manualChunks) <= 500 kB & 0 JS público
  // -------------------------------------------------------------
  await t.test("8. Ticket #68: Code-Splitting /admin (React.lazy + manualChunks) mantiene todos los chunks JS <= 500 kB y 0 JS en rutas públicas", async () => {
    const MAX_CHUNK_BYTES = 500_000;
    const ADMIN_APP_MAX_BYTES = 150_000;
    const LAZY_VIEWS = [
      "CockpitView",
      "CrmView",
      "ClientsView",
      "FinanceView",
      "ScheduleView",
      "VideosView",
      "HabitsView",
      "SettingsView",
    ];
    const PUBLIC_PAGES = [
      "index.html",
      "terminos/index.html",
      "privacidad/index.html",
      "solicitud-enviada/index.html",
      "baja-email/index.html",
    ];

    const releaseWebDistLock = acquireWebDistLock();
    try {
      ensureWebDistBuiltOnce({ alreadyLocked: true });

      const astroDir = join(WEB_DIST_DIR, "_astro");
      assert.ok(existsSync(astroDir), "Debe existir web/dist/_astro tras compilar web/");

      const jsChunks = readdirSync(astroDir)
        .filter((name) => name.endsWith(".js"))
        .map((name) => ({
          name,
          bytes: statSync(join(astroDir, name)).size,
        }));

      assert.ok(jsChunks.length > 0, "Debe haber chunks JS generados para /admin en web/dist/_astro/");

      // Aserción 1: Presupuesto Vite <= 500 kB (500_000 bytes)
      const oversized = jsChunks.filter((chunk) => chunk.bytes > MAX_CHUNK_BYTES);
      assert.equal(
        oversized.length,
        0,
        `Ningún chunk JS en web/dist/_astro/ puede superar 500 kB (${MAX_CHUNK_BYTES} B). Excedidos: ${oversized
          .map((c) => `${c.name} (${(c.bytes / 1000).toFixed(2)} kB)`)
          .join(", ")}`
      );

      // Aserción 2: AdminApp liviano + manualChunks (react-vendor, supabase-vendor)
      const adminAppChunks = jsChunks.filter((c) => /^AdminApp\..+\.js$/.test(c.name));
      assert.ok(adminAppChunks.length > 0, "Debe existir al menos un chunk AdminApp.*.js en web/dist/_astro/");
      for (const adminAppChunk of adminAppChunks) {
        assert.ok(
          adminAppChunk.bytes < ADMIN_APP_MAX_BYTES,
          `${adminAppChunk.name} debe pesar < ${(ADMIN_APP_MAX_BYTES / 1000).toFixed(0)} kB tras lazy loading (actual: ${(
            adminAppChunk.bytes / 1000
          ).toFixed(2)} kB)`
        );
      }

      const reactVendorChunk = jsChunks.find((c) => /^react-vendor\..+\.js$/.test(c.name));
      assert.ok(reactVendorChunk, "Debe existir el chunk manual react-vendor.*.js");

      const supabaseVendorChunk = jsChunks.find((c) => /^supabase-vendor\..+\.js$/.test(c.name));
      assert.ok(supabaseVendorChunk, "Debe existir el chunk manual supabase-vendor.*.js");

      // Aserción 3: 8 vistas lazy divididas
      for (const viewName of LAZY_VIEWS) {
        const viewChunkRe = new RegExp(`^${viewName}\\..+\\.js$`);
        const found = jsChunks.find((c) => viewChunkRe.test(c.name));
        assert.ok(found, `Debe existir el chunk lazy independiente para ${viewName} (${viewName}.*.js)`);
      }

      // Aserción 4: 0 JS de negocio ni modulepreload hacia /_astro/*.js en las 5 rutas públicas
      const { auditHtmlDocument } = await import("../scripts/audit-site.mjs");
      for (const relPage of PUBLIC_PAGES) {
        assertPublicPageZeroJs(auditHtmlDocument, relPage);
      }
    } finally {
      releaseWebDistLock();
    }
  });
});

