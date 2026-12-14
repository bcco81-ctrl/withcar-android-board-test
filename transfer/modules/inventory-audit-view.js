
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function inventoryAuditPanel(result, snapshot, sheet, inventoryDate) {
  const plate = row => escape(row.plate || '차량번호 없음');
  const kuRow = row => row.row + '행 · ' + plate(row);
  const issue = (label, rows, describe) => rows.length
    ? '<details open><summary>' + label + ' · ' + rows.length + '건</summary><ul>' +
      rows.map(row => '<li>' + describe(row) + '</li>').join('') + '</ul></details>' : '';
  const inventory =
    issue('차량번호 오류', result.invalidInventoryPlates, plate) +
    issue('차량번호 중복', result.duplicateInventoryPlates, rows => plate(rows[0]) + ' · ' + rows.length + '행') +
    issue('관리번호 미지정', result.missingSequences, plate) +
    issue('관리번호 범위 오류', result.invalidSequences, row => plate(row) + ' · ' + escape(row.sequence)) +
    issue('관리번호 중복', result.duplicateSequences, ([sequence, rows]) => sequence + '번 · ' + rows.map(plate).join(', '));
  const dateMismatch = inventoryDate && snapshot !== inventoryDate;
  const ku = snapshot ?
    '<p>KU 기준일 ' + escape(snapshot) + ' · ' + escape(sheet) + ' · KU ' + result.kuRows + '행 · 번호판 1:1 일치 ' + result.matched + '대</p>' +
    (dateMismatch ? '<p class="hint">현황판 기준일 ' + escape(inventoryDate) + '과 KU 기준일이 다릅니다. 양쪽에만 있는 차량은 기준일 차이 검토 대상으로 표시합니다.</p>' : '') +
    '<p class="hint">차량번호가 같은 후보입니다. 실제 차량은 차대번호로 확인하세요.</p>' +
    (issue(dateMismatch ? 'KU에만 있음 · 기준일 차이 검토' : 'KU에만 있는 차량 후보', result.kuOnly, kuRow) +
     issue(dateMismatch ? '위드카에만 있음 · 기준일 차이 검토' : '위드카에만 있는 차량 후보', result.inventoryOnly, plate) +
     issue('KU 차량번호 오류', result.invalidKuPlates, kuRow) +
     issue('KU 차량번호 중복', result.duplicateKuPlates, rows => rows.map(kuRow).join(', ')) ||
     '<p>KU 대조에서 추가 확인 항목이 없습니다.</p>') : '';
  return '<h4>위드카 보유차량 검사 · ' + result.inventoryRows + '행</h4>' + (inventory || '<p>차량번호와 관리번호에서 확인할 항목이 없습니다.</p>') + ku;
}

export const inventoryAuditMarkup = `<section class="inventory-audit">
  <h3>보유차량 검사 및 KU 대조</h3>
  <p class="hint">판매중·계약중 차량을 검사합니다. 선택한 재고 파일은 이 기기에서만 읽습니다.</p>
  <button type="button" class="btn outline" data-inventory-audit-export>대조용 현황판 내려받기</button>
  <form class="form" data-inventory-form="audit">
    <label class="field">KU 재고 파일 <input type="file" name="workbook" accept=".xls,.xlsx,.xlsb,.csv" required></label>
    <label class="field">KU 재고 기준일 <input type="date" name="snapshot" required></label>
    <label class="field">재고 시트 이름 (시트가 여러 개일 때) <input type="text" name="sheet" maxlength="160"></label>
    <button class="btn primary" type="submit">KU 재고 대조</button>
    <p data-audit-status role="status"></p>
  </form>
  <div data-inventory-audit-result aria-live="polite"></div>
</section>`;
