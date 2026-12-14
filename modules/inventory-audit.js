
export const normalizePlate = value => String(value ?? '').normalize('NFKC').replace(/[\s-]/g, '');
export const validPlate = value => /^[0-9]{2,3}[가-힣][0-9]{4}$/.test(value);

export function readSequence(value) {
  const text = String(value ?? '').normalize('NFKC').trim();
  if (!text) return null;
  if (!/^\d{1,2}$/.test(text) || Number(text) < 1 || Number(text) > 70) {
    throw new Error('위드카 순서번호는 1~70 사이의 정수로 입력하세요.');
  }
  return Number(text);
}

function add(index, key, row) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(row);
}

const duplicates = index => [...index.values()].filter(rows => rows.length > 1);

export function auditInventory(rows, kuRows) {
  const inventory = new Map();
  const sequences = new Map();
  const missingSequences = [];
  const invalidSequences = [];
  const invalidInventoryPlates = [];
  for (const row of rows) {
    if (row.deleted_at || row.status === '판매완료') continue;
    const item = { plate: normalizePlate(row.plate), sequence: row.sequence_number };
    if (validPlate(item.plate)) add(inventory, item.plate, item);
    else invalidInventoryPlates.push(item);
    try {
      const sequence = readSequence(item.sequence);
      if (sequence === null) missingSequences.push(item);
      else add(sequences, sequence, item);
    } catch {
      invalidSequences.push(item);
    }
  }

  const result = {
    inventoryRows: [...inventory.values()].reduce((total, entries) => total + entries.length, invalidInventoryPlates.length),
    invalidInventoryPlates, missingSequences, invalidSequences,
    duplicateInventoryPlates: duplicates(inventory),
    duplicateSequences: [...sequences].filter(([, rows]) => rows.length > 1)
  };
  if (kuRows === undefined) return result;

  const ku = new Map();
  const invalidKuPlates = [];
  for (const row of kuRows) {
    const item = { row: row.row, plate: normalizePlate(row.plate) };
    if (validPlate(item.plate)) add(ku, item.plate, item);
    else invalidKuPlates.push(item);
  }
  const inventoryOnly = [];
  const kuOnly = [];
  let matched = 0;
  let ambiguousSharedPlates = 0;
  for (const [plate, items] of inventory) {
    const source = ku.get(plate);
    if (!source && items.length === 1) inventoryOnly.push(items[0]);
    if (source?.length === 1 && items.length === 1) matched++;
    else if (source) ambiguousSharedPlates++;
  }
  for (const [plate, items] of ku) {
    if (!inventory.has(plate) && items.length === 1) kuOnly.push(items[0]);
  }
  return { ...result, kuRows: kuRows.length, invalidKuPlates, duplicateKuPlates: duplicates(ku), inventoryOnly, kuOnly, matched, ambiguousSharedPlates };
}

const plateHeaders = new Set(['차량번호', '자동차번호', '등록번호', '자동차등록번호', '번호판', '차번']);
const headerKey = value => String(value ?? '').normalize('NFKC').replace(/\s/g, '');
const nonblank = value => value != null && String(value).trim() !== '';
const totalLabels = new Set(['합계', '총계', '소계']);

function plateColumns(row) {
  return row.flatMap((cell, index) => plateHeaders.has(headerKey(cell)) ? [index] : []);
}

export function readKuInventorySheet(workbook, requestedSheet = '') {
  const candidates = workbook.sheets
    .filter(sheet => !requestedSheet || sheet.name === requestedSheet)
    .flatMap(sheet => sheet.rows.slice(0, 25).flatMap((row, index) => {
      const columns = plateColumns(row);
      return columns.length ? [{ sheet, index, columns }] : [];
    }));
  const sheetNames = [...new Set(candidates.map(candidate => candidate.sheet.name))];
  if (sheetNames.length > 1) throw new Error('재고 시트 이름을 입력하세요: ' + sheetNames.join(', '));
  if (!candidates.length) throw new Error('선택한 시트의 첫 25행에서 차량번호 열을 찾지 못했습니다.');
  const { sheet, index, columns } = candidates[0];
  if (columns.length !== 1) throw new Error('차량번호 열이 여러 개입니다. 대조용 시트를 확인하세요.');
  const column = columns[0];
  const problems = workbook.issues.filter(issue => issue.sheet === sheet.name && issue.column === column + 1 && issue.row > index + 1);
  const problemRows = new Set(problems.map(issue => issue.row));
  const rows = [];
  for (let i = index + 1; i < sheet.rows.length; i++) {
    const row = sheet.rows[i];
    if (problemRows.has(i + 1)) {
      rows.push({ row: i + 1, plate: '' });
    } else if (row.some(nonblank) && !plateHeaders.has(headerKey(row[column]))) {
      const label = headerKey(row.find(nonblank));
      if (!totalLabels.has(label) || (nonblank(row[column]) && headerKey(row[column]) !== label)) {
        rows.push({ row: i + 1, plate: row[column] });
      }
    }
  }
  if (!rows.some(row => validPlate(normalizePlate(row.plate)))) {
    throw new Error('유효한 차량번호가 있는 재고 행을 찾지 못했습니다.');
  }
  return { sheet: sheet.name, rows };
}

export function checkKuFilenameDate(filename, selectedDate) {
  const dates = new Set([...String(filename).normalize('NFKC').matchAll(/(?<![0-9])(20[0-9]{2})[-._]?(0[1-9]|1[0-2])[-._]?(0[1-9]|[12][0-9]|3[01])(?![0-9])/g)]
    .map(([, year, month, day]) => year + '-' + month + '-' + day)
    .filter(date => {
      const parsed = new Date(date + 'T00:00:00Z');
      return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date;
    }));
  if (dates.size === 1 && !dates.has(selectedDate)) {
    const error = new Error('파일명의 날짜와 선택한 KU 기준일이 다릅니다. 해당 날짜의 재고표와 기준일을 확인하세요.');
    error.code = 'KU_FILENAME_DATE_MISMATCH';
    throw error;
  }
}
