import { parseRegistrationOcr } from './registration-scan-review.js';

const normalize = text => String(text ?? '').normalize('NFKC');
const compact = text => normalize(text).replace(/\s/gu, '');
export function isPerformanceContinuation(text) {
  const value=compact(text);
  return /성능[·ㆍ.•∙・]?상태점검기록부/u.test(value) &&
    /점검장면[촬활]영사진/u.test(value) && /하였음을확인합니다/u.test(value) &&
    !/자동차기본정보|차대번호/u.test(value);
}
const patterns = {
  color: '사진\\s*색상\\s*후보',
  mileageKm: '주행거리(?:\\s*\\(km\\))?|계기판\\s*주행거리',
  transmission: '변속기\\s*(?:종류|형식)?',
  fuel: '사용\\s*연료|연료\\s*종류',
  engineType: '원동기\\s*형식',
  inspectionDate: '자동차\\s*검사일(?:자)?|검사일(?:자)?',
  warrantyInsuranceWon: '보증\\s*보험료|성능\\s*보증보험료',
  inspectionOn: '성능\\s*(?:상태\\s*)?점검일(?:자)?',
  reportNumber: '성능\\s*(?:상태\\s*)?점검기록부\\s*번호|기록부\\s*번호',
  inspectionCompany: '성능\\s*(?:상태\\s*)?점검업체',
  accident: '사고\\s*이력|사고\\s*여부',
  minorRepair: '단순\\s*수리\\s*(?:이력|여부)?',
  exteriorRepair: '외판\\s*수리\\s*(?:이력|내역)?',
  structuralRepair: '주요\\s*골격\\s*수리\\s*(?:이력|내역)?',
  otherCondition: '기타\\s*차량\\s*상태|기타\\s*상태'
};
const allowedFuel = ['휘발유', '경유', 'LPG', '전기', '수소', '하이브리드', '가솔린', '디젤', 'CNG'];
const allowedTransmission = ['자동', '수동', '무단', 'CVT', 'DCT', '세미오토'];
const condition = s => {
  const text = compact(s);
  if (['유','있음','있다'].includes(text)) return true;
  if (['무','없음','없다'].includes(text)) return false;
  return null;
};
function isoDate(input) {
  const match = input.match(/^(\d{4})\s*[-.년/]\s*(\d{1,2})\s*[-.월/]\s*(\d{1,2})[.일]?$/u);
  if (!match) return null;
  const date = [match[1],match[2].padStart(2,'0'),match[3].padStart(2,'0')].join('-');
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === date ? date : null;
}
export function addFourCalendarMonths(value) {
  const date=isoDate(String(value??''));
  if (!date) return null;
  const [year,month,day]=date.split('-').map(Number);
  const target=new Date(Date.UTC(year,month-1+4,1));
  const targetYear=target.getUTCFullYear(), targetMonth=target.getUTCMonth();
  const lastDay=new Date(Date.UTC(targetYear,targetMonth+1,0)).getUTCDate();
  target.setUTCDate(Math.min(day,lastDay));
  return target.toISOString().slice(0,10);
}

const freeText = text => text && text.length <= 120 && !/[□☐☑☒✓]|\[\s*\]/u.test(text) ? text : null;
const validators = {
  color: text => ['검정','흰색','회색','빨강','녹색','파랑'].includes(text) ? text : null,
  mileageKm: text => /^\d{1,7}$/.test(text.replace(/,|\s|km$/gi,'')) ? Number(text.replace(/,|\s|km$/gi,'')) : null,
  transmission: text => allowedTransmission.includes(text) ? text : null,
  fuel: text => allowedFuel.includes(text) ? text : null,
  engineType: text => /^[A-Z0-9-]{2,28}$/i.test(text) ? text.toUpperCase() : null,
  inspectionDate: isoDate,
  warrantyInsuranceWon: text => {
    const amount=text.replace(/\s*원$/u,'').replaceAll(',','');
    return /^\d{1,10}$/.test(amount) && Number(amount)<=2147483647 ? Number(amount) : null;
  },
  inspectionOn: isoDate,
  reportNumber: text => /^[0-9A-Z-]{3,40}$/i.test(text) ? text : null,
  inspectionCompany: freeText,
  accident: condition, minorRepair: condition,
  exteriorRepair: freeText, structuralRepair: freeText, otherCondition: freeText
};

function parseLabels(text) {
  const values = {};
  const issues = [];
  for (const [field, pattern] of Object.entries(patterns)) {
    const label = new RegExp('^\\s*(?:' + pattern + ')(?:[\\t ]*[:：|.][\\t ]*|[\\t ]+)(.*)$','iu');
    const lines = text.split(/\r?\n/).map(line => line.match(label)).filter(Boolean);
    const readings = lines.map(match => validators[field](match[1].trim()));
    const found = [...new Set(readings.filter(value => value !== null))];
    if (found.length === 1 && readings.every(value => value !== null)) values[field] = found[0];
    else if (readings.length) issues.push({field,code:found.length > 1 ? 'CONFLICT' : 'UNREADABLE'});
  }
  return { values, issues };
}

export function parseVehicleScanPage(input) {
  const text = normalize(input).slice(0, 200000);
  const title = /(?:중고)?자동차성능[·ㆍ.•∙・]?상태점검기록부|성능[·ㆍ.•∙・]상태점검기록부/u.test(compact(text));
  const registration = /자동[차자]등록증/u.test(compact(text));
  if (title && registration) return {kind:'unknown',values:{},issues:[{code:'MULTIPLE_DOCUMENT_KINDS'}]};
  if (registration) {
    const parsed = parseRegistrationOcr(text);
    const owners = [...text.matchAll(/^\s*(?:소유자\s*상호|상호|법인명)\s*[:：|]\s*([^\r\n]+)/gmu)]
      .map(entry=>compact(entry[1]));
    const unique = [...new Set(owners)];
    const ownership = unique.length === 1 ? (['위드카','주식회사위드카','(주)위드카'].includes(unique[0]) ? 'withcar' : 'other') : 'unverified';
    return {kind:'registration',...parsed,ownership};
  }
  const basic = parseRegistrationOcr('자동차등록증\n'+text);
  const details = parseLabels(text);
  return {kind:title?'performance':'unknown',values:{...basic.values,...details.values},issues:[...basic.issues,...details.issues]};
}

const keyFor = row => row.values.plate && row.values.vin ? row.values.plate + '/' + row.values.vin : null;

const frontKey = row => row.kind==='performance' && (keyFor(row) || (row.values.plate ? row.values.plate+'/pending' : null));
const blocksReview = issue => !issue.field || issue.field==='plate' ||
  (issue.field==='vin' && issue.code!=='VIN_CONFIRMATION_REQUIRED');

export function canStagePerformanceReview(batch) {
  const first=batch.reviews[0];
  return batch.reviews.length===1 && !batch.unresolved.length &&
    !first.issues.some(blocksReview) &&
    !first.conflicts.some(item=>['plate','vin'].includes(item.field));
}

export function reviewPerformanceBatch(pages, {existingVehicles=[], usedNumbers=[]}={}) {
  const parsed = pages.map(page => ({id:page.id,...parseVehicleScanPage(page.text)}));
  const groups = new Map();
  const unresolved = [];
  for (const page of parsed) {
    const key = frontKey(page);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(page);
  }

  for (const page of parsed) {
    const key = keyFor(page);
    if (frontKey(page)) continue;
    if (page.kind === 'registration') {
      if (key && groups.has(key)) groups.get(key).push(page);
      else {
        const related = [...groups.values()].filter(rows => {
          const primary = rows[0].values;
          return Boolean((page.values.plate && primary.plate === page.values.plate) ||
            (page.values.vin && primary.vin === page.values.vin));
        });
        for (const group of related) group[0].issues.push({code:'REGISTRATION_IDENTITY_CONFLICT', pageId:page.id});
        unresolved.push({id:page.id,reason:related.length ? 'REGISTRATION_IDENTITY_CONFLICT' : 'REGISTRATION_WITHOUT_MATCH'});
      }
      continue;
    }
    const partial = page.values;
    const matching = partial.reportNumber ? [...groups.values()].filter(rows =>
      rows.some(row=>row.kind==='performance' && row.values.reportNumber===partial.reportNumber) &&
      (!partial.plate || rows[0].values.plate===partial.plate) &&
      (!partial.vin || rows[0].values.vin===partial.vin) && page.issues.length===0) : [];
    const sourceFile = page.id.replace(/:\d+$/,'');
    const sameFilePages = parsed.filter(part=>part.id.replace(/:\d+$/,'')===sourceFile);
    const other = sameFilePages.length===2 ? sameFilePages.find(part=>part!==page) : null;
    const source = pages.find(part=>part.id===page.id)?.text??'';
    const recognizedBack = source.startsWith('성능기록부 뒷면 확인\n') || isPerformanceContinuation(source);
    const duplex = !partial.reportNumber && !partial.plate && !partial.vin &&
      (recognizedBack || (!page.issues.length && (partial.inspectionOn!==undefined || partial.warrantyInsuranceWon!==undefined))) &&
      other && frontKey(other) ? groups.get(frontKey(other)) : null;
    if (matching.length === 1) matching[0].push(page);
    else if (duplex) duplex.push(page);
    else unresolved.push({id:page.id,reason:page.kind==='performance' && partial.plate && !partial.vin ? 'VIN_CONFIRMATION_REQUIRED' : 'PAGE_IDENTITY_UNCONFIRMED'});
  }

  const occupied = new Set(usedNumbers.map(Number));
  const reviews = [];
  const batchPlateCount = new Map(), batchVinCount = new Map();
  for (const group of groups.values()) {
    const { plate, vin } = group[0].values;
    batchPlateCount.set(plate,(batchPlateCount.get(plate)??0)+1);
    if (vin) batchVinCount.set(vin,(batchVinCount.get(vin)??0)+1);
  }
  for (const group of groups.values()) {
    const { plate, vin } = group[0].values;
    const hits = existingVehicles.filter(row=>compact(row.plate).replaceAll('-','')===plate || (vin && compact(row.vin).toUpperCase()===vin));
    const values = {};
    const conflicts = [];
    const issues = group.flatMap(page=>page.issues).map(issue=>
      !vin && issue.field==='vin' && issue.code==='OCR_INVALID_FIELD' ? {...issue,code:'VIN_CONFIRMATION_REQUIRED'} : issue);
    if (!vin && !issues.some(issue=>issue.field==='vin')) issues.push({field:'vin',code:'VIN_CONFIRMATION_REQUIRED'});
    const performancePages = group.filter(frontKey);
    const primaryDocuments = new Set(performancePages.map(page=>page.id.replace(/:\d+$/,'')));
    const reportNumbers = new Set(performancePages.map(page=>page.values.reportNumber).filter(Boolean));
    if (primaryDocuments.size>1 || reportNumbers.size>1) issues.push({code:'REPEATED_OR_CONFLICTING_PERFORMANCE_REPORT'});
    if (hits.length) issues.push({code:'EXISTING_IDENTITY_REVIEW'});
    const matchingPlate = hits.length===1 && !hits[0].deleted_at &&
      compact(hits[0].plate).replaceAll('-','')===plate &&
      vin ? hits[0] : null;
    const storedVin=compact(matchingPlate?.vin).toUpperCase();
    const existingVehicle=matchingPlate && storedVin===vin ? {plate:matchingPlate.plate,vin} : null;
    const existingWithoutVin=matchingPlate && !storedVin ? {plate:matchingPlate.plate,vin} : null;
    if (batchPlateCount.get(plate)>1 || batchVinCount.get(vin)>1) issues.push({code:'BATCH_IDENTITY_CONFLICT'});
    const allFields = new Set(group.flatMap(page=>Object.keys(page.values)));
    for (const field of allFields) {
      // The first positively identified performance page is the front. Back-only values
      // must originate on a separately grouped continuation page.
      const sources = ['inspectionOn','warrantyInsuranceWon'].includes(field)
        ? group.filter(page=>page!==group[0] && page.kind!=='registration')
        : ['model','plate','vin','mileageKm','inspectionDate'].includes(field)
          ? [group[0],...group.filter(page=>page.kind==='registration')]
          : group;
      const detected = [...new Set(sources.map(page=>page.values[field]).filter(value=>value!==undefined))];
      if (detected.length>1) conflicts.push({field,code:'DOCUMENT_VALUE_MISMATCH'});
      else if (detected.length===1 && !issues.some(issue=>issue.field===field)) values[field]=detected[0];
    }
    const blocking = issues.some(blocksReview) || conflicts.length;
    const suggestedNumber = !blocking
      ? Array.from({length:70},(_,i)=>i+1).find(number=>!occupied.has(number)) ?? null : null;
    if (suggestedNumber!=null) occupied.add(suggestedNumber);
    const expected = [...new Set(['plate','vin','model','modelYear','firstRegisteredOn','inspectionPeriod',...Object.keys(patterns)])];
    reviews.push({pageIds:group.map(row=>row.id),values,issues,conflicts,suggestedNumber,existingVehicle,existingWithoutVin,
      ownership:[...new Set(group.filter(row=>row.kind==='registration').map(row=>row.ownership))],
      manualFields:expected.filter(field=>values[field]===undefined), reviewRequired:true, reinspectionOn:addFourCalendarMonths(values.inspectionOn)});
  }
  return { reviews, unresolved };
}
