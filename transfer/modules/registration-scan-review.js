const fields = ['plate', 'model', 'modelYear', 'firstRegisteredOn', 'vin', 'inspectionPeriod'];
const labels = {
  plate: '(?:자동[차자]\\s*등록\\s*번호|차량\\s*번호|등록\\s*번호)',
  model: '(?:[차자]\\s*명|차량\\s*명)',
  modelYear: '(?:연\\s*식|모델\\s*연도)',
  firstRegisteredOn: '최초\\s*등록\\s*일(?:자)?',
  vin: '[차자]\\s*대\\s*번호',
  inspectionPeriod: '(?:자동차\\s*)?검사\\s*(?:유효\\s*)?기간(?:卜)?'
};
const allLabels = Object.values(labels).join('|');
const normalize = value => String(value ?? '').normalize('NFKC').trim();
const plate = value => {
  const s = normalize(value).replace(/[\s\-‐‑–]/gu, '');
  return /^(?:[가-힣]{2})?[0-9]{2,3}[가-힣][0-9]{4}$/u.test(s) ? s : null;
};
const vin = value => {
  const s = normalize(value).replace(/\s/gu,'').toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(s) ? s : null;
};
function date(value) {
  const m = normalize(value).match(/^(\d{4})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})(?:일|\.)?$/u);
  if (!m) return null;
  const text = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  const parsed = new Date(text + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === text ? text : null;
}
function inspection(value) {
  const parts = normalize(value).split(/\s*[~～∼]\s*/u).map(date);
  return parts.length === 2 && parts[0] && parts[1] && parts[0] <= parts[1] ? parts.join(' ~ ') : null;
}
const validators = {
  plate, vin,
  model: value => {
    const s = normalize(value);
    return s && s.length <= 120 && /[가-힣A-Za-z]/u.test(s) ? s : null;
  },
  modelYear: value => /^(?:19|20)\d{2}(?:\s*년)?$/.test(normalize(value)) ? Number(normalize(value).slice(0, 4)) : null,
  firstRegisteredOn: date,
  inspectionPeriod: inspection
};

export function parseRegistrationOcr(text) {
  const source = normalize(text).slice(0, 200000);
  if (!/자동[차자]등록증/u.test(source.replace(/\s/gu, ''))) return { values: {}, issues: [{ code: 'REGISTRATION_TITLE_NOT_FOUND' }] };
  const values = {};
  const issues = [];
  for (const field of fields) {
    const label = new RegExp('(?:^|[\\s|])' + labels[field] + '\\s*[:：]?\\s*([^\\r\\n|]+)', 'gu');
    const nextLabel = new RegExp('\\s+(?:' + allLabels + ')\\s*[:：]?', 'u');
    const readings = [...source.matchAll(label)].map(match => validators[field](match[1].split(nextLabel)[0]));
    const found = [...new Set(readings.filter(value => value !== null))];
    if (found.length === 1 && readings.every(value => value !== null)) values[field] = found[0];
    else if (readings.length) issues.push({ field, code: found.length > 1 ? 'OCR_CONFLICT' : 'OCR_INVALID_FIELD' });
  }
  return { values, issues };
}

export function buildRegistrationReview({ ocrText, parsed = parseRegistrationOcr(ocrText), kuVehicles = [], existingVehicles = [], usedNumbers = [] }) {
  const issues = [...parsed.issues];
  const differences = [];
  const values = parsed.values;
  const hasIdentity = Boolean(values.plate && values.vin);
  const touching = (rows) => rows.filter(row =>
    (values.plate && plate(row.plate) === values.plate) || (values.vin && vin(row.vin) === values.vin));
  const exact = row => plate(row.plate) === values.plate && vin(row.vin) === values.vin;
  const sourceMatches = touching(kuVehicles);
  const localMatches = touching(existingVehicles);
  const ku = hasIdentity && sourceMatches.length === 1 && exact(sourceMatches[0]) ? sourceMatches[0] : null;
  const existing = hasIdentity && localMatches.length === 1 && exact(localMatches[0]) ? localMatches[0] : null;
  if (!hasIdentity) issues.push({ code: 'IDENTITY_REQUIRED' });
  else if (sourceMatches.length && !ku) issues.push({ code: 'KU_IDENTITY_CONFLICT' });
  else if (!ku) issues.push({ code: 'KU_NOT_FOUND' });
  if (localMatches.length && !existing) issues.push({ code: 'EXISTING_IDENTITY_CONFLICT' });

  const candidates = {};
  const manual = [];
  for (const field of fields) {
    const scanned = values[field];
    const remote = ku ? validators[field](ku[field]) : null;
    const before = existing ? normalize(existing[field]) : '';
    const flagged = parsed.issues.some(issue => issue.field === field);
    if (scanned != null && remote != null && scanned !== remote) differences.push({ field, ocr: scanned, ku: remote });
    if (before && (scanned != null || remote != null) &&
        validators[field](existing[field]) !== (scanned ?? remote)) {
      differences.push({ field, existing: existing[field], proposed: scanned ?? remote });
    }
    if (!before && !flagged && !differences.some(item => item.field === field) && (scanned != null || remote != null)) {
      candidates[field] = { value: scanned ?? remote, source: scanned != null ? 'ocr' : 'ku' };
    } else if (!before) manual.push(field);
  }

  const occupied = new Set(usedNumbers.map(Number));
  const suggestedNumber = existing ? null
    : Array.from({ length: 70 }, (_, index) => index + 1).find(number => !occupied.has(number)) ?? null;
  return {
    values, candidates, manual, differences, issues, suggestedNumber,
    existingVehicleId: existing?.id ?? null,
    linkCandidate: Boolean(hasIdentity && ku && (!localMatches.length || existing) && !differences.length),
    reviewRequired: true
  };
}


const kuHeaders = new Map([
  ['차량번호','plate'], ['자동차등록번호','plate'], ['차대번호','vin'],
  ['차명','model'], ['차량명','model'], ['연식','modelYear'],
  ['최초등록일','firstRegisteredOn'], ['최초등록일자','firstRegisteredOn'], ['검사유효기간','inspectionPeriod']
]);

export function readKuRegistrationReferences(workbook, sheetName) {
  const matches = [];
  for (const sheet of workbook.sheets) {
    if (sheetName && sheet.name !== sheetName) continue;
    for (const [rowIndex, row] of sheet.rows.slice(0, 25).entries()) {
      const mapped = row.map(cell => kuHeaders.get(normalize(cell).replace(/\s/gu, '')));
      if (!mapped.includes('plate') || !mapped.includes('vin')) continue;
      const recognized = mapped.filter(Boolean);
      if (new Set(recognized).size !== recognized.length) throw new Error('KU_REGISTRATION_DUPLICATE_HEADER');
      matches.push({ sheet, rowIndex, mapped });
      break;
    }
  }
  if (matches.length !== 1) throw new Error(matches.length ? 'KU_REGISTRATION_MULTIPLE_SHEETS' : 'KU_REGISTRATION_IDENTITY_HEADERS_REQUIRED');
  const [{ sheet, rowIndex, mapped }] = matches;
  return sheet.rows.slice(rowIndex + 1).map(row => {
    const item = {};
    for (const [index, field] of mapped.entries()) {
      if (field) item[field] = validators[field](row[index]);
    }
    return item;
  }).filter(item => item.plate || item.vin);
}
