import { createInventoryPdfPreview } from './inventory-pdf-preview.js';
import { showMobileBoardPreview, usesMobileBoardPreview } from './inventory-board-mobile.js';
import { amountLimit, amountText, combinedTransfer, estimateTransfer, fixedDocumentFee, readAmount, transferBasisLabel, transferInputStatus, transferEstimateNotice, transferVehicleClasses, won } from './inventory-money.js';
export { combinedTransfer };
import { normalizePlate, readSequence, validPlate, auditInventory, readKuInventorySheet, checkKuFilenameDate } from './inventory-audit.js';
import { inventoryAuditMarkup, inventoryAuditPanel } from './inventory-audit-view.js';
export { normalizePlate, readSequence };
import { mountPerformanceRegistration } from './performance-registration-view.js';
const performanceRegistration = `
  <details class="inventory-performance-scan" data-performance-registration>
    <summary>성능기록부·등록증 스캔 자동등록</summary>
    <div data-capture-queue hidden></div>
    <label class="field">스캔 원본 <input type="file" data-scan-source multiple accept=".pdf,.jpg,.jpeg,.png"></label>
    <button type="button" class="btn outline" data-scan-recognize>로컬 OCR 검토</button>
    <p data-scan-status role="status" aria-live="polite"></p>
    <div class="inventory-scan-columns">
      <div data-scan-previews></div>
      <form>
        <div data-scan-result></div>
        <label><input type="checkbox" name="confirmed" required> 총무가 원본과 인식 결과를 확인했습니다.</label>
        <button type="submit" class="btn primary" disabled>확인 후 차량·원본 저장</button>
      </form>
    </div>
  </details>`;
import { inventoryStatus, inventoryVehicleSummary, inventoryBoardWorkspace } from './inventory-workspace-view.js';
const bucket = 'withcar-inventory-private';
const tables = {
  vehicles: 'withcar_inventory_vehicles', documents: 'withcar_inventory_documents',
  history: 'withcar_inventory_status_history', boards: 'withcar_inventory_boards',
  links: 'withcar_inventory_board_vehicles'
};
const statuses = ['판매중', '계약중', '판매완료'];
const kinds = ['자동차등록증', '차량정보표', '기타'];
const images = new Set(['image/jpeg', 'image/png', 'image/webp']);
const extensions = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const sequenceInput = value => '<input type="number" name="sequence_number" inputmode="numeric" min="1" max="70" step="1" value="' + escape(value) + '">';
const sequenceLabel = value => value == null ? '번호 미지정' : value + '번';
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
export function mondayFor(date) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}
const options = (values, selected) => values.map(value =>
  `<option ${value === selected ? 'selected' : ''}>${escape(value)}</option>`).join('');
const field = (label, input) => `<label class="field">${label}${input}</label>`;
const costFields = [
  ['cash_receipt_won', '현금영수증(부가세 포함)'],
  ['warranty_insurance_won', '보증보험료'],
  ['transfer_fee_won', '이전비(매도비 포함)'],
  ['taxable_base_won', '과표']
];
const moneyInputValue = value => value == null || value === '' ? '' : Number(value).toLocaleString('ko-KR');
const officeFields = ['color', 'stock_in_date', 'asking_price_won', 'vehicle_fee_class', 'confirmed_transfer_won'];
export function suggestedSalePrice(value) {
  const raw = amountText(value);
  if (!/^\d+$/.test(raw)) return null;
  const price = Number(raw);
  if (!Number.isSafeInteger(price) || price < 0 || price > amountLimit) return null;
  if (price >= 60000000) return {consult:true};
  const increment = price >= 40000000 ? 2000000 : price >= 20000000 ? 1000000 : price >= 10000000 ? 800000 : price >= 5000000 ? 500000 : 200000;
  return {increment, total:price+increment};
}
function officeCalculator(row, ready) {
  const disabled = ready ? '' : ' disabled';
  const priceInput = (name, marker) => `<input name="${name}" inputmode="numeric" value="${escape(moneyInputValue(row[name]))}" ${marker} data-money${disabled}>`;
  const original = row.saved ? ` data-saved-transfer data-original-receipt="${escape(row.cash_receipt_won)}" data-original-taxable="${escape(row.taxable_base_won)}" data-original-total="${escape(row.transfer_fee_won)}"` : '';
  return `<fieldset data-office-calc${original}><legend>판매가 및 이전비 계산</legend>
    <p class="hint">제시가는 내부용입니다. 현금영수증은 실제 거래금액을 별도로 입력하세요.</p>
    ${field('제시가 (원)', priceInput('asking_price_won', 'data-office-price'))}
    <p>기준 가산금액 <output data-office-increment>—</output></p>
    <p>판매예정금액 <output data-office-total>—</output></p>
    ${field('차량 구분', `<select name="transfer_vehicle_kind" data-office-kind${disabled}><option value="" ${row.saved?'selected':''}>선택</option>${Object.entries(transferVehicleClasses).map(([value,label])=>`<option value="${value}" ${!row.saved && value==='normal'?'selected':''}>${label}</option>`).join('')}</select>`)}
    <p>공급가액 <output data-office-supply>—</output></p>
    <p>취득세 기준 <output data-office-basis>—</output></p>
    <p>견적 취득세 <output data-office-tax>—</output></p>
    <p>매도비 ${won(fixedDocumentFee)}</p>
    ${field('실제 확정 이전비 (매도비 포함, 원)', priceInput('transfer_override_won', 'data-office-transfer'))}
    <p class="hint">${transferEstimateNotice}</p>
  </fieldset>`;
}
function officeTransfer(calc) {
  const form = calc.closest('form');
  const receipt = form.elements.cash_receipt_won.value;
  const taxable = form.elements.taxable_base_won.value;
  const confirmed = calc.querySelector('[data-office-transfer]').value;
  const kind = calc.querySelector('[data-office-kind]').value;
  const quote = estimateTransfer({receipt,taxable,confirmed,kind});
  const preserve = calc.hasAttribute('data-saved-transfer') && !confirmed && !kind &&
    amountText(receipt) === calc.dataset.originalReceipt && amountText(taxable) === calc.dataset.originalTaxable;
  return {...quote,preserve,transfer:preserve ? readAmount(calc.dataset.originalTotal) : quote.transfer};
}
function refreshOfficeCalculator(calc, quote) {
  const result = suggestedSalePrice(calc.querySelector('[data-office-price]').value);
  calc.querySelector('[data-office-increment]').value = result?.consult ? '대표 상담' : won(result?.increment);
  calc.querySelector('[data-office-total]').value = result?.consult ? '대표 상담 필요' : won(result?.total);
  calc.querySelector('[data-office-supply]').value = won(quote?.supply == null ? null : Math.round(quote.supply));
  calc.querySelector('[data-office-basis]').value = quote?.preserve ? '기존 저장 이전비 유지 · 재계산 시 차량 구분 선택' :
    quote ? transferBasisLabel(quote) : '금액 확인 필요';
  calc.querySelector('[data-office-tax]').value = won(quote?.tax);
}
export function readVehicleCosts(data, fields = costFields) {
  return Object.fromEntries(fields.map(([name]) => [name, readAmount(data.get(name))]));
}
export function vehicleCostTotal(costs) {
  const values = [costs.warranty_insurance_won, costs.transfer_fee_won].filter(value => value != null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
}
const vehicleCostDisplay = costs => costs.transfer_fee_won == null || costs.warranty_insurance_won == null ? '합계 미확정' : won(vehicleCostTotal(costs));
const detailFields = [
  ['inspection_period', '자동차 검사기간', 'inspection_date'],
  ['performance_reinspection_date', '성능재검사일', 'performance_reinspection'],
  ['acquisition_type', '매입/위탁']
];
const vehicleRow = (label, value, name) => `<tr><th scope="row">${name ? `<label for="inventory-${name}">${label}</label>` : label}</th><td>${value}</td></tr>`;
const performanceInspectionDate = row => row.performance_inspection_date ?? row.inspectionOn;
function vehicleInfoTable(row, editing = false, extras = false, vinReady = false, inspectionDateReady = false, officeReady = false) {
  const input = (name, attrs = '') => `<input name="${name}" value="${escape(row[name])}" ${attrs}>`;
  const line = (name, label, control, value = escape(row[name] ?? '—')) =>
    vehicleRow(label, editing ? control.replace(/^(<\w+)/, `$1 id="inventory-${name}"`) : value, editing ? name : '');
  const amountInput = name => `<input name="${name}" inputmode="numeric" data-money ${name === 'transfer_fee_won' && officeReady ? 'readonly' : ''} value="${escape(moneyInputValue(row[name]))}" ${extras ? '' : 'disabled'}>`;
  return `<details class="inventory-section" open><summary>차량 기본정보</summary><table class="inventory-vehicle-info"><tbody>
    ${line('sequence_number', '위드카 순서번호 (1~70)', sequenceInput(row.sequence_number), sequenceLabel(row.sequence_number))}
    ${line('plate', '차량번호', input('plate', 'required maxlength="14"' + (row.saved ? ' readonly' : '')))}
    ${line('vin', '차대번호', input('vin', 'maxlength="17" autocapitalize="characters"' + (vinReady ? '' : ' disabled')))}
    ${line('model', '차량명', input('model', 'required maxlength="120"'))}
    ${editing?'':line('color','색상','')}
    ${line('model_year', '연식', input('model_year', 'type="number" min="1900" max="2100"'))}
    ${row.first_registered_on ? vehicleRow('최초등록일',escape(row.first_registered_on)) : ''}
    ${line('mileage_km', '주행거리 (km)', input('mileage_km', 'type="number" min="0" max="2147483647"'), row.mileage_km == null ? '—' : row.mileage_km.toLocaleString('ko-KR'))}
    </tbody></table></details><details class="inventory-section" open><summary>금액 정보</summary><table class="inventory-vehicle-info"><tbody>
    ${costFields.slice(0, 3).map(([name, label]) => line(name, editing ? label + ' (원)' : label,
      amountInput(name) + (name === 'transfer_fee_won' ? field('(과표, 원)', amountInput('taxable_base_won')) : ''),
      won(row[name]) + (name === 'transfer_fee_won' && row.taxable_base_won != null ? ' (과표 ' + won(row.taxable_base_won) + ')' : ''))).join('')}
    </tbody></table><div class="inventory-cost-box"><span>합계</span><output data-inventory-cost-total aria-live="polite">${vehicleCostDisplay(row)}</output><small>보증보험료 + 이전비(매도비 포함)</small>${editing && officeReady ? '<p data-inventory-transfer-status role="status"></p>' : ''}</div></details>
    <details class="inventory-section" open><summary>관리 정보</summary><table class="inventory-vehicle-info"><tbody>
    ${vehicleRow('성능점검일',escape(performanceInspectionDate(row) ?? '—'))}
    ${detailFields.map(([name, label, legacy]) => line(name, label, name === 'inspection_period'
      ? input(name, `maxlength="80" placeholder="예: 2026-01-01 ~ 2027-12-31" ${extras ? '' : 'disabled'}`) + (row[legacy] ? `<small>기존 기록: ${escape(row[legacy])}</small>` : '')
      : legacy
      ? input(name, `type="date" ${extras ? '' : 'disabled'}`) + (row[legacy] ? `<small>기존 기록: ${escape(row[legacy])}</small>` : '')
      : `<select name="${name}" ${extras ? '' : 'disabled'}><option value="">미입력</option>${options(['매입', '위탁'], row[name])}</select>`,
      escape(row[name] ?? (legacy ? row[legacy] : null) ?? '—'))).join('')}
    ${line('inspection_date', '자동차검사일', input('inspection_date', 'type="date"' + (inspectionDateReady ? '' : ' disabled')))}
    ${line('manager', '담당자', input('manager', 'maxlength="80"'))}
    ${line('status', '판매상태', `<select name="status">${options(statuses, row.status)}</select>`, inventoryStatus(row.status))}
    </tbody></table></details>`;
}
export function printableVehicleInfo(row) {
  const value = v => escape(v ?? '—');
  const money = v => escape(won(v));
  const inspectionIsDate = /^\d{4}-\d{2}-\d{2}$/.test(row.inspection_date ?? '');
  const fields = [
    ['관리번호',value(row.sequence_number),'identity'], ['차량번호',value(row.plate),'identity'], ['차대번호',value(row.vin)],
    ['차량명',value(row.model)], ['색상',value(row.color)], ['연식',value(row.model_year)], ['최초등록일',value(row.first_registered_on)],
    ['주행거리(km)',row.mileage_km == null ? '—' : value(Number(row.mileage_km).toLocaleString('ko-KR'))],
    ['현금영수증',money(row.cash_receipt_won)], ['보증보험료',money(row.warranty_insurance_won)],
    ['이전비(매도비 포함)',money(row.transfer_fee_won)+'<small>과표: '+money(row.taxable_base_won)+'</small>'],
    ['합계',value(vehicleCostDisplay(row)),'total'], ['자동차 검사기간',value(row.inspection_period ?? (inspectionIsDate ? null : row.inspection_date))],
    ['성능점검일',value(performanceInspectionDate(row))],
    ['성능재검사일',value(row.performance_reinspection_date ?? row.performance_reinspection)],
    ['입고일',value(row.stock_in_date ?? row.arrival_date)], ['판매상태',value(row.status)],
    ['매입/위탁',value(row.acquisition_type)], ['담당자',value(row.manager)]
  ];
  return '<table aria-label="차량 정보"><tbody>'+fields.map(([label,v,style])=>'<tr'+(style?' class="'+style+'"':'')+'><th scope="row">'+label+'</th><td>'+v+'</td></tr>').join('')+'</tbody></table>';
}
const button = (label, attrs = '') => `<button type="button" class="btn outline" ${attrs}>${label}</button>`;
const submit = label => `<button type="submit" class="btn primary">${label}</button>`;
const fileAccept = '.jpg,.jpeg,.png,.webp,.pdf,.txt,.docx';
const boardAccept = '.jpg,.jpeg,.png,.webp';
const mimeFor = file => Object.keys(extensions).find(type =>
  extensions[type] === file.name.split('.').at(-1)?.toLowerCase() || (type === 'image/jpeg' && /\.jpeg$/i.test(file.name)));
function fileType(file, imageOnly = false) {
  const mime = file && mimeFor(file);
  if (!mime || !file.size || file.size > 20 * 1024 * 1024 || (imageOnly && !images.has(mime))) {
    throw new Error('지원 형식의 20MB 이하 파일을 선택하세요.');
  }
  return mime;
}
async function get(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

async function wordText(blob) {
  const limit = 4 * 1024 * 1024;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  const decoder = new TextDecoder();
  const invalid = () => new Error('Word 미리보기를 열 수 없습니다. 다운로드하여 확인하세요.');
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557)) throw invalid();
  let i = u32(end + 16);
  for (let entries = u16(end + 10); entries > 0 && i + 46 <= end; entries--) {
    if (u32(i) !== 0x02014b50) break;
    const nameLength = u16(i + 28);
    if (decoder.decode(bytes.subarray(i + 46, i + 46 + nameLength)) === 'word/document.xml') {
      const method = u16(i + 10);
      const compressedLength = u32(i + 20);
      const header = u32(i + 42);
      if (u32(i + 24) > limit || header + 30 > i || u32(header) !== 0x04034b50 || ![0, 8].includes(method)) throw invalid();
      const start = header + 30 + u16(header + 26) + u16(header + 28);
      if (start + compressedLength > i || (!method && compressedLength > limit)) throw invalid();
      const file = new Blob([bytes.subarray(start, start + compressedLength)]);
      let stream = file.stream();
      if (method) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
      const reader = stream.getReader();
      let total = 0;
      let raw = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) { await reader.cancel(); throw invalid(); }
        raw += decoder.decode(value, { stream: true });
      }
      if (/<!DOCTYPE/i.test(raw)) throw invalid();
      const xml = new DOMParser().parseFromString(raw + decoder.decode(), 'application/xml');
      const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const paragraphs = [...xml.getElementsByTagNameNS(ns, 'p')];
      if (!paragraphs.length) throw invalid();
      return paragraphs.map(p => [...p.getElementsByTagNameNS(ns, 't')].map(t => t.textContent).join('')).join('\n');
    }
    i += 46 + nameLength + u16(i + 30) + u16(i + 32);
  }
  throw invalid();
}

export function mountInventory(host, { supa, vehicles, view, notify = ()=>{}, mountVehiclePicker, matchesModel, performanceScan, allowInventoryAudit = true }) {
  if (!host) return;
  const files = supa.storage.from(bucket);
  const table = key => supa.from(tables[key]);
  const boards = view === 'inventory-boards';
  let admin = false;
  let archiveSupported = false;
  let current = '';
  let pendingScanAttachment;
  let printableRow = null;
  let sequenceSearch = null;
  let selectedWeek = '';
  let boardRows = [];
  let liveBoardRows = [];
  let liveBoardReady = false;
  let auditReady = false;
  let auditDate;
  let liveBoardMode = true;
  let boardModel;
  const openedUrls = new Set();
  let activePdfPreview;
  const release = url => { URL.revokeObjectURL(url); openedUrls.delete(url); };
  const cleanup = new MutationObserver(() => {
    if (host.isConnected) return;
    activePdfPreview?.destroy();
    openedUrls.forEach(release);
    cleanup.disconnect();
  });
  cleanup.observe(host.closest('#app') || host.parentNode, { childList: true, subtree: true });
  let active = false;
  const requested = new URL(location.href).hash.match(/^#inventory-vehicle=(.+)$/);
  if (!boards && requested) {
    try { current = normalizePlate(decodeURIComponent(requested[1])); } catch { current = ''; }
  }
  const fileButtons = (path, label, mime, registration = false) => {
    const attributes = `data-file="${escape(path)}" data-label="${escape(label)}" data-mime="${escape(mime)}" ${registration ? 'data-registration' : ''}`;
    return `<span class="inventory-actions">${button('미리보기', attributes)}
    ${button('다운로드', attributes + ' data-download')}</span>`;
  };
  async function registrationAccess() {
    return '<p class="hint">차량등록증은 승인된 구성원이 열람·다운로드할 수 있습니다. 자료 등록·수정·삭제는 전용 편집 권한 사용자만 가능합니다.</p>';
  }
  let extrasReady;
  let officeReady;
  let vinReady;
  let inspectionDateReady;
  async function checkVehicleInfo() {
    if (extrasReady !== undefined) return;
    const { error } = await table('vehicles').select([...costFields, ...detailFields].map(([name]) => name).join(',')).limit(0);
    if (error && !['42703', 'PGRST204'].includes(error.code)) throw new Error(error.message);
    extrasReady = !error;
    const office = await table('vehicles').select(officeFields.join(',')).limit(0);
    if (office.error && !['42703', 'PGRST204'].includes(office.error.code)) throw new Error(office.error.message);
    officeReady = !office.error;
    const identity = await table('vehicles').select('vin').limit(0);
    if (identity.error && !['42703', 'PGRST204'].includes(identity.error.code)) throw new Error(identity.error.message);
    vinReady = !identity.error;
    const inspection = await table('vehicles').select('inspection_date').limit(0);
    if (inspection.error && !['42703', 'PGRST204'].includes(inspection.error.code)) throw new Error(inspection.error.message);
    inspectionDateReady = !inspection.error;
  }
  const vehicleForm = row => `<form class="form" data-inventory-form="vehicle"><p class="hint">금액은 원 단위로 입력하세요. 보증보험료와 이전비는 자동 합산됩니다. 저장 후 출력하세요.</p><div data-inventory-vehicle-picker></div>
    ${button('차량번호로 저장 과표 조회', 'data-tax-form-lookup')}<p data-tax-form-result role="status" aria-live="polite"></p>
    <h4>① 차량 기본정보 및 실제 거래금액</h4>
    ${vehicleInfoTable(row, true, extrasReady, vinReady, inspectionDateReady, officeReady)}
    <h4>② 내부 계산 (출력 제외)</h4>${officeCalculator(row, officeReady)}
    ${officeReady ? field('색상', `<input name="color" maxlength="80" value="${escape(row.color)}">`) + field('입고일', `<input name="stock_in_date" type="date" value="${escape(row.stock_in_date ?? row.arrival_date)}">`) : ''}
    ${extrasReady ? '' : '<p class="hint">추가 차량 정보는 저장소 업데이트 후 입력할 수 있습니다.</p>'}
    ${submit(row.saved ? '차량 정보·상태 저장' : '차량 등록')}</form>`;
  function mountVehicleFormPicker(detail) {
    const calc = detail.querySelector('[data-office-calc]');
    if (calc) updateVehicleCalculation(calc.closest('form'));
    const node = detail.querySelector('[data-inventory-vehicle-picker]');
    if (!node || !mountVehiclePicker) return;
    mountVehiclePicker(node, row => {
      const form = node.closest('form');
      form.elements.namedItem('model').value = [row.maker,row.model,row.generation && !row.generation.includes(row.model) ? row.generation : row.code,row.trim]
        .filter(Boolean).join(' ').slice(0,120);
      if (row.year) form.elements.namedItem('model_year').value = row.year;
      return true;
    });
  }
  const documentForm = () => `<form class="form" data-inventory-form="upload">
    ${field('자료 분류', `<select name="kind">${options(kinds)}</select>`)}
    ${field('표시 이름', '<input name="label" required maxlength="120">')}
    ${field('파일', `<input type="file" name="file" required accept="${fileAccept}">`)}
    <label><input type="checkbox" name="shared"> 개인정보를 가린 사본임을 확인했고 승인 구성원에게 공유합니다.</label>
    <p class="hint">등록증은 승인된 구성원에게 제공됩니다. 차량정보표·기타 자료는 공유를 선택한 사본만 일반 구성원이 열람할 수 있습니다.</p>
    ${submit('파일 업로드')}</form>`;
  async function renderVehicle() {
    const list = host.querySelector('[data-inventory-list]');
    const detail = host.querySelector('[data-inventory-detail]');
    const registration = host.querySelector('[data-inventory-registration]');
    if (admin) await checkVehicleInfo();
    registration.replaceChildren();
    host.querySelector('[data-vehicle-search-panel]').open=!current;
    if (!current) {
      printableRow = null;
      const query = table('vehicles').select('*').order('sequence_number', { nullsFirst: false }).order('plate');
      if (archiveSupported) query.is('deleted_at', null);
      const all = await get(sequenceSearch == null ? query.range(0, 99) : query.eq('sequence_number', sequenceSearch));
      if (sequenceSearch != null && all.length === 1) {
        current = all[0].plate;
        return renderVehicle();
      }
      list.innerHTML = all.filter(row => !row.deleted_at).map(row => button(`${sequenceLabel(row.sequence_number)} · ${escape(row.plate)} · ${escape(row.model)} · ${escape(row.status)}`, `data-vehicle="${escape(row.plate)}"`)).join('') || '<p>검색 조건에 맞는 차량자료가 없습니다.</p>';
      detail.innerHTML = admin ? `<details data-new-vehicle><summary>+ 새 차량 등록</summary>${vehicleForm({ status: '판매중' })}</details>` : '';
      if (admin) registration.innerHTML = `<div class="inventory-register-actions">
        <button type="button" class="inventory-scan-hero" data-start-canon-scan ${performanceScan ? '' : 'hidden'}>
          <svg aria-hidden="true" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M4 9h16a1 1 0 0 1 1 1v7H3v-7a1 1 0 0 1 1-1zm2 8v4h12v-4M7 13h.01M11 13h6"/></svg>
          <span>신규차량 자동입력 (스캐너 인식)</span>
        </button>
        <div class="inventory-actions">${button('신규차량 수동등록', 'data-new-vehicle-button')}${button('전체차량 현황판','data-open-live-board')}</div>
        ${performanceRegistration}
      </div>`;
      mountVehicleFormPicker(detail);
      const reviewPanel=registration.querySelector('[data-performance-registration]');
      const scannerButton=registration.querySelector('[data-start-canon-scan]');
      scannerButton?.addEventListener('click',()=>{
        if (typeof window.withcarProductionScanInbox === 'function' || performanceScan?.localScanner) return;
        reviewPanel.open=true;
        const status=reviewPanel.querySelector('[data-scan-status]');
        status.textContent=performanceScan
          ? 'CaptureOnTouch에서 스캔한 뒤 PDF를 선택하세요.'
          : '총무 PC의 위드카 총무 OCR (운영) 바로가기로 열어주세요.';
      });
      if (reviewPanel) mountPerformanceRegistration(reviewPanel,{adapter:performanceScan,
        onExisting:async ({plate,vin},file)=>{
          const row=await get(table('vehicles').select('plate,vin,deleted_at').eq('plate',plate).maybeSingle());
          const storedVin=row?.vin?.trim().toUpperCase();
          if (!row || row.deleted_at || (storedVin && storedVin!==vin)) throw Error('SCAN_EXISTING_CHANGED');
          pendingScanAttachment={plate,vin,file};
          current=plate;
          await renderVehicle();
        },
        scannerButton,onSaved:async plate=>{
        current=plate;
        await renderVehicle();
      }});
      return;
    }
    list.innerHTML = button('전체 목록', 'data-vehicle=""');
    printableRow = null;
    const row = await get(table('vehicles').select('*').eq('plate', current).maybeSingle());
    if (row?.deleted_at) { detail.innerHTML = '<p>보관 처리된 차량입니다.</p>'; return; }
    const matches = vehicles.filter(vehicle => normalizePlate(vehicle.plate) === current);
    const legacy = matches.length === 1 ? matches[0] : null;
    if (!row) {
      detail.innerHTML = `<h3>${escape(current)}</h3><p>${legacy ? '기존 차량관리에서 같은 번호를 찾았습니다.' : matches.length ? '기존 차량관리에 같은 번호가 여러 건 있습니다. 차량을 확인한 후 등록하세요.' : '보유차량 자료가 없습니다.'}</p>
        ${admin ? vehicleForm({ plate: current, model: legacy?.title, model_year: legacy?.model_year, mileage_km: legacy?.mileage_km }) : ''}`;
      mountVehicleFormPicker(detail);
      return;
    }
    const [documents, history, links, access] = await Promise.all([
      get(table('documents').select('*').eq('plate', current).order('label')),
      get(table('history').select('previous_status,status,changed_at,profiles(full_name)').eq('plate', current).order('id', { ascending: false })),
      get(table('links').select('week_start,sequence_number').eq('plate', current).order('week_start', { ascending: false })),
      registrationAccess(current)
    ]);
    printableRow = row;
    detail.innerHTML = `${inventoryVehicleSummary(row)}
      <div class="inventory-actions inventory-desktop-actions">${admin ? button('차량정보 수정 · 계산','data-edit-vehicle-button') : ''}${button('A4 출력 / PDF 저장', 'data-print-vehicle')}${button('전체 현황판','data-open-live-board')}</div>
      <div class="inventory-details-grid">${vehicleInfoTable(row)}</div>
      ${legacy ? '<p class="hint">기존 차량관리와 차량번호 일치</p>' : ''}
      ${admin ? `<details data-edit-vehicle><summary>차량 정보·상태 수정</summary>${vehicleForm({ ...row, saved: true })}</details>` : ''}
      ${admin ? button('차량 보관 처리', 'data-delete-vehicle') : ''}
      <section data-inventory-attachments tabindex="-1"><h4>차량별 자료</h4>${access}
      ${documents.filter(doc => !doc.deleted_at).map(doc => `<div class="inventory-record"><b>${escape(doc.label)}</b><small>${escape(doc.kind)} · ${doc.kind === kinds[0] ? '승인 구성원 열람' : doc.shared ? '구성원 공유' : '편집 권한 사용자 전용'}</small>
      ${fileButtons(doc.object_path, doc.label, doc.mime, doc.kind === kinds[0])}
      ${admin ? `<details><summary>파일 관리</summary><form class="form" data-inventory-form="document" data-path="${escape(doc.object_path)}">
      ${field('표시 이름', `<input name="label" required maxlength="120" value="${escape(doc.label)}">`)}
      ${doc.kind !== kinds[0] ? `<label><input type="checkbox" name="shared" ${doc.shared ? 'checked' : ''}> 개인정보를 가린 사본을 승인 구성원에게 공유</label>` : ''}
      ${field('교체 파일 (선택)', `<input type="file" name="file" accept="${fileAccept}">`)}
      ${submit('파일 정보 저장')}${button('파일 삭제', `data-delete-file="${escape(doc.object_path)}"`)}
      </form></details>` : ''}</div>`).join('') || '<p>열람 가능한 파일이 없습니다.</p>'}
      ${admin ? `<details><summary>파일 등록</summary>${documentForm()}</details>` : ''}
      </section>
      <nav aria-label="차량 빠른 작업" class="inventory-mobile-actions">${admin ? button('수정','data-edit-vehicle-button')+button('저장','data-mobile-save') : ''}${button('출력','data-print-vehicle')}${button('첨부','data-mobile-attach')}${button('현황판','data-open-live-board')}</nav>
      <details><summary>판매 상태 변경 이력</summary><ul>${history.map(event =>
        `<li>${escape(new Date(event.changed_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }))} · ${event.previous_status ? escape(event.previous_status) + ' → ' : ''}${escape(event.status)} · ${escape(event.profiles?.full_name || '담당자 정보 없음')}</li>`).join('')}</ul></details>
      <p>연결된 현황판 기준 주: ${links.map(link => escape(link.week_start) + ' ' + sequenceLabel(link.sequence_number)).join(' · ') || '없음'}</p>`;
    mountVehicleFormPicker(detail);
    if (admin && pendingScanAttachment?.plate===current) {
      const staged=pendingScanAttachment;
      const storedVin=row.vin?.trim().toUpperCase();
      if (!storedVin) {
        const edit=detail.querySelector('[data-edit-vehicle]');
        const input=edit.querySelector('[name="vin"]');
        const hint=document.createElement('p');
        hint.textContent='원본 차대번호 인식값 '+staged.vin+' · 원본과 대조 후 빈 차대번호를 입력하고 차량정보를 저장하세요. 일치하면 스캔 파일을 첨부란에 준비합니다.';
        edit.open=true;
        input.before(hint);
        input.focus();
      } else if (storedVin===staged.vin) {
        const upload=detail.querySelector('[data-inventory-form="upload"]');
        const transfer=new DataTransfer();
        transfer.items.add(staged.file);
        upload.elements.file.files=transfer.files;
        upload.elements.kind.value='기타';
        upload.elements.label.value='성능·상태점검기록부';
        upload.closest('details').open=true;
        upload.querySelector('button[type="submit"]')?.focus();
        pendingScanAttachment=undefined;
        notify('기존 차량과 원본을 확인한 후 파일 업로드를 누르세요.');
      } else {
        pendingScanAttachment=undefined;
        notify('저장된 차대번호가 스캔 원본과 달라 첨부를 준비하지 않았습니다.');
      }
    }
  }

  const boardForm = row => `<form class="form" data-inventory-form="board">
    ${field('등록일', `<input type="date" name="registered_on" required value="${row?.registered_on || today()}">`)}
    ${field('기준일', `<input type="date" name="as_of" required value="${row?.as_of || today()}">`)}
    ${field('현황판 1 (1~40번)', `<input type="file" name="page_one" accept="${boardAccept}" ${row ? '' : 'required'}>`)}
    ${field('현황판 2 (41~70번)', `<input type="file" name="page_two" accept="${boardAccept}" ${row ? '' : 'required'}>`)}
    <label><input type="checkbox" name="reviewed" required> 사진에 주소·연락처 등 공유하면 안 되는 개인정보가 없는지 확인했습니다.</label>
    ${submit(row ? '이 주의 현황판 수정' : '주간 현황판 등록')}</form>`;
  function liveBoardMarkup(rows) {
    const grouped = new Map();
    for (const row of rows) {
      const n = Number(row.sequence_number);
      if (!Number.isInteger(n) || n < 1 || n > 70) continue;
      if (!grouped.has(n)) grouped.set(n, []);
      grouped.get(n).push(row);
    }
    const invalid = rows.filter(row => !Number.isInteger(Number(row.sequence_number)) || Number(row.sequence_number) < 1 || Number(row.sequence_number) > 70);
    const conflicts = [...grouped].filter(([, entries]) => entries.length > 1);
    const headers = ['번호','차량명','연식','주행거리','색상','차량번호','담당자','입고일'];
    const cells = n => {
      const entries = grouped.get(n) || [];
      const row = entries.length === 1 ? entries[0] : null;
      const cell = v => '<td>'+escape(v ?? '')+'</td>';
      const plate = escape(row?.plate ?? '');
      return '<td class="slot-number"><strong>'+escape(n)+'</strong></td>'+cell(entries.length > 1 ? '번호 중복 확인' : row?.model)+cell(row?.model_year)+cell(row?.mileage_km == null ? '' : Number(row.mileage_km).toLocaleString('ko-KR'))+cell(row?.color)+ '<td><strong>'+plate+'</strong></td>'+cell(row?.manager)+cell(row?.stock_in_date ?? row?.arrival_date);
    };
    const head = headers.map(v=>'<th>'+v+'</th>').join('');
    const note = invalid.length || conflicts.length ? '<p class="hint">출력 전 확인: 번호 미지정·범위 오류 '+invalid.length+'대, 중복 번호 '+conflicts.length+'개. '+escape([...invalid.map(r=>r.plate), ...conflicts.map(([n,rs])=>n+'번: '+rs.map(r=>r.plate).join(', '))].join(' / '))+'</p>' : '';
    const page = (first,last,split) => '<section class="live-board-sheet '+(split?'wide':'tall')+'"><h2>위드카 차량현황표 · '+first+'~'+last+'번</h2><p>기준일 '+escape(today())+' · 판매중/계약중 '+rows.length+'대</p><table><thead><tr>'+head+(split?head:'')+'</tr></thead><tbody>'+Array.from({length:split?20:30},(_,i)=>'<tr>'+cells(first+i)+(split?cells(first+i+20):'')+'</tr>').join('')+'</tbody></table></section>';
    return note+page(1,40,true)+page(41,70,false);
  }
  async function renderLiveBoard() {
    liveBoardReady = false;
    auditReady = false;
    const list = host.querySelector('[data-inventory-list]');
    const detail = host.querySelector('[data-inventory-detail]');
    list.innerHTML = button('이전 주간 현황판 보기','data-board-history');
    detail.innerHTML = '<p>최신 보유차량을 불러오는 중입니다.</p>';
    const q = table('vehicles').select('*', { count: 'exact' }).in('status',['판매중','계약중']).order('sequence_number');
    if (archiveSupported) q.is('deleted_at',null);
    const { data: rows, count, error } = await q;
    if (error) throw new Error(error.message);
    auditReady = count === rows.length;
    auditDate = today();
    liveBoardRows = rows.filter(row=>!row.deleted_at);
    liveBoardReady = true;
    let archived=[], archivedCount=null;
    if (admin && archiveSupported) {
      const archive=await table('vehicles').select('plate,model,model_year,mileage_km,sequence_number,manager,deleted_at',{ count:'exact' })
        .not('deleted_at','is',null).order('sequence_number').range(0,99);
      if (!archive.error) { archived=archive.data??[]; archivedCount=archive.count??null; }
    }
    detail.innerHTML = '<p>차량별자료의 저장된 번호를 자동 반영합니다. 차량번호를 누르면 상세 자료가 열립니다. 색상·입고일은 저장된 항목이 있는 경우에만 표시합니다.</p><div class="inventory-actions">'+button('최신 자료 새로고침','data-board-live')+button('전체 2장 출력','data-print-live-board="all"')+button('1~40번 가로 출력','data-print-live-board="wide"')+button('41~70번 세로 출력','data-print-live-board="tall"')+'</div>';
    detail.insertAdjacentHTML('beforeend',inventoryBoardWorkspace(liveBoardRows,archived,{asOf:auditDate,complete:auditReady,archivedCount}));
    filterLiveBoard();
    if (admin && auditReady && allowInventoryAudit) {
      detail.insertAdjacentHTML('beforeend', '<details class="inventory-section"><summary>재고 검사 및 KU 대조</summary>'+inventoryAuditMarkup+'</details>');
      detail.querySelector('[data-inventory-audit-result]').innerHTML = inventoryAuditPanel(auditInventory(liveBoardRows));
    } else if (admin && !auditReady) {
      detail.insertAdjacentHTML('afterbegin', '<p>전체 보유차량을 확인할 수 없어 현황판 출력을 할 수 없습니다.</p>');
    }
  }
  async function renderBoards() {
    if (liveBoardMode) return renderLiveBoard();
    boardRows = await get(table('boards').select('*').order('week_start', { ascending: false }));
    const row = boardRows.find(entry => entry.week_start === selectedWeek);
    host.querySelector('[data-inventory-list]').innerHTML = button('최신 자동 현황판','data-board-live') + boardRows.map(entry => button(
      `${escape(entry.as_of)} 기준${entry.deleted_at ? ' · 삭제됨' : ''}`, `data-week="${escape(entry.week_start)}"`)).join('') || '<p>등록된 현황판이 없습니다.</p>';
    const detail = host.querySelector('[data-inventory-detail]');
    if (!row) {
      detail.innerHTML = admin ? `<details><summary>새 주간 현황판 등록</summary>${boardForm()}</details>` : '';
      return;
    }
    const links = await get(table('links').select('plate,sequence_number,withcar_inventory_vehicles(model,model_year,mileage_km,manager,status)')
      .eq('week_start', selectedWeek).order('sequence_number', { nullsFirst: false }).order('plate'));
    const previous = boardRows.some(entry => entry.week_start < row.week_start && !entry.deleted_at);
    detail.innerHTML = `<h3>${escape(row.as_of)} 기준 현황판</h3><p>등록일 ${escape(row.registered_on)}</p>
      ${row.deleted_at ? '<p>삭제된 현황판입니다.</p>' : `${button('현황판 전체 보기', 'data-board-preview')}<div class="inventory-record"><b>현황판 1 (1~40번)</b>${fileButtons(row.page_one, '현황판-1-' + row.as_of, 'image/*')}</div>
      <div class="inventory-record"><b>현황판 2 (41~70번)</b>${fileButtons(row.page_two, '현황판-2-' + row.as_of, 'image/*')}</div>`}
      <h4>연결된 보유차량</h4>
      ${links.length ? field('이 주의 순서번호 또는 차량번호 검색', '<input data-board-search maxlength="14" placeholder="1~70 또는 차량번호 전체">') : ''}
      ${links.length && mountVehiclePicker ? '<div data-board-model-picker></div><button type="button" class="btn slim outline" data-board-clear-model hidden>모델 필터 해제</button>' : ''}
      ${links.map(link => {
        const car = link.withcar_inventory_vehicles;
        return `<div class="inventory-record" data-board-model="${escape(car?.model)}" data-board-plate="${escape(link.plate)}" data-board-sequence="${escape(link.sequence_number)}"><b>${sequenceLabel(link.sequence_number)} · ${escape(link.plate)} · ${escape(car?.model)}</b>
          <small>${car?.model_year ? car.model_year + '년식 · ' : ''}${car?.mileage_km == null ? '' : car.mileage_km.toLocaleString('ko-KR') + 'km · '}${escape(car?.manager || '담당 미지정')} · ${escape(car?.status)}</small>
          <div class="inventory-actions">${button('차량자료 열기', `data-inventory-open="${escape(link.plate)}"`)}
          ${admin && !row.deleted_at ? button('연결 해제', `data-unlink="${escape(link.plate)}"`) : ''}</div>
          ${admin && !row.deleted_at ? `<details><summary>이 주의 순서번호 수정</summary>
            <form class="form" data-inventory-form="link"><input type="hidden" name="plate" value="${escape(link.plate)}">
            ${field('순서번호 (1~70)', sequenceInput(link.sequence_number))}${submit('순서번호 저장')}</form></details>` : ''}</div>`;
      }).join('') || '<p>연결 차량 없음</p>'}
      <p data-board-empty hidden>검색 조건에 맞는 차량이 없습니다.</p>
      ${admin && !row.deleted_at && previous && !links.length ? button('이전 현황판 순서번호 가져오기', 'data-copy-board') : ''}
      ${admin && !row.deleted_at ? `<form class="form" data-inventory-form="link">
      ${field('원본 대조를 마친 보유차량 번호', '<input name="plate" required maxlength="14">')}
      ${field('순서번호 (미입력 시 차량의 기본 번호)', sequenceInput(null))}${submit('차량 연결')}</form>
      <details><summary>현황판 교체·삭제</summary>${boardForm(row)}${button('이 주의 현황판 삭제', 'data-delete-board')}</details>` : ''}
      ${admin ? `<details><summary>새 주간 현황판 등록</summary><div data-new-board>${boardForm()}</div></details>` : ''}`;
    boardModel = null;
    const modelPicker = detail.querySelector('[data-board-model-picker]');
    if (modelPicker) {
      mountVehiclePicker(modelPicker, model => {
        boardModel = model;
        detail.querySelector('[data-board-clear-model]').hidden = false;
        filterBoard();
        return true;
      });
      detail.querySelector('[data-board-clear-model]').addEventListener('click', event => {
        boardModel = null;
        event.currentTarget.hidden = true;
        filterBoard();
      });
    }
  }

  const refresh = () => boards ? renderBoards() : renderVehicle();
  async function saveFiles(items, commit) {
    const pending = items.map(({ file, folder, imageOnly }) => ({
      file, mime: fileType(file, imageOnly), path: folder + '/' + crypto.randomUUID()
    }));
    for (const item of pending) await get(files.upload(item.path, item.file, { contentType: item.mime, upsert: false }));
    // Leave a newly uploaded object private if a metadata request has an ambiguous result.
    await commit(pending);
  }
  async function handleForm(form) {
    const data = new FormData(form);
    const plate = normalizePlate(data.get('plate'));
    if (form.dataset.inventoryForm === 'search') {
      const search = String(data.get('plate') ?? '').normalize('NFKC').trim();
      const digits = /^\d+$/.test(search);
      if (search && !digits && !validPlate(plate)) throw new Error('순서번호 또는 차량번호 전체를 입력하세요.');
      sequenceSearch = digits ? readSequence(search) : null;
      current = digits ? '' : plate;
      return refresh();
    }
    if (!admin) return;
    switch (form.dataset.inventoryForm) {
      case 'audit': {
        if (!allowInventoryAudit) return;
        const output = host.querySelector('[data-inventory-audit-result]');
        const status = form.querySelector('[data-audit-status]');
        if (!boards || !liveBoardMode || !auditReady || !output || !status) return;
        output.innerHTML = inventoryAuditPanel(auditInventory(liveBoardRows));
        status.textContent = '이 기기에서 재고 파일을 읽는 중입니다.';
        try {
          const file = data.get('workbook');
          const snapshot = String(data.get('snapshot') ?? '');
          if (!snapshot || snapshot > today()) throw new Error('오늘 또는 이전의 KU 재고 기준일을 입력하세요.');
          const { parseErpWorkbook, officeErpImportContract } = await import('./office-erp-import.js');
          if (!file?.size || file.size > officeErpImportContract.maximumFileBytes) throw new Error('8 MiB 이하 재고 파일을 선택하세요.');
          checkKuFilenameDate(file.name, snapshot);
          const workbook = await parseErpWorkbook({ bytes: await file.arrayBuffer(), filename: file.name });
          const ku = readKuInventorySheet(workbook, String(data.get('sheet') ?? '').trim());
          if (!form.isConnected) return;
          output.innerHTML = inventoryAuditPanel(auditInventory(liveBoardRows, ku.rows), snapshot, ku.sheet, auditDate);
          form.elements.namedItem('workbook').value = '';
          status.textContent = '대조 완료';
        } catch (error) {
          status.textContent = error.code && error.code !== 'KU_FILENAME_DATE_MISMATCH' ? '재고 파일을 읽지 못했습니다. 내보낸 원본과 파일 형식을 확인하세요 (' + error.code + ').' : error.message;
        }
        return;
      }
      case 'vehicle': {
        if (!validPlate(plate)) throw new Error('차량번호 전체를 입력하세요.');
        const values = {
          model: data.get('model').trim(), model_year: data.get('model_year') ? Number(data.get('model_year')) : null,
          mileage_km: data.get('mileage_km') ? Number(data.get('mileage_km')) : null,
          manager: data.get('manager').trim() || null, status: data.get('status'),
          sequence_number: readSequence(data.get('sequence_number'))
        };
        if (vinReady) {
          const vin=String(data.get('vin')??'').normalize('NFKC').trim().toUpperCase();
          if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw new Error('차대번호는 영문과 숫자 17자리로 입력하세요.');
          values.vin=vin || null;
        }
        if (inspectionDateReady) values.inspection_date = data.get('inspection_date') || null;
        if (extrasReady) {
          Object.assign(values, readVehicleCosts(data));
          for (const [name] of detailFields) values[name] = data.get(name)?.trim() || null;
        }
        if (officeReady) {
          values.asking_price_won = readAmount(data.get('asking_price_won'));
          values.color = data.get('color').trim() || null;
          values.stock_in_date = data.get('stock_in_date') || null;
          const calc = form.querySelector('[data-office-calc]');
          const quote = officeTransfer(calc);
          if (!quote.preserve) {
            if (quote.basis != null && quote.transfer == null) throw Error('이전비 재계산에 사용할 차량 구분을 선택하세요.');
            values.vehicle_fee_class = 'normal';
            values.confirmed_transfer_won = quote.net;
            values.transfer_fee_won = quote.transfer;
          } else delete values.transfer_fee_won;
        }
        await get(form.elements.plate.readOnly ? table('vehicles').update(values).eq('plate', plate).select('plate').single()
          : table('vehicles').insert({ plate, ...values }));
        current = plate;
        break;
      }
      case 'upload':
      case 'document': {
        const path = form.dataset.path;
        const old = path ? await get(table('documents').select('*').eq('object_path', path).single()) : null;
        const kind = old?.kind || data.get('kind');
        const values = { label: data.get('label').trim(), shared: kind !== kinds[0] && data.has('shared') };
        const file = data.get('file');
        if (!file.size) await get(table('documents').update(values).eq('object_path', path).select('object_path').single());
        else await saveFiles([{ file, folder: 'vehicles' }], async ([item]) => {
          const replacement = { ...values, object_path: item.path, mime: item.mime };
          if (old) await get(table('documents').update(replacement).eq('object_path', path).select('object_path').single());
          else await get(table('documents').insert({ ...replacement, plate: current, kind }));
        });
        break;
      }
      case 'board': {
        const existing = !form.closest('[data-new-board]') && boardRows.find(row => row.week_start === selectedWeek);
        const as_of = data.get('as_of');
        const week = mondayFor(as_of);
        if (existing && week !== existing.week_start) throw new Error('다른 주의 현황판은 새로 등록하세요.');
        const keys = ['page_one', 'page_two'].filter(key => data.get(key).size);
        await saveFiles(keys.map(key => ({ file: data.get(key), folder: 'boards', imageOnly: true })), uploaded => {
          const values = { as_of, registered_on: data.get('registered_on') };
          keys.forEach((key, index) => { values[key] = uploaded[index].path; });
          return get(existing ? table('boards').update(values).eq('week_start', week).is('deleted_at', null)
            .eq('page_one', existing.page_one).eq('page_two', existing.page_two).select('week_start').single()
            : table('boards').insert({ week_start: week, ...values }));
        });
        selectedWeek = week;
        break;
      }
      case 'link': {
        if (!validPlate(plate)) throw new Error('차량번호 전체를 입력하세요.');
        const car = await get(table('vehicles').select('sequence_number').eq('plate', plate).maybeSingle());
        if (!car) throw new Error('차량별자료에 먼저 등록하세요.');
        const sequence_number = readSequence(data.get('sequence_number')) ?? car.sequence_number;
        if (sequence_number == null) throw new Error('순서번호를 입력하거나 차량별자료에 기본 번호를 지정하세요.');
        const { error } = await table('links').upsert({ plate, week_start: selectedWeek, sequence_number }, { onConflict: 'week_start,plate' });
        if (error?.code === '23505') throw new Error(sequence_number + '번은 이 현황판에서 이미 사용 중입니다.');
        if (error) throw new Error(error.message);
        break;
      }
    }
    await refresh();
    if(form.dataset.inventoryForm === 'vehicle') notify('차량정보 저장 완료. 현황판에는 최신 저장자료가 반영됩니다.');
  }

  async function showBoard() {
    const row = boardRows.find(entry => entry.week_start === selectedWeek && !entry.deleted_at);
    if (!row) return;
    const blobs = await Promise.all([row.page_one, row.page_two].map(path => get(files.download(path))));
    if (!host.isConnected) return;
    const dialog = host.querySelector('dialog');
    const preview = dialog.querySelector('[data-preview]');
    dialog.querySelector('h3').textContent = row.as_of + ' 기준 현황판';
    const urls = blobs.map(blob => URL.createObjectURL(blob));
    urls.forEach(url => openedUrls.add(url));
    const photos = urls.map((url, i) => {
      const img = new Image();
      img.src = url;
      img.alt = i === 0 ? '현황판 1 (1~40번)' : '현황판 2 (41~70번)';
      return img;
    });
    preview.replaceChildren(...photos);
    const zoom = dialog.querySelector('[data-preview-zoom]');
    zoom.hidden = false;
    zoom.value = 100;
    zoom.oninput = () => photos.forEach(img => { img.style.width = zoom.value + '%'; });
    dialog.addEventListener('close', () => {
      urls.forEach(release);
      preview.replaceChildren();
      preview.style.fontSize = '';
    }, { once: true });
    dialog.showModal();
  }

  async function showFile(control) {
    let blob;
    if (control.hasAttribute('data-registration')) {
      const { signedUrl } = await get(files.createSignedUrl(control.dataset.file, 60));
      const response = await fetch(signedUrl, { cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('등록증 파일을 열 수 없습니다.');
      blob = await response.blob();
    } else {
      blob = await get(files.download(control.dataset.file));
    }
    if (!host.isConnected) return;
    const mime = control.dataset.mime === 'image/*' ? blob.type : control.dataset.mime;
    const label = control.dataset.label.replace(/[\\/:*?"<>|]+/g, '-');
    const ext = extensions[mime] || '';
    const name = !ext || label.toLowerCase().endsWith('.' + ext) ? label : label + '.' + ext;
    const safeType = images.has(mime) || mime === 'application/pdf' || mime === 'text/plain' ? mime : 'application/octet-stream';
    const url = URL.createObjectURL(new Blob([blob], { type: safeType }));
    openedUrls.add(url);
    const download = document.createElement('a');
    download.href = url;
    download.download = name;
    if (control.hasAttribute('data-download')) {
      download.click();
      setTimeout(() => release(url), 60000);
      return;
    }
    const dialog = host.querySelector('dialog');
    const preview = dialog.querySelector('[data-preview]');
    dialog.querySelector('h3').textContent = label;
    preview.replaceChildren();
    download.className = 'btn outline';
    download.textContent = '다운로드';
    dialog.querySelector('[data-preview-download]').replaceChildren(download);
    const zoom = dialog.querySelector('[data-preview-zoom]');
    zoom.closest('label').hidden = false;
    zoom.hidden = false;
    zoom.value = 100;
    zoom.oninput = () => { preview.style.fontSize = zoom.value + '%'; };
    if (images.has(mime)) {
      const image = new Image();
      image.src = url;
      image.alt = label;
      preview.append(image);
      zoom.value = 100;
      zoom.oninput = () => { image.style.width = zoom.value + '%'; };
    } else if (mime === 'application/pdf') {
      activePdfPreview?.destroy();
      activePdfPreview = createInventoryPdfPreview(preview, blob, label);
      zoom.oninput = () => { void activePdfPreview?.setZoom(zoom.value); };
      const open = document.createElement('a');
      open.href = url;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.textContent = 'PDF 뷰어에서 열기 · 확대 가능';
      dialog.querySelector('[data-preview-download]').append(open);
    } else if (mime === 'text/plain') {
      const pre = document.createElement('pre');
      pre.textContent = await blob.text();
      preview.append(pre);
    } else {
      const pre = document.createElement('pre');
      try { pre.textContent = await wordText(blob); }
      catch { pre.textContent = '문서 본문을 미리 볼 수 없습니다. 다운로드하여 확인하세요.'; }
      preview.append(pre);
    }
    dialog.addEventListener('close', () => {
      activePdfPreview?.destroy();
      activePdfPreview = null;
      release(url);
      preview.replaceChildren();
      preview.style.fontSize = '';
      dialog.querySelector('[data-preview-download]').replaceChildren();
    }, { once: true });
    dialog.showModal();
  }

  async function run(task, control) {
    if (active) return;
    active = true;
    if (control) control.disabled = true;
    const message = host.querySelector('[role=status]');
    message.textContent = '';
    try { await task(); }
    catch (error) { message.textContent = error.message || '작업을 완료하지 못했습니다.'; }
    finally { active = false; if (control) control.disabled = false; }
  }
  host.innerHTML = `<style>
    .inventory-card [data-office-calc]{min-width:0;border:1px solid #b9d7cf;border-radius:10px;padding:12px}
    .inventory-card .inventory-vehicle-info{width:100%;table-layout:fixed}
    .inventory-card .inventory-vehicle-info th{width:32%;overflow-wrap:anywhere;text-align:left}
    .inventory-card [data-inventory-form="vehicle"] input,.inventory-card [data-inventory-form="vehicle"] select{width:100%;min-width:0;box-sizing:border-box}

/* WithCar vehicle workspace */
.inventory-card { --workspace-navy:#12243b; --workspace-gold:#b28a43; --workspace-border:#dce4ed; --workspace-surface:#f6f8fb; min-width:0; }
.inventory-card .inventory-summary { padding:1rem; border:1px solid var(--workspace-border); border-top:3px solid var(--workspace-gold); border-radius:14px; margin:12px 0; background:#fff; color:var(--workspace-navy); }
.inventory-summary-main,.inventory-board-card-top { display:flex; align-items:center; justify-content:space-between; gap:.75rem; }
.inventory-summary-main { justify-content:flex-start; }
.inventory-summary h3,.inventory-board-card h3 { margin:0; overflow-wrap:anywhere; }
.inventory-summary p { margin:.35rem 0; }
.inventory-summary dl,.inventory-board-card dl,.inventory-board-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.55rem; margin:.75rem 0 0; }
.inventory-board-metrics { grid-template-columns:repeat(auto-fit,minmax(105px,1fr)); }
.inventory-board-metrics > div { padding:.65rem; background:var(--workspace-surface); border:1px solid var(--workspace-border); border-radius:10px; }
.inventory-board-metrics dd { color:var(--workspace-navy); font-size:1.2rem; font-weight:750; }
.inventory-summary dt,.inventory-board-card dt,.inventory-board-metrics dt { color:#526479; font-size:.8rem; }
.inventory-summary dd,.inventory-board-card dd,.inventory-board-metrics dd { margin:0; overflow-wrap:anywhere; }
.inventory-number { display:grid; min-width:4.4rem; justify-items:center; padding:.37rem .6rem; color:#fff; border-radius:10px; background:var(--workspace-navy); }
.inventory-number small { color:#ead6ac; font-size:.65rem; }
.inventory-number strong { font-size:1.2rem; white-space:nowrap; }
.inventory-status { display:inline-block; padding:.2rem .55rem; border-radius:20px; font-size:.78rem; font-weight:750; background:#eef0f3; color:#485669; }
.inventory-status.sale { background:#e5f4ec; color:#16623d; }
.inventory-status.contract { background:#fff0d7; color:#784e0d; }
.inventory-status.complete { background:#e6eefb; color:#254678; }
.inventory-section { border:1px solid var(--workspace-border); border-radius:10px; margin:.65rem 0; padding:.65rem; }
.inventory-section summary { padding:.25rem; cursor:pointer; font-weight:750; color:var(--workspace-navy); }
.inventory-cost-box { display:grid; gap:.2rem; margin-top:.6rem; padding:.7rem; border-radius:8px; border-left:3px solid var(--workspace-gold); background:var(--workspace-surface); }
.inventory-cost-box output { font-size:1.35rem; color:var(--workspace-navy); font-weight:800; }
.inventory-board-filters { display:grid; grid-template-columns:minmax(0,2fr) minmax(100px,1fr); gap:10px; margin-top:.8rem; }
.inventory-board-filters label { display:grid; gap:.3rem; }
.inventory-board-filters input,.inventory-board-filters select { width:100%; min-width:0; min-height:44px; font-size:16px; }
.inventory-board-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); gap:10px; }
.inventory-board-card { min-width:0; border:1px solid var(--workspace-border); border-radius:12px; background:white; box-shadow:0 2px 6px #14263b0d; padding:.8rem; }
.inventory-board-card h3 { margin:.6rem 0 .3rem; }
.inventory-board-card .btn { min-height:36px; }
.inventory-card-warning { color:#8c461a; font-weight:700; }
.inventory-mobile-actions { display:none; }
@media(max-width:720px){
  .inventory-detail-page:has(.inventory-mobile-actions) { padding-bottom:68px; }
  .inventory-mobile-actions { position:fixed; bottom:var(--inventory-nav-offset, calc(55px + max(7px, env(safe-area-inset-bottom)))); left:0; right:0; display:flex; align-items:center; justify-content:space-evenly; gap:3px; z-index:21; padding:6px max(6px,env(safe-area-inset-right)) 6px max(6px,env(safe-area-inset-left)); background:#fff; border-top:1px solid var(--workspace-border); }
  .inventory-mobile-actions button { min-height:44px; min-width:0; flex:1; text-align:center; white-space:nowrap; padding:4px; }
  .inventory-mobile-actions [data-mobile-save] { color:#fff; background:var(--workspace-navy); }
}

    .inventory-search-panel summary { cursor:pointer; font-weight:700; padding:.45rem .6rem; color:var(--workspace-navy); }
    .inventory-card [data-inventory-form=search] { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:end; gap:8px; padding:.5rem .6rem; }
    .inventory-card [data-inventory-form=search] .field { margin:0; }
    .inventory-card [data-inventory-form=search] .primary { background:var(--workspace-navy); }
    .inventory-desktop-actions { margin:.7rem 0; }
    .inventory-desktop-actions [data-print-vehicle] { background:#f8f1e4; border-color:#d8bc86; }
    .inventory-card .inventory-vehicle-info { display:table; width:100%; margin:.45rem 0; font-size:.94rem; }
    .inventory-card .inventory-vehicle-info th,.inventory-card .inventory-vehicle-info td { padding:.52rem .65rem; }
    .inventory-details-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; align-items:start; }
    .inventory-details-grid .inventory-section { margin:0; }
    .inventory-details-grid .inventory-section:last-child { grid-column:1 / -1; }
    .inventory-board-metrics > div:first-child { border-top:2px solid var(--workspace-gold); }
    @media(max-width:720px) {
      .inventory-card [data-inventory-form=search] { grid-template-columns:repeat(2,minmax(0,1fr)); }
      .inventory-card [data-inventory-form=search] .field { grid-column:1/-1; }
      .inventory-details-grid { grid-template-columns:minmax(0,1fr); }
      .inventory-card .inventory-desktop-actions { display:none; }
      .inventory-board-card dl { grid-template-columns:repeat(3,minmax(0,1fr)); }
      .inventory-card .inventory-vehicle-info th,.inventory-card .inventory-vehicle-info td { padding:.45rem .5rem; }
      .inventory-mobile-actions { bottom:env(safe-area-inset-bottom,0px); }
      body:has(.mobilebar) .inventory-mobile-actions { bottom:var(--inventory-nav-offset, calc(55px + max(7px, env(safe-area-inset-bottom)))); }
    }
    .inventory-audit { margin: 12px 0; padding: 12px; border: 1px solid var(--line); border-radius: 10px; overflow-wrap: anywhere; }
    .inventory-audit input, .inventory-audit button { max-width: 100%; min-width: 0; min-height: 44px; font-size: 16px; }
    .inventory-scan-columns{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:16px}
    .inventory-scan-columns label{display:block;margin:6px 0}
    .inventory-scan-columns label input:not([type=checkbox]),.inventory-scan-columns img{width:100%}
    .inventory-scan-pdf .inventory-pdf-pages{overflow:auto}
    .inventory-scan-pdf label input[type=range]{width:min(100%,220px)}
    .inventory-scan-columns .scan-needs-review{border-inline-start:3px solid #b66515;background:#fff7e9;padding:.35rem .55rem;border-radius:5px}
    .inventory-scan-columns .scan-needs-review strong{color:#8f4407}
    .inventory-scan-columns figure{margin:0 0 10px;overflow-wrap:anywhere}
    @media(max-width:720px){.inventory-scan-columns{grid-template-columns:minmax(0,1fr)}}
    .inventory-audit summary { cursor: pointer; padding: 6px 0; }
    .inventory-card [data-money]{text-align:right}
    .inventory-register-actions{display:grid;gap:10px;width:100%;margin-bottom:12px}
    .inventory-scan-hero{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;min-height:68px;padding:12px 16px;border:1px solid #233954;border-radius:12px;background:#12243d;color:#fff;font:inherit;font-size:1.1rem;font-weight:700;cursor:pointer}
    .inventory-scan-hero svg{color:#e6c77e;flex-shrink:0}
    .inventory-scan-hero[hidden]{display:none}
    .inventory-scan-hero:focus-visible{outline:3px solid #b4832c;outline-offset:3px}
    .inventory-scan-hero:disabled{opacity:.75;cursor:wait}
    @media(max-width:600px){.inventory-card [data-inventory-form="vehicle"] input,.inventory-card [data-inventory-form="vehicle"] select{font-size:16px;min-height:44px}.inventory-card .inventory-actions .btn{min-height:44px}}
    </style><div class="card inventory-card"><h2>${boards ? '위드카 전체차량현황판' : '위드카 보유차량별자료'}</h2>
    ${boards ? '' : '<div data-inventory-registration></div>'}
    ${boards ? '' : `<details class="inventory-search-panel" data-vehicle-search-panel open><summary>다른 차량 검색</summary><form class="form" data-inventory-form="search">${field('순서번호 또는 차량번호 검색', '<input name="plate" maxlength="14" placeholder="1~70 또는 차량번호 전체">')}${submit('검색')}${button('차량번호로 과표 조회', 'data-tax-search')}</form><div data-tax-search-result aria-live="polite"></div></details>`}
    <p role="status" aria-live="polite"></p><div class="inventory-actions" data-inventory-list></div><div data-inventory-detail class="inventory-detail-page"></div></div>
    <dialog class="inventory-preview"><h3></h3><div class="inventory-actions"><button type="button" class="btn outline" data-close-preview>닫기</button>
    <div class="inventory-actions" data-preview-download></div></div><label>미리보기 확대 <input aria-label="미리보기 확대" data-preview-zoom type="range" min="100" max="300" value="100"></label>
    <div data-preview></div></dialog>`;
  host.addEventListener('submit', event => {
    event.preventDefault();
    event.stopPropagation();
    run(() => handleForm(event.target), event.submitter);
  });
  function updateVehicleCalculation(form) {
    const calc = form.querySelector('[data-office-calc]');
    const transfer = form.elements.namedItem('transfer_fee_won');
    const total = form.querySelector('[data-inventory-cost-total]');
    const status = form.querySelector('[data-inventory-transfer-status]');
    try {
      const quote = officeTransfer(calc);
      refreshOfficeCalculator(calc, quote);
      if (officeReady) transfer.value = moneyInputValue(quote.transfer);
      const costs = readVehicleCosts(new FormData(form));
      total.value = vehicleCostDisplay(costs);
      if (status) status.textContent = quote.preserve ? '기존 저장 이전비 유지. 재계산하려면 차량 구분을 선택하세요.' :
        transferInputStatus(quote,costs.warranty_insurance_won);
    } catch {
      refreshOfficeCalculator(calc);
      if (officeReady) transfer.value = '';
      total.value = '금액 확인 필요';
      if (status) status.textContent = '입력한 금액을 원 단위 정수로 확인하세요. 확정 이전비에는 매도비 440,000원이 포함돼야 합니다.';
    }
  }
  function onVehicleInput(event) {
    const form = event.target.form;
    if (form?.dataset.inventoryForm !== 'vehicle') return;
    if (event.target.matches('[data-money]')) {
      const raw = amountText(event.target.value);
      if (/^\d{1,10}$/.test(raw)) event.target.value = moneyInputValue(raw);
    }
    updateVehicleCalculation(form);
  }
  host.addEventListener('change', onVehicleInput);
  host.addEventListener('input', event => {
    onVehicleInput(event);
    if (event.target.matches('[data-board-search]')) filterBoard();
    if (event.target.matches('[data-live-search]')) filterLiveBoard();
  });
  host.addEventListener('change',event=>{if(event.target.matches('[data-live-status]')) filterLiveBoard();});
  function filterLiveBoard() {
    const query=normalizePlate(host.querySelector('[data-live-search]')?.value).toLocaleLowerCase('ko-KR');
    const status=host.querySelector('[data-live-status]')?.value;
    let count=0;
    for (const card of host.querySelectorAll('[data-live-card]')) {
      card.hidden=Boolean((query && !normalizePlate(card.dataset.search).toLocaleLowerCase('ko-KR').includes(query)) || (status && card.dataset.status!==status));
      if (!card.hidden) count++;
    }
    host.querySelector('[data-live-results]').textContent=count ? '표시 '+count+'대' : '조건에 맞는 차량이 없습니다.';
  }
  function filterBoard() {
    const query = normalizePlate(host.querySelector('[data-board-search]')?.value);
    const number = /^\d{1,2}$/.test(query) ? String(Number(query)) : null;
    let found = false;
    host.querySelectorAll('[data-board-plate]').forEach(row => {
      row.hidden = (!!query && (number == null ? row.dataset.boardPlate !== query : row.dataset.boardSequence !== number)) ||
        Boolean(boardModel && !matchesModel(row.dataset.boardModel, boardModel));
      if (!row.hidden) found = true;
    });
    host.querySelector('[data-board-empty]').hidden = found;
  }
  host.addEventListener('click', event => {
    const control = event.target.closest('button');
    if (!control) return;
    const { dataset } = control;
    if (dataset.mobileSave !== undefined && admin) {
      const edit=host.querySelector('[data-edit-vehicle]');
      if (edit) { edit.open=true; edit.querySelector('form')?.requestSubmit(); }
      return;
    }
    if (dataset.mobileAttach !== undefined) {
      const target=host.querySelector('[data-inventory-attachments]');
      target?.scrollIntoView({block:'start'});
      target?.focus({preventScroll:true});
      return;
    }
    if (dataset.openLiveBoard !== undefined) { document.querySelector('[data-go="inventory-boards"]')?.click(); return; }
    if (dataset.editVehicleButton !== undefined && admin) { const node=host.querySelector('[data-edit-vehicle]'); if(node){node.open=true;node.scrollIntoView({block:'start'});} return; }
    if (dataset.taxFormLookup !== undefined || dataset.taxSearch !== undefined) {
      const form = control.closest('form');
      const output = dataset.taxFormLookup !== undefined ? form.querySelector('[data-tax-form-result]') : host.querySelector('[data-tax-search-result]');
      return run(async () => {
        output.textContent = '';
        const plate = normalizePlate(form.elements.namedItem('plate')?.value);
        if (!validPlate(plate)) { output.textContent = '차량번호 전체를 입력하세요. 예: 152무6318'; return; }
        const q = table('vehicles').select('*').eq('plate',plate);
        if (archiveSupported) q.is('deleted_at',null);
        const row = await get(q.maybeSingle());
        if (!row || row.deleted_at || row.taxable_base_won == null) {
          output.textContent = '저장된 과표가 없습니다. 공식 시가표준액을 확인 후 직접 입력하세요. 자동 추정하지 않습니다.';
          return;
        }
        output.textContent = row.plate+' · '+row.model+' · 저장 과표 '+won(row.taxable_base_won)+' (공식 실시간 조회 아님. 적용 전 기준연도 확인 필요)';
        if (dataset.taxFormLookup !== undefined && admin && extrasReady) {
          const input = form.elements.namedItem('taxable_base_won');
          if (input && !input.disabled && normalizePlate(form.elements.namedItem('plate').value)===plate) {
            if (input.value && Number(amountText(input.value))!==Number(row.taxable_base_won) && !confirm('현재 입력한 과표를 기존 저장값으로 바꾸시겠습니까?')) return;
            input.value = row.taxable_base_won;
            updateVehicleCalculation(form);
            output.textContent += ' · 입력칸에 반영됨 (저장 전)';
          }
        }
      },control);
    }
    if (dataset.newVehicleButton !== undefined && admin) {
      const form = host.querySelector('[data-new-vehicle]');
      if (form) { form.open = true; form.scrollIntoView({block:'start'}); form.querySelector('[name=sequence_number]')?.focus(); }
      return;
    }
    if (dataset.boardHistory !== undefined && boards) { liveBoardMode = false; return run(refresh,control); }
    if (dataset.inventoryAuditExport !== undefined) {
      if (!admin || !boards || !liveBoardMode || !auditReady) return;
      const vehicles = liveBoardRows.map(({ plate, status, sequence_number }) => ({
        plate: plate ?? null, status, sequence_number: sequence_number ?? null
      }));
      const exportData = { asOf: auditDate, total: vehicles.length, vehicles };
      const url = URL.createObjectURL(new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'withcar-inventory-' + auditDate + '.json';
      host.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return;
    }
    if (dataset.boardLive !== undefined && boards) { liveBoardMode = true; return run(refresh,control); }
    if (dataset.printLiveBoard !== undefined && boards && liveBoardReady && !active) {
      if (!auditReady) {
        host.querySelector('[role=status]').textContent='전체 보유차량 조회를 확인한 뒤 출력하세요.';
        return;
      }
      const nums = liveBoardRows.map(r=>Number(r.sequence_number));
      if (nums.some(n=>!Number.isInteger(n)||n<1||n>70)||new Set(nums).size!==nums.length) {
        host.querySelector('[role=status]').textContent='번호 미지정 또는 중복 차량을 수정한 뒤 출력하세요.';
        return;
      }
      const selected = ['wide','tall'].includes(dataset.printLiveBoard) ? dataset.printLiveBoard : 'all';
      if (usesMobileBoardPreview()) return showMobileBoardPreview(liveBoardMarkup(liveBoardRows),selected,today());
      const popup=window.open('','_blank','width=1050,height=850');
      if(!popup){host.querySelector('[role=status]').textContent='팝업 차단을 해제하세요.';return;}
      popup.opener=null;
      popup.document.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>위드카 차량현황표</title><style>@page wide{size:A4 landscape;margin:6mm}@page tall{size:A4 portrait;margin:6mm}body{font-family:Arial,"Malgun Gothic",sans-serif;color:#182733}h2{text-align:center;font-size:20px;color:#111;margin:0 0 2mm}p{font-size:12px;text-align:center;margin:0 0 2mm}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #555;padding:1px;font-size:12px;line-height:1.1;text-align:center;overflow-wrap:anywhere;height:8.2mm;box-sizing:border-box}th{background:#eee;color:#111;font-weight:800}td:nth-child(8n+2),td:nth-child(8n+7){text-align:left;padding-inline:1.2mm}.slot-number{font-weight:800;background:#f3f3f3;font-size:14px}.wide th:nth-child(8n+1){width:3%}.wide th:nth-child(8n+2){width:12%}.wide th:nth-child(8n+3){width:3.5%}.wide th:nth-child(8n+4){width:5%}.wide th:nth-child(8n+5){width:3.5%}.wide th:nth-child(8n+6),.wide th:nth-child(8n+8){width:8%}.wide th:nth-child(8n+7){width:7%}td:nth-child(8n+6){font-weight:bold;color:#111}.wide{page:wide}.wide:not(:last-child){break-after:page}.tall{page:tall}.tall th:nth-child(1),.tall th:nth-child(3){width:7%}.tall th:nth-child(2){width:23%}.tall th:nth-child(4),.tall th:nth-child(7){width:12%}.tall th:nth-child(5){width:8%}.tall th:nth-child(6){width:17%}.tall th:nth-child(8){width:14%}.tall th,.tall td{height:8.3mm;font-size:13px}.tall .slot-number{font-size:15px}tr{break-inside:avoid}@media print{button{display:none}body{margin:0}}</style></head><body><button id="print">인쇄 / PDF 저장</button>'+liveBoardMarkup(liveBoardRows)+'</body></html>');
      popup.document.close();if(selected!=='all') popup.document.querySelectorAll('.live-board-sheet').forEach(section=>{if(!section.classList.contains(selected))section.remove();});popup.document.getElementById('print').addEventListener('click',()=>popup.print());return;
    }
    if (dataset.printVehicle !== undefined && printableRow && !active) {
      const row = printableRow;
      const popup = window.open('', '_blank', 'width=850,height=1000');
      if (!popup) { host.querySelector('[role=status]').textContent = '팝업 차단을 해제하고 다시 출력하세요.'; return; }
      popup.opener = null;
      popup.document.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>위드카 차량정보표</title><style>@page{size:A4 portrait;margin:15mm}body{font-family:Arial,"Malgun Gothic",sans-serif;color:#111;margin:24px}h1{font-size:27px;text-align:center;margin:0 0 4mm;padding-bottom:2mm;border-bottom:2px solid #b28a43;color:#12243b}.identity td{font-size:23px;font-weight:800;color:#12243b}table{border-collapse:collapse;width:100%;font-size:16px;table-layout:fixed}th,td{border:1.5px solid #333;padding:2.2mm 3mm;text-align:center;overflow-wrap:anywhere;line-height:1.25}th{width:38%;background:#f2f2f2}small{display:block;font-size:12px;margin-top:1mm}.total{font-weight:bold;background:#f2f2f2}tr{break-inside:avoid}button{padding:12px 24px;margin-top:20px}@media print{body{margin:0}button{display:none}}</style></head><body><h1>WITHCAR · 차량정보표</h1>'+printableVehicleInfo(row)+'<p>출력일: '+escape(today())+' · 저장된 차량 정보 기준</p><button type="button" id="print">인쇄 / PDF 저장</button></body></html>');
      popup.document.close();
      popup.document.getElementById('print').addEventListener('click',()=>popup.print());
      return;
    }
    if (dataset.closePreview !== undefined) return host.querySelector('dialog').close();
    if (dataset.inventoryOpen) {
      location.hash = 'inventory-vehicle=' + encodeURIComponent(dataset.inventoryOpen);
      document.querySelector('[data-go="inventory-vehicles"]')?.click();
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    run(async () => {
      if (dataset.file) return showFile(control);
      if (dataset.boardPreview !== undefined) return showBoard();
      if (dataset.vehicle !== undefined) { current = dataset.vehicle; sequenceSearch = null; return refresh(); }
      if (dataset.week) { selectedWeek = dataset.week; return refresh(); }
      if (!admin) return;
      if (dataset.deleteVehicle !== undefined && confirm('이 차량을 목록에서 숨기시겠습니까? 첨부 원본은 보관됩니다.')) {
        await get(table('vehicles').update({ deleted_at: new Date().toISOString() }).eq('plate', current).is('deleted_at', null).select('plate').single());
        current = '';
        sequenceSearch = null;
        return refresh();
      }
      if (dataset.deleteFile && confirm('이 파일을 목록에서 숨기시겠습니까? 원본은 보관됩니다.')) {
        await get(table('documents').update({ deleted_at: new Date().toISOString() }).eq('object_path', dataset.deleteFile).is('deleted_at', null).select('object_path').single());
        return refresh();
      }
      if (dataset.deleteBoard !== undefined && confirm('이 주의 현황판을 열람 목록에서 숨기시겠습니까?')) {
        await get(table('boards').update({ deleted_at: new Date().toISOString() }).eq('week_start', selectedWeek).is('deleted_at', null).select('week_start').single());
        return refresh();
      }
      if (dataset.copyBoard !== undefined) {
        const copied = await get(supa.rpc('withcar_copy_inventory_board_numbers', { target_week: selectedWeek }));
        notify(copied ? copied + '대의 순서번호를 가져왔습니다. 이번 주 원본과 대조하세요.' : '이전 현황판에 지정된 순서번호가 없습니다.');
        return refresh();
      }
      if (dataset.unlink && confirm('이 현황판에서 차량 연결을 해제하시겠습니까?')) {
        await get(table('links').delete().eq('week_start', selectedWeek).eq('plate', dataset.unlink));
        return refresh();
      }
    }, control);
  });
  run(async () => {
    const { data, error } = await supa.rpc('withcar_can_edit_inventory');
    if (error && error.code !== 'PGRST202') throw new Error(error.message);
    archiveSupported = !error;
    admin = data === true;
    await refresh();
  });
}
