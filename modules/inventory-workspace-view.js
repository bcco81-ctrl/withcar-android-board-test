import { auditInventory, normalizePlate, readSequence } from './inventory-audit.js';

const e=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const value=v=>v==null || v===''?'—':v;
const km=v=>v==null?'—':Number(v).toLocaleString('ko-KR')+' km';
const pairs=(items)=>items.map(([label,data])=>'<div><dt>'+label+'</dt><dd>'+e(value(data))+'</dd></div>').join('');
const numberLabel=n=>n==null?'미지정':e(n)+'번';

export function inventoryStatus(status) {
  const styles={'판매중':'sale','계약중':'contract','판매완료':'complete','보관':'archive'};
  return '<span class="inventory-status '+(styles[status]??'archive')+'">'+e(status)+'</span>';
}

export function inventoryVehicleSummary(row) {
  return '<header class="inventory-summary"><div class="inventory-summary-main"><div class="inventory-number"><small>관리번호</small><strong>'+numberLabel(row.sequence_number)+'</strong></div><div><h3>'+e(row.model)+'</h3><p>'+e(row.plate)+' '+inventoryStatus(row.status)+'</p></div></div><dl>'+pairs([['담당자',row.manager],['매입/위탁',row.acquisition_type]])+'</dl></header>';
}

export function inventoryBoardWorkspace(active, archived, {asOf, complete, archivedCount}) {
  const audit=auditInventory(active);
  const issues=audit.missingSequences.length+audit.invalidSequences.length+audit.duplicateSequences.reduce((n,[,rows])=>n+rows.length,0);
  const duplicateNumbers=new Set(audit.duplicateSequences.map(([n])=>n));
  const activeWithStatus=status=>active.filter(row=>row.status===status).length;
  const info=[
    [archivedCount==null?'전체 활성 차량':'전체 차량',complete?active.length+(archivedCount??0):null],
    ['판매중',complete?activeWithStatus('판매중'):null],
    ['계약중',complete?activeWithStatus('계약중'):null],
    ['보관',archivedCount],
    ['관리번호 오류',complete?issues:null]
  ];
  const filters='<div class="inventory-board-filters"><label>차량명·차량번호·담당자 검색<input type="search" data-live-search placeholder="차량명, 차량번호, 담당자"></label><label>판매상태<select data-live-status><option value="">전체</option><option>판매중</option><option>계약중</option>'+(archivedCount!=null?'<option>보관</option>':'')+'</select></label></div>';
  const cards=[...active,...archived].map(row=>{
    const status=row.deleted_at?'보관':row.status;
    let number;
    try {number=readSequence(row.sequence_number);} catch {}
    const warning=status!=='보관' && (number==null || duplicateNumbers.has(number));
    const key=[row.model,normalizePlate(row.plate),row.manager].filter(Boolean).join(' ');
    const plate=status==='보관'?e(row.plate):'<button type="button" class="btn outline" data-inventory-open="'+e(row.plate)+'">'+e(row.plate)+'</button>';
    return '<article class="inventory-board-card" data-live-card data-status="'+e(status)+'" data-search="'+e(key)+'"><div class="inventory-board-card-top"><span class="inventory-number"><small>관리번호</small><strong>'+numberLabel(row.sequence_number)+'</strong></span>'+inventoryStatus(status)+'</div><h3>'+e(row.model)+'</h3><div>'+plate+'</div><dl>'+pairs([['연식',row.model_year],['주행거리',km(row.mileage_km)],['담당자',row.manager],['색상',row.color],['입고일',row.stock_in_date??row.arrival_date]])+'</dl>'+(warning?'<p class="inventory-card-warning">관리번호 확인 필요</p>':'')+'</article>';
  }).join('');
  return '<section><h3>최신 보유차량</h3><p class="hint">기준일 '+e(asOf)+'</p><dl class="inventory-board-metrics">'+pairs(info)+'</dl>'+(!complete?'<p role="note">전체 차량을 불러오지 못했습니다.</p>':'')+(archivedCount==null?'<p class="hint">보관 건수는 조회 권한과 저장소 지원 여부에 따라 표시됩니다.</p>':archivedCount>archived.length?'<p class="hint">보관 차량 '+archived.length+'대를 표시합니다. 전체 보관 건수는 '+archivedCount+'대입니다.</p>':'')+filters+'<p data-live-results class="hint" aria-live="polite"></p><div class="inventory-board-cards">'+cards+'</div></section>';
}
