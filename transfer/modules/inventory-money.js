export const amountLimit = 2147483647;
export const amountText = value => String(value ?? '').trim().replaceAll(',', '');
export const documentFee = kind => kind === 'normal' ? 440000 : kind === 'small' ? 330000 : null;
export const won = value => value == null ? '—' : Number(value).toLocaleString('ko-KR') + '원';

export function combinedTransfer(confirmed, kind) {
  const raw = amountText(confirmed);
  const fee = documentFee(kind);
  if (!/^\d+$/.test(raw) || fee == null || Number(raw) + fee > amountLimit) return null;
  return Number(raw) + fee;
}

export function readAmount(value) {
  const raw = amountText(value);
  if (!raw) return null;
  if (!/^\d+$/.test(raw) || Number(raw) > amountLimit) {
    throw Error('비용은 0~2,147,483,647원 사이의 정수로 입력하세요.');
  }
  return Number(raw);
}

export const fixedDocumentFee = 440000;
export const transferVehicleClasses = { normal:'일반차량', truck:'화물차', light:'경차' };
export const transferEstimateNotice = '사내 견적입니다. 경차 감면 요건과 예외, 차량별 실제 세율은 등록 전에 확인하세요.';

export function estimateTransfer({ receipt, taxable, kind, confirmed }) {
  const cash = readAmount(receipt);
  const assessment = readAmount(taxable);
  const override = readAmount(confirmed);
  if (override != null && override < fixedDocumentFee) {
    throw Error('확정 이전비는 매도비 440,000원을 포함해 입력하세요.');
  }
  const supply = cash == null ? null : cash * 10 / 11;
  const basis = supply == null || assessment == null ? null : Math.max(supply, assessment);
  const source = basis == null ? null : supply === assessment ? '공급가액과 과표 동일' :
    supply > assessment ? '공급가액 적용' : '과표 적용';
  const rates = { normal:7, truck:5, light:0 };
  const tax = basis == null || !Object.hasOwn(rates, kind) ? null :
    Math.round(Math.max(cash * 10, assessment * 11) * rates[kind] / 1100);
  const transfer = override ?? (tax == null ? null : tax + fixedDocumentFee);
  const missing = [];
  if (cash == null) missing.push('현금영수증(부가세 포함)');
  if (assessment == null) missing.push('과표');
  if (!Object.hasOwn(rates, kind)) missing.push('차량 구분');
  return { supply, basis, source, tax, transfer, net:transfer == null ? null : transfer - fixedDocumentFee, missing };
}

export function transferBasisLabel(quote) {
  return quote.source ? quote.source + ' · ' + won(Math.round(quote.basis)) : '—';
}

export function transferInputStatus(quote, insurance) {
  if (quote.transfer == null && quote.missing.length) return '이전비 계산에 필요한 항목: ' + quote.missing.join(', ');
  if (insurance == null) return '합계 계산에 필요한 항목: 보증보험료';
  return '';
}
