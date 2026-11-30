#!/usr/bin/env node
/**
 * scripts/sheets-sync.mjs
 * Capa de almacenamiento de leads (LeadStore) con adaptadores para Google Sheets ('gsheets' CLI)
 * y en memoria para pruebas deterministas.
 * Ningún módulo externo invoca el CLI 'gsheets' directamente.
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

try {
  if (existsSync(join(REPO_ROOT, '.env'))) {
    process.loadEnvFile(join(REPO_ROOT, '.env'));
  }
} catch {
  // Ignorar si .env no existe o no puede leerse
}

function fireAndForget(promiseLike) {
  if (promiseLike && typeof promiseLike.then === 'function') {
    promiseLike.then(() => {}, () => {});
  }
}

export const SHEET_COLUMNS_COUNT = 18;
export const DEFAULT_SPREADSHEET_ID = '1fIr3Lug-AALrlGN-Lr3N1syYmMVYTTCaNy0vfXEH2qY';
export const DEFAULT_SHEET_TAB = 'Prospección NexoBow';
export const DEFAULT_SHEET_RANGE = `'${DEFAULT_SHEET_TAB}'!B11:S1000`;
export const DEFAULT_APPEND_ANCHOR = `'${DEFAULT_SHEET_TAB}'!B11`;
export const DEFAULT_KPI_RANGE = `'${DEFAULT_SHEET_TAB}'!A1:S10`;

/**
 * Construye la URL pública oficial de preview con barra final obligatoria.
 */
export function buildPreviewUrl(slug = '', rootDomain = process.env.NEXOBOW_ROOT_DOMAIN || 'nexobow.site') {
  const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return '';
  return `https://preview.${rootDomain}/${cleanSlug}/`;
}

/**
 * Normaliza teléfonos quitando espacios, guiones y signos para comparación.
 */
export function normalizePhone(phone) {
  if (!phone) return '';
  return String(phone).replace(/[^\d+]/g, '');
}

/**
 * Normaliza nombres quitando puntuación y mayúsculas.
 */
export function normalizeText(text) {
  if (!text) return '';
  return String(text).toLowerCase().trim().replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '');
}

/**
 * Abrevia el rubro o nicho para el slug correlativo ({id}-{nombre}-{apellido}-{rubro}).
 */
export function abbreviateRubro(nicho = '') {
  const clean = String(nicho)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  if (clean.includes('nutri')) return 'nutri';
  if (clean.includes('psico')) return 'psico';
  if (clean.includes('abog') || clean.includes('jurid') || clean.includes('legal')) return 'abogado';
  if (clean.includes('odont')) return 'odonto';
  if (clean.includes('kine')) return 'kine';
  if (clean.includes('med') || clean.includes('clin')) return 'medico';
  if (clean.includes('cont')) return 'contador';

  const firstToken = clean.replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)[0];
  return firstToken || 'servicios';
}

/**
 * Construye el slug correlativo 1 a 1 entre la fila del Google Sheet y el archivo Markdown:
 * Ejemplo: { id: 22, displayName: "Lic. Alejandra Martínez", nicho: "nutricionista" } -> "22-alejandra-martinez-nutri"
 */
export function buildCorrelativeSlug({ id, displayName = '', nicho = 'nutricionista' } = {}) {
  const cleanId = String(id ?? '0').trim() || '0';
  const basePart = String(displayName)
    .split(/\s+[-|—–]\s+|,/)[0]
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();

  const stopTitles = new Set([
    'lic',
    'licenciada',
    'licenciado',
    'dr',
    'dra',
    'doctor',
    'doctora',
    'mg',
    'esp',
    'odont',
    'kgo',
    'ing',
    'cont',
    'de',
    'del',
    'la',
    'el',
    'los',
    'las',
    'y',
    'e',
    'en',
    'asoc',
    'asociados',
    'nutricion',
    'nutricionista'
  ]);

  const rawTokens = basePart
    .split(/\s+/)
    .filter(Boolean)
    .filter((tok) => !stopTitles.has(tok));

  // Omitir iniciales de una sola letra (ej: "m" en "lucia m vega") si hay más de 2 tokens
  const tokens =
    rawTokens.length > 2
      ? rawTokens.filter((tok) => tok.length > 1)
      : rawTokens;

  const nameTokens = tokens.length >= 2 ? tokens.slice(0, 2) : tokens.length === 1 ? tokens : ['profesional'];
  const rubroShort = abbreviateRubro(nicho);

  return `${cleanId}-${nameTokens.join('-')}-${rubroShort}`;
}

/**
 * Determina si una URL corresponde a un sitio web corporativo propio existente.
 */
export function isExcludedWebsite(url) {
  if (!url || typeof url !== 'string' || !url.trim()) {
    return false;
  }
  const clean = url.trim().toLowerCase();
  const allowedDirectoriesOrSocials = [
    'instagram.com',
    'facebook.com',
    'linktr.ee',
    'doctoralia.com',
    'linkedin.com',
    'wa.me',
    'whatsapp.com',
    'google.com',
    'maps.google.com'
  ];

  return !allowedDirectoriesOrSocials.some((domain) => clean.includes(domain));
}

/**
 * Filtra prospectos elegibles deduplicando contra el Sheet y omitiendo webs corporativas.
 */
export function filterEligiblePlaces(places, existingKeys = [], limit = 10) {
  const normalizedExisting = new Set(existingKeys.map((k) => normalizeText(k)));

  const eligible = [];
  for (const place of places) {
    if (eligible.length >= limit) break;

    const normName = normalizeText(place.displayName);
    const normPhone = normalizePhone(place.nationalPhoneNumber);

    if (normName && normalizedExisting.has(normName)) {
      continue;
    }
    if (normPhone && normalizedExisting.has(normPhone)) {
      continue;
    }

    if (isExcludedWebsite(place.websiteUri)) {
      continue;
    }

    eligible.push(place);
  }

  return eligible;
}

/**
 * Escapa comas y comillas de cada celda para escritura atómica de 18 columnas.
 */
export function escapeSheetRowValues(row = []) {
  return row
    .map((val) =>
      String(val ?? '')
        .replace(/\r?\n/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/,/g, '\\,')
    )
    .join(',');
}

/**
 * Formatea un prospecto al esquema oficial de 18 columnas de 'Prospección NexoBow' (Columna B a S).
 */
export function formatLeadToSheetRow(lead, rowNumber, customPitchTemplate = null) {
  const normPhone = normalizePhone(lead.nationalPhoneNumber || lead.telefono || lead.whatsapp);
  const waDigits = normPhone.replace(/\+/g, '');
  const resolvedSlug =
    lead.slug ||
    buildCorrelativeSlug({
      id: rowNumber,
      displayName: lead.displayName || lead.nombre,
      nicho: lead.nicho || lead.rubro
    });
  const rootDomain = process.env.NEXOBOW_ROOT_DOMAIN || 'nexobow.site';
  const demoUrl = resolvedSlug ? buildPreviewUrl(resolvedSlug, rootDomain) : '';

  let rawMessage = `Hola ${lead.displayName || lead.nombre || ''}! Estuve viendo su perfil y preparé una propuesta para agendar consultas sin depender de secretaría. Se las dejo acá: ${demoUrl}`;
  if (customPitchTemplate) {
    rawMessage = customPitchTemplate
      .replace(/{nombre}/g, lead.displayName || lead.nombre || '')
      .replace(/{demoUrl}/g, demoUrl);
  }

  const pitchText = encodeURIComponent(rawMessage);
  const waLink = waDigits ? `https://wa.me/${waDigits}?text=${pitchText}` : '';

  const today = new Date().toISOString().split('T')[0];
  const ratingStr = lead.rating ? `★ ${lead.rating} (${lead.userRatingCount || 0} reseñas Google Maps)` : 'Google Maps';
  const notes = `${ratingStr}. Sin web propia detectada.`;

  return [
    rowNumber,                                                  // 1 (Col B). Nº / ID
    lead.displayName || lead.nombre || 'Profesional',           // 2 (Col C). Prospecto / Clínica
    lead.nicho || lead.rubro || 'Salud / Servicios',            // 3 (Col D). Nicho
    'WhatsApp',                                                 // 4 (Col E). Canal Contacto
    waLink,                                                     // 5 (Col F). WhatsApp (link)
    demoUrl,                                                    // 6 (Col G). Web Demo URL
    lead.instagram || '',                                       // 7 (Col H). Usuario / Enlace
    lead.formattedAddress || lead.direccion || 'Buenos Aires',  // 8 (Col I). Ubicación
    '1. Prospecto Identificado',                                // 9 (Col J). Estado del Lead
    today,                                                      // 10 (Col K). 1er Contacto
    '',                                                         // 11 (Col L). Último Contacto
    'Sin Contactar',                                            // 12 (Col M). Respuesta
    'No',                                                       // 13 (Col N). Reunión?
    '',                                                         // 14 (Col O). Fecha Reunión
    '$189.999 ARS',                                             // 15 (Col P). Valor Potencial
    'En Proceso',                                               // 16 (Col Q). Estado Negocio
    notes,                                                      // 17 (Col R). Próximo Paso / Notas
    normPhone                                                   // 18 (Col S). Teléfono normalizado / Observaciones
  ];
}

/**
 * Calcula el próximo ID correlativo leyendo la Columna B (índice 0) de las filas existentes,
 * incluso si hay filas sin nombre o sin teléfono.
 */
export function getNextSheetId(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return 1;
  let maxId = 0;
  for (const row of rows) {
    if (!Array.isArray(row) || row.length === 0) continue;
    const idNum = Number(String(row[0] ?? '').trim());
    if (Number.isFinite(idNum) && idNum > maxId) {
      maxId = idNum;
    }
  }
  return maxId + 1;
}

/**
 * Lee todas las filas de prospectos en el rango oficial B11:S1000.
 */
export function fetchSheetRows(spreadsheetId = DEFAULT_SPREADSHEET_ID, tab = DEFAULT_SHEET_TAB) {
  try {
    const stdout = execFileSync('gsheets', ['readonly', 'read', spreadsheetId, `'${tab}'!B11:S1000`, '--json'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const parsed = JSON.parse(stdout);
    return Array.isArray(parsed) ? parsed.filter(Array.isArray) : [];
  } catch {
    return [];
  }
}

/**
 * Lee el bloque superior de KPIs (A1:S10) del Google Sheet.
 */
export function fetchSheetKpiBlock(spreadsheetId = DEFAULT_SPREADSHEET_ID, tab = DEFAULT_SHEET_TAB) {
  try {
    const stdout = execFileSync('gsheets', ['readonly', 'read', spreadsheetId, `'${tab}'!A1:S10`, '--json'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const parsed = JSON.parse(stdout);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Extrae las claves existentes (nombres y teléfonos) a partir de un conjunto de filas o desde el Sheet.
 */
export function extractExistingKeysFromRows(rows = []) {
  const keys = [];
  if (!Array.isArray(rows)) return keys;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const name = row[1]; // Columna C: Prospecto / Clínica
    const waCol = row[4]; // Columna F: WhatsApp (link)
    const rawPhoneCol = row[17]; // Columna S: Teléfono normalizado
    if (name) keys.push(String(name));
    if (rawPhoneCol) keys.push(normalizePhone(rawPhoneCol));
    else if (waCol) keys.push(normalizePhone(waCol));
  }
  return keys;
}

/**
 * Lee los prospectos existentes del Google Sheet (desde Columna B) para deduplicación.
 */
export function fetchExistingSheetKeys(spreadsheetId = DEFAULT_SPREADSHEET_ID, tab = DEFAULT_SHEET_TAB) {
  const rows = fetchSheetRows(spreadsheetId, tab);
  return extractExistingKeysFromRows(rows);
}

/**
 * Añade una fila de 18 columnas al Google Sheet en una sola operación anclando en Columna B ('Prospección NexoBow'!B11).
 */
export function appendRowToSheet(row, spreadsheetId = DEFAULT_SPREADSHEET_ID, tab = DEFAULT_SHEET_TAB) {
  const escapedRow = escapeSheetRowValues(row);
  execFileSync('gsheets', ['mutate', 'append', spreadsheetId, `'${tab}'!B11`, escapedRow], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'inherit']
  });
}

/**
 * Actualiza una celda individual (ej. G15) en Google Sheets.
 */
export function updateSheetCell(cellA1, value, spreadsheetId = DEFAULT_SPREADSHEET_ID, tab = DEFAULT_SHEET_TAB) {
  execFileSync('gsheets', ['mutate', 'write', spreadsheetId, `'${tab}'!${cellA1}`, String(value ?? '')], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'ignore']
  });
}

/**
 * Construye una instancia de la interfaz LeadStore sobre callbacks inyectables.
 */
export function createSheetsAdapter({
  readRows = () => fetchSheetRows(),
  readKpiRows = () => fetchSheetKpiBlock(),
  appendRow = (row) => appendRowToSheet(row),
  updateCell = (cellA1, value) => updateSheetCell(cellA1, value)
} = {}) {
  return {
    readRows,
    readKpiRows,
    appendRow,
    updateCell,
    getExistingKeys() {
      return extractExistingKeysFromRows(readRows());
    },
    getNextId() {
      return getNextSheetId(readRows());
    },
    appendLead(lead = {}, optionsOrPitch = null) {
      const isOptionsObj =
        optionsOrPitch !== null && typeof optionsOrPitch === 'object' && !Array.isArray(optionsOrPitch);
      const customPitchTemplate = isOptionsObj ? optionsOrPitch.pitchOverride || null : optionsOrPitch;
      const expectedId = isOptionsObj ? optionsOrPitch.expectedId : undefined;
      const abortOnCollision = Boolean(
        lead.abortOnCollision || (isOptionsObj && optionsOrPitch.abortOnCollision)
      );

      const currentRows = readRows();
      const takenIds = new Set(
        currentRows
          .filter(Array.isArray)
          .map((r) => Number(String(r[0] ?? '').trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      );

      let requestedId = Number(expectedId ?? lead.id ?? lead.sheet_id);
      let collisionResolved = false;

      if (!Number.isFinite(requestedId) || requestedId <= 0) {
        requestedId = getNextSheetId(currentRows);
      } else if (takenIds.has(requestedId)) {
        if (abortOnCollision) {
          throw new Error(`Colisión de ID en Columna B: el ID #${requestedId} ya fue tomado.`);
        }
        requestedId = getNextSheetId(currentRows);
        collisionResolved = true;
      }

      const slug =
        !collisionResolved && lead.slug
          ? lead.slug
          : buildCorrelativeSlug({
              id: requestedId,
              displayName: lead.displayName || lead.nombre || '',
              nicho: lead.nicho || lead.rubro || 'nutricionista'
            });

      const row = formatLeadToSheetRow({ ...lead, slug }, requestedId, customPitchTemplate);
      appendRow(row);
      return {
        id: requestedId,
        slug,
        row,
        collisionResolved,
        collisionRetried: collisionResolved
      };
    },
    updatePreviewUrl({ sheetId, slug, previewUrl } = {}) {
      const rows = readRows();
      const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
      const targetUrl = previewUrl || buildPreviewUrl(cleanSlug);
      if (!targetUrl) return { updated: false, reason: 'missing-url' };

      const targetId = Number(sheetId);
      let rowIndex = -1;

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!Array.isArray(r)) continue;
        const rowId = Number(String(r[0] ?? '').trim());
        const existingDemo = String(r[5] ?? '');
        if ((Number.isFinite(targetId) && targetId > 0 && rowId === targetId) || (cleanSlug && existingDemo.includes(cleanSlug))) {
          rowIndex = i;
          break;
        }
      }

      if (rowIndex === -1) {
        return { updated: false, reason: 'not-found' };
      }

      const sheetRowNumber = 11 + rowIndex;
      const cell = `G${sheetRowNumber}`;
      const currentCellVal = String(rows[rowIndex]?.[5] ?? '');
      if (currentCellVal === targetUrl) {
        return { updated: false, reason: 'unchanged', rowIndex, sheetRowNumber, cell, previewUrl: targetUrl };
      }

      updateCell(cell, targetUrl, rowIndex, 5);
      return { updated: true, rowIndex, sheetRowNumber, cell, previewUrl: targetUrl };
    }
  };
}

/**
 * Crea un LeadStore en memoria para tests deterministas sin red.
 */
export function createInMemoryLeadStore({ initialRows = [], initialKpiRows = [] } = {}) {
  const rows = initialRows.map((r) => [...r]);
  const kpiRows = initialKpiRows.map((r) => [...r]);

  return createSheetsAdapter({
    readRows: () => rows,
    readKpiRows: () => kpiRows,
    appendRow: (row) => {
      rows.push([...row]);
    },
    updateCell: (_cellA1, value, rowIndex, colIndex) => {
      if (rowIndex !== undefined && colIndex !== undefined && rows[rowIndex]) {
        rows[rowIndex][colIndex] = value;
      }
    }
  });
}

/**
 * Infiere o normaliza la ciudad a partir del texto de ubicación.
 */
export function extractCityFromLocation(loc = '') {
  const clean = String(loc || '').toLowerCase();
  if (clean.includes('campana')) return 'Campana';
  if (clean.includes('zarate') || clean.includes('zárate')) return 'Zárate';
  if (clean.includes('caballito')) return 'Caballito';
  if (clean.includes('belgrano')) return 'Belgrano';
  if (clean.includes('palermo')) return 'Palermo';
  if (clean.includes('recoleta')) return 'Recoleta';
  if (clean.includes('san isidro')) return 'San Isidro';
  if (clean.includes('pilar')) return 'Pilar';
  if (clean.includes('vicente lopez') || clean.includes('vicente lópez')) return 'Vicente López';
  if (clean.includes('caba') || clean.includes('buenos aires') || clean.includes('capital federal')) return 'CABA';
  return 'Buenos Aires';
}

/**
 * Normaliza el estado de embudo a uno de los 6 valores de lead_funnel_status.
 */
export function normalizeLeadFunnelStatus(rawStatus = '') {
  const clean = String(rawStatus || '').trim().toLowerCase();
  if (!clean) return '1. Prospecto Identificado';
  if (clean.includes('descartad')) return '6. Descartado';
  if (clean.includes('cierre') || clean.includes('negociac') || clean.includes('ganado') || clean.includes('activo') || clean.includes('cerrado')) return '5. Negociación / Cierre';
  if (clean.includes('propuesta')) return '4. Propuesta Enviada';
  if (clean.includes('reuni')) return '3. Reunión Agendada';
  if (clean.includes('sin contactar') || clean.includes('no contactad') || clean.startsWith('1.')) return '1. Prospecto Identificado';
  if (clean.includes('contactad') || clean.includes('respond')) return '2. Contactado';
  return '1. Prospecto Identificado';
}

/**
 * Normaliza el estado de respuesta a uno de los valores de lead_response_status.
 */
export function normalizeLeadResponseStatus(rawResponse = '') {
  const clean = String(rawResponse || '').trim().toLowerCase();
  if (clean.includes('esperando')) return 'Esperando Respuesta';
  if (clean.includes('interesado') && !clean.includes('no')) return 'Interesado';
  if (clean.includes('no interesad') || clean.includes('rechazad')) return 'No Interesado';
  if (clean.includes('respond')) return 'Respondio';
  return 'Sin Contactar';
}

/**
 * Mapea una fila de 18 columnas canónicas al objeto de entidad relacional Lead para Supabase.
 */
export function safeIsoDate(val, fallback = new Date().toISOString()) {
  if (!val) return fallback;
  try {
    const str = String(val).trim();
    // Soporte para fechas en formato serial de Google Sheets / Excel (ej: 46319 -> 2026-10-24)
    if (/^\d{4,6}(\.\d+)?$/.test(str)) {
      const serial = parseFloat(str);
      const parsed = new Date((serial - 25569) * 86400 * 1000);
      if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000 && parsed.getFullYear() <= 2100) {
        return parsed.toISOString();
      }
    }
    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    let parsed;
    if (dmyMatch) {
      parsed = new Date(`${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}T12:00:00Z`);
    } else if (str.length === 10 && str.includes('-')) {
      parsed = new Date(`${str}T12:00:00Z`);
    } else {
      parsed = new Date(str);
    }
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000 && parsed.getFullYear() <= 2100) {
      return parsed.toISOString();
    }
  } catch {
    // fallback
  }
  return fallback;
}

/**
 * Mapea una fila de 18 columnas canónicas al objeto de entidad relacional Lead para Supabase.
 */
export function mapSheetRowToLeadEntity(row = []) {
  if (!Array.isArray(row) || row.length === 0) return null;
  const id = Number(String(row[0] ?? '').trim());
  if (!Number.isFinite(id) || id <= 0) return null;

  const name = String(row[1] || 'Profesional').trim();
  const niche = String(row[2] || 'nutricionista').trim();
  const contact_channel = String(row[3] || 'WhatsApp').trim();
  const whatsapp_link = String(row[4] || '').trim();
  const demo_url = String(row[5] || '').trim();
  const social_link = String(row[6] || '').trim();
  const location = String(row[7] || 'Buenos Aires').trim();
  const funnel_status = normalizeLeadFunnelStatus(row[8]);
  const first_contact_date = row[9] && String(row[9]).trim() ? safeIsoDate(row[9]).split('T')[0] : new Date().toISOString().split('T')[0];
  const last_contact_date = row[10] && String(row[10]).trim() ? safeIsoDate(row[10]).split('T')[0] : null;
  const response_status = normalizeLeadResponseStatus(row[11]);
  const meeting_booked = Boolean(
    row[12] === true ||
    row[12] === 'Sí' ||
    row[12] === 'Si' ||
    String(row[12]).toLowerCase() === 'sí' ||
    String(row[12]).toLowerCase() === 'si'
  );
  const meeting_date = row[13] && String(row[13]).trim() ? safeIsoDate(row[13]).split('T')[0] : null;
  const potential_value = String(row[14] || '$189.999 ARS').trim();
  const business_status = String(row[15] || 'En Proceso').trim();
  const notes = String(row[16] || '').trim();
  const phone = normalizePhone(row[17] || '');

  let slug = '';
  if (demo_url) {
    const m = demo_url.match(/\/([^/?#]+)\/?$/);
    if (m && m[1]) slug = m[1];
  }
  if (!slug) {
    slug = buildCorrelativeSlug({ id, displayName: name, nicho: niche });
  }

  const city = extractCityFromLocation(location);
  const created_at = safeIsoDate(first_contact_date);
  const last_activity_at = last_contact_date ? safeIsoDate(last_contact_date) : created_at;

  const expDate = new Date(last_activity_at);
  expDate.setDate(expDate.getDate() + 7);
  const expires_at = expDate.toISOString();

  return {
    id,
    slug,
    name,
    niche,
    contact_channel,
    whatsapp_link,
    demo_url,
    social_link,
    location,
    city,
    funnel_status,
    first_contact_date,
    last_contact_date,
    response_status,
    meeting_booked,
    meeting_date,
    potential_value,
    business_status,
    notes,
    phone,
    created_at,
    last_activity_at,
    expires_at,
    metadata: {}
  };
}

/**
 * Mapea una entidad relacional de Supabase a la tupla de 18 columnas canónicas.
 */
export function mapLeadEntityToSheetRow(lead = {}) {
  const normPhone = normalizePhone(lead.phone || lead.nationalPhoneNumber || lead.telefono || lead.whatsapp || '');
  return [
    lead.id ?? 0,
    lead.name || lead.displayName || 'Profesional',
    lead.niche || lead.rubro || 'nutricionista',
    lead.contact_channel || 'WhatsApp',
    lead.whatsapp_link || '',
    lead.demo_url || (lead.slug ? buildPreviewUrl(lead.slug) : ''),
    lead.social_link || lead.instagram || '',
    lead.location || lead.formattedAddress || lead.direccion || 'Buenos Aires',
    lead.funnel_status || '1. Prospecto Identificado',
    lead.first_contact_date || new Date().toISOString().split('T')[0],
    lead.last_contact_date || '',
    lead.response_status || 'Sin Contactar',
    lead.meeting_booked ? 'Sí' : 'No',
    lead.meeting_date || '',
    lead.potential_value || '$189.999 ARS',
    lead.business_status || 'En Proceso',
    lead.notes || '',
    normPhone
  ];
}

const SUPABASE_PLACEHOLDER_RE = /your[_-]?|placeholder|tu-proyecto|example\.supabase\.co|changeme|xxx/i;

/**
 * Resuelve credenciales válidas de Supabase desde el entorno rechazando vacíos o placeholders.
 */
export function resolveSupabaseConfig(env = process.env) {
  if (!env || typeof env !== 'object') return null;
  const rawUrl = String(env.PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const rawKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!rawUrl || !rawKey) return null;

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return null;
  }

  if (
    SUPABASE_PLACEHOLDER_RE.test(rawUrl) ||
    SUPABASE_PLACEHOLDER_RE.test(rawKey) ||
    rawKey.length < 20
  ) {
    return null;
  }

  return {
    url: rawUrl,
    serviceRoleKey: rawKey
  };
}

function normalizeSupabaseLeadRow(row = {}) {
  if (!row || typeof row !== 'object') return null;
  const numId = Number(row.id);
  if (!Number.isFinite(numId) || numId <= 0) return null;
  const metadata =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? row.metadata
      : {};

  return {
    ...row,
    id: numId,
    funnel_status: normalizeLeadFunnelStatus(row.funnel_status || '1. Prospecto Identificado'),
    metadata
  };
}

/**
 * Adaptador LeadStore respaldado por Supabase relacional (Ticket 40 / Ticket #63).
 * Provee compatibilidad transparente con la interfaz LeadStore y operaciones nativas CRUD + TTL.
 */
export function createSupabaseLeadStore({
  client = null,
  fallbackStore = null,
  initialRows = [],
  initialLeads = []
} = {}) {
  const leadsMap = new Map();

  for (const l of initialLeads) {
    if (l && l.id) {
      leadsMap.set(Number(l.id), {
        ...l,
        funnel_status: normalizeLeadFunnelStatus(l.funnel_status || '1. Prospecto Identificado')
      });
    }
  }
  for (const r of initialRows) {
    const entity = mapSheetRowToLeadEntity(r);
    if (entity && entity.id) leadsMap.set(entity.id, entity);
  }

  function getSortedLeads() {
    return Array.from(leadsMap.values()).sort((a, b) => a.id - b.id);
  }

  function asRows() {
    return getSortedLeads().map(mapLeadEntityToSheetRow);
  }

  async function runSupabaseSelect(table, orderCol = null) {
    let query = client.from(table).select('*');
    if (orderCol && typeof query?.order === 'function') {
      query = query.order(orderCol, { ascending: true });
    }
    const res = await query;
    if (res?.error) {
      throw new Error(res.error.message || `Error consultando ${table}`);
    }
    return Array.isArray(res?.data) ? res.data : [];
  }

  async function hydrate() {
    if (!client || typeof client.from !== 'function') {
      return {
        source: fallbackStore ? 'fallback' : 'memory',
        synced: false,
        offline: true,
        count: leadsMap.size,
        leads: getSortedLeads(),
        error: 'Cliente Supabase no configurado'
      };
    }

    try {
      const rows = await runSupabaseSelect('leads', 'id');
      leadsMap.clear();
      for (const raw of rows) {
        const normalized = normalizeSupabaseLeadRow(raw);
        if (normalized) {
          leadsMap.set(normalized.id, normalized);
        }
      }
      return {
        source: 'supabase',
        synced: true,
        offline: false,
        count: leadsMap.size,
        leads: getSortedLeads()
      };
    } catch (err) {
      return {
        source: 'degraded',
        synced: false,
        offline: true,
        count: leadsMap.size,
        leads: getSortedLeads(),
        error: err?.message || String(err)
      };
    }
  }

  return {
    isSupabaseStore: true,
    client,
    hydrate,
    sync: hydrate,

    async fetchOperationalData() {
      const hydrateRes = await hydrate();
      if (!hydrateRes.synced) {
        return {
          source: hydrateRes.source,
          offline: true,
          leads: hydrateRes.leads,
          activeClients: [],
          autonomousEvents: [],
          warnings: [],
          error: hydrateRes.error || null
        };
      }

      const warnings = [];
      let activeClients = [];
      let autonomousEvents = [];

      try {
        activeClients = await runSupabaseSelect('active_clients', 'promoted_at');
      } catch (err) {
        warnings.push(`active_clients no disponible: ${err?.message || String(err)}`);
      }

      try {
        autonomousEvents = await runSupabaseSelect('autonomous_events', 'received_at');
      } catch (err) {
        warnings.push(`autonomous_events no disponible: ${err?.message || String(err)}`);
      }

      return {
        source: 'supabase',
        offline: false,
        leads: hydrateRes.leads,
        activeClients,
        autonomousEvents,
        warnings,
        error: null
      };
    },

    readRows() {
      if (leadsMap.size === 0 && fallbackStore) {
        const rows = fallbackStore.readRows();
        for (const r of rows) {
          const entity = mapSheetRowToLeadEntity(r);
          if (entity && entity.id) leadsMap.set(entity.id, entity);
        }
      }
      return asRows();
    },

    readKpiRows() {
      if (fallbackStore) return fallbackStore.readKpiRows();
      return [];
    },

    appendRow(row) {
      const entity = mapSheetRowToLeadEntity(row);
      if (entity) {
        leadsMap.set(entity.id, entity);
        if (client) {
          fireAndForget(client.from('leads').upsert(entity));
        }
      }
    },

    updateCell(cellA1, value, rowIndex, colIndex) {
      const rows = asRows();
      if (rowIndex !== undefined && colIndex !== undefined && rows[rowIndex]) {
        rows[rowIndex][colIndex] = value;
        const updatedEntity = mapSheetRowToLeadEntity(rows[rowIndex]);
        if (updatedEntity && updatedEntity.id) {
          leadsMap.set(updatedEntity.id, updatedEntity);
          if (client) {
            fireAndForget(client.from('leads').upsert(updatedEntity));
          }
        }
      }
    },

    getExistingKeys() {
      const keys = [];
      for (const lead of leadsMap.values()) {
        if (lead.name) keys.push(lead.name);
        if (lead.phone) keys.push(lead.phone);
      }
      if (keys.length === 0 && fallbackStore) {
        return fallbackStore.getExistingKeys();
      }
      return keys;
    },

    getNextId() {
      let maxId = 0;
      for (const id of leadsMap.keys()) {
        if (id > maxId) maxId = id;
      }
      if (maxId === 0 && fallbackStore) {
        return fallbackStore.getNextId();
      }
      return maxId + 1;
    },

    appendLead(lead = {}, optionsOrPitch = null) {
      const isOptionsObj =
        optionsOrPitch !== null && typeof optionsOrPitch === 'object' && !Array.isArray(optionsOrPitch);
      const customPitchTemplate = isOptionsObj ? optionsOrPitch.pitchOverride || null : optionsOrPitch;
      const expectedId = isOptionsObj ? optionsOrPitch.expectedId : undefined;
      const abortOnCollision = Boolean(
        lead.abortOnCollision || (isOptionsObj && optionsOrPitch.abortOnCollision)
      );

      let requestedId = Number(expectedId ?? lead.id ?? lead.sheet_id);
      let collisionResolved = false;

      if (!Number.isFinite(requestedId) || requestedId <= 0) {
        requestedId = this.getNextId();
      } else if (leadsMap.has(requestedId)) {
        if (abortOnCollision) {
          throw new Error(`Colisión de ID en tabla leads: el ID #${requestedId} ya existe.`);
        }
        requestedId = this.getNextId();
        collisionResolved = true;
      }

      const slug =
        !collisionResolved && lead.slug
          ? lead.slug
          : buildCorrelativeSlug({
              id: requestedId,
              displayName: lead.displayName || lead.nombre || lead.name || '',
              nicho: lead.nicho || lead.niche || lead.rubro || 'nutricionista'
            });

      const row = formatLeadToSheetRow({ ...lead, slug }, requestedId, customPitchTemplate);
      const entity = mapSheetRowToLeadEntity(row);
      leadsMap.set(requestedId, entity);

      if (client) {
        fireAndForget(client.from('leads').upsert(entity));
      }

      return {
        id: requestedId,
        slug,
        row,
        collisionResolved,
        collisionRetried: collisionResolved
      };
    },

    updatePreviewUrl({ sheetId, slug, previewUrl } = {}) {
      const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
      const targetUrl = previewUrl || (cleanSlug ? buildPreviewUrl(cleanSlug) : '');
      if (!targetUrl) return { updated: false, reason: 'missing-url' };

      const targetId = Number(sheetId);
      let foundEntity = null;

      for (const entity of leadsMap.values()) {
        if ((Number.isFinite(targetId) && targetId > 0 && entity.id === targetId) || (cleanSlug && entity.slug === cleanSlug)) {
          foundEntity = entity;
          break;
        }
      }

      if (!foundEntity) {
        if (fallbackStore) {
          return fallbackStore.updatePreviewUrl({ sheetId, slug, previewUrl: targetUrl });
        }
        return { updated: false, reason: 'not-found' };
      }

      if (foundEntity.demo_url === targetUrl) {
        return { updated: false, reason: 'unchanged', id: foundEntity.id, previewUrl: targetUrl };
      }

      foundEntity.demo_url = targetUrl;
      foundEntity.last_activity_at = new Date().toISOString();
      leadsMap.set(foundEntity.id, foundEntity);

      if (client) {
        fireAndForget(
          client
            .from('leads')
            .update({
              demo_url: targetUrl,
              last_activity_at: foundEntity.last_activity_at
            })
            .eq('id', foundEntity.id)
        );
      }

      return { updated: true, id: foundEntity.id, previewUrl: targetUrl };
    },

    listLeads({ filter = null, sortBy = 'id', ascending = true } = {}) {
      let leads = getSortedLeads();
      if (filter && typeof filter === 'function') {
        leads = leads.filter(filter);
      }
      if (sortBy) {
        leads.sort((a, b) => {
          const valA = a[sortBy] ?? '';
          const valB = b[sortBy] ?? '';
          if (valA < valB) return ascending ? -1 : 1;
          if (valA > valB) return ascending ? 1 : -1;
          return 0;
        });
      }
      return leads;
    },

    getLeadById(id) {
      return leadsMap.get(Number(id)) || null;
    },

    getLeadBySlug(slug) {
      const cleanSlug = String(slug || '').trim();
      for (const lead of leadsMap.values()) {
        if (lead.slug === cleanSlug) return lead;
      }
      return null;
    },

    updateLead(id, updates = {}) {
      const numId = Number(id);
      const existing = leadsMap.get(numId);
      if (!existing) return null;

      const updated = {
        ...existing,
        ...updates,
        id: numId,
        updated_at: new Date().toISOString()
      };
      leadsMap.set(numId, updated);

      if (client) {
        fireAndForget(client.from('leads').update(updated).eq('id', numId));
      }

      return updated;
    },

    async updateLeadAsync(idOrTarget, updates = {}) {
      const buildUpdateResult = ({
        ok = false,
        persisted = false,
        offline = false,
        lead = null,
        error = null
      } = {}) => ({ ok, persisted, offline, lead, error });

      const targetId =
        typeof idOrTarget === 'object' && idOrTarget !== null
          ? Number(idOrTarget.id ?? idOrTarget.sheet_id)
          : typeof idOrTarget === 'string' && !/^\d+$/.test(idOrTarget.trim())
            ? NaN
            : Number(idOrTarget);
      const targetSlug =
        typeof idOrTarget === 'object' && idOrTarget !== null
          ? String(idOrTarget.slug || '').trim()
          : typeof idOrTarget === 'string' && !/^\d+$/.test(idOrTarget.trim())
            ? idOrTarget.trim()
            : '';

      const existing =
        (Number.isFinite(targetId) && targetId > 0 ? this.getLeadById(targetId) : null) ||
        (targetSlug ? this.getLeadBySlug(targetSlug) : null);

      const patch = {
        ...updates,
        updated_at: new Date().toISOString()
      };

      if (!client || typeof client.from !== 'function') {
        return buildUpdateResult({
          offline: true,
          lead: existing,
          error: 'Cliente Supabase no configurado'
        });
      }

      const eqCol =
        Number.isFinite(targetId) && targetId > 0
          ? 'id'
          : targetSlug
            ? 'slug'
            : existing?.id
              ? 'id'
              : null;
      const eqVal =
        eqCol === 'id' ? (Number.isFinite(targetId) && targetId > 0 ? targetId : existing.id) : targetSlug;

      if (!eqCol || !eqVal) {
        return buildUpdateResult({
          lead: existing,
          error: 'Identificador de lead inválido para actualización en Supabase'
        });
      }

      try {
        const res = await client.from('leads').update(patch).eq(eqCol, eqVal);
        if (res?.error) {
          return buildUpdateResult({
            offline: true,
            lead: existing,
            error: res.error.message || String(res.error)
          });
        }
        let persistedLead = existing;
        if (existing) {
          persistedLead = { ...existing, ...patch, id: existing.id };
          leadsMap.set(existing.id, persistedLead);
        }
        return buildUpdateResult({
          ok: true,
          persisted: true,
          lead: persistedLead
        });
      } catch (err) {
        return buildUpdateResult({
          offline: true,
          lead: existing,
          error: err?.message || String(err)
        });
      }
    },

    renewLeadTtl(id, days = 7) {
      const numId = Number(id);
      const existing = leadsMap.get(numId);
      if (!existing) return null;

      const now = new Date();
      const baseExpires = existing.expires_at ? new Date(existing.expires_at) : now;
      const baseTime = Number.isNaN(baseExpires.getTime()) || baseExpires < now ? now : baseExpires;
      const newExpires = new Date(baseTime);
      newExpires.setDate(newExpires.getDate() + Number(days || 7));

      const updated = {
        ...existing,
        last_activity_at: now.toISOString(),
        expires_at: newExpires.toISOString(),
        updated_at: now.toISOString()
      };
      leadsMap.set(numId, updated);

      if (client) {
        fireAndForget(
          client
            .from('leads')
            .update({
              last_activity_at: updated.last_activity_at,
              expires_at: updated.expires_at,
              updated_at: updated.updated_at
            })
            .eq('id', numId)
        );
      }

      return updated;
    },

    deleteLead(id) {
      const numId = Number(id);
      const existed = leadsMap.delete(numId);
      if (client && existed) {
        fireAndForget(client.from('leads').delete().eq('id', numId));
      }
      return existed;
    }
  };
}

/**
 * Construye el LeadStore por defecto priorizando Supabase real cuando existen credenciales válidas.
 */
export function createDefaultLeadStore({
  env = process.env,
  client = null,
  createClientFn = createClient,
  fallbackStore = createSheetsAdapter()
} = {}) {
  if (client) {
    return createSupabaseLeadStore({ client, fallbackStore });
  }

  const config = resolveSupabaseConfig(env);
  if (config) {
    try {
      const sbClient = createClientFn(config.url, config.serviceRoleKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false
        }
      });
      return createSupabaseLeadStore({ client: sbClient, fallbackStore });
    } catch {
      return fallbackStore;
    }
  }

  return fallbackStore;
}

/**
 * Instancia por defecto conectada automáticamente a Supabase (con fallback degradado a Sheets/local).
 */
export const defaultLeadStore = createDefaultLeadStore();

