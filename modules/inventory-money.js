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
