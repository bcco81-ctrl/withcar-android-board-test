import { reviewPerformanceBatch, canStagePerformanceReview, addFourCalendarMonths } from './performance-scan-review.js';
import { normalizePlate, readSequence, validPlate } from './inventory-audit.js';
import { createInventoryPdfPreview } from './inventory-pdf-preview.js';
import { estimateTransfer, fixedDocumentFee, readAmount, transferBasisLabel, transferInputStatus, transferEstimateNotice, transferVehicleClasses, won } from './inventory-money.js';

const labels = {
  plate:'차량번호', vin:'차대번호', model:'차량명', color:'색상', modelYear:'연식', firstRegisteredOn:'최초등록일', mileageKm:'주행거리',
  inspectionDate:'자동차검사일', warrantyInsuranceWon:'보증보험료', inspectionPeriod:'검사 유효기간', transmission:'변속기', fuel:'사용연료',
  engineType:'원동기 형식', inspectionOn:'성능점검일', reportNumber:'기록부 번호',
  inspectionCompany:'성능점검업체', accident:'사고 이력', minorRepair:'단순수리',
  exteriorRepair:'외판 수리', structuralRepair:'주요 골격 수리', otherCondition:'기타 상태'
};
const stagedFields = ['model','modelYear','firstRegisteredOn','mileageKm','inspectionPeriod','inspectionDate','inspectionOn','warrantyInsuranceWon','color'];
const primaryFields = ['plate','vin','model','color','modelYear','firstRegisteredOn','mileageKm','inspectionPeriod','inspectionOn'];
const moneyFields = {
  warrantyInsuranceWon:'보증보험료 (원)', transferOverrideWon:'실제 확정 이전비 (매도비 포함, 원)',
  cashReceiptWon:'현금영수증 (부가세 포함, 원)', taxableBaseWon:'과표 (원)', askingPriceWon:'제시가 (원)'
};
const create = (tag, value) => {
  const element=document.createElement(tag);
  if (value!==undefined) element.textContent=String(value);
  return element;
};
const display = value => value===true ? '있음' : value===false ? '없음' : String(value??'');
const reviewMessages = {
  PAGE_IDENTITY_UNCONFIRMED:'같은 차량의 서류인지 확인할 수 없는 페이지가 있습니다.',
  EXISTING_IDENTITY_REVIEW:'이미 등록된 차량과 차량번호 또는 차대번호가 일치합니다.',
  VIN_CONFIRMATION_REQUIRED:'원본에서 차대번호 17자리를 확인하세요.',
  REGISTRATION_IDENTITY_CONFLICT:'등록증과 성능기록부의 차량번호 또는 차대번호가 다릅니다.',
  REGISTRATION_WITHOUT_MATCH:'등록증과 일치하는 성능기록부를 확인할 수 없습니다.',
  REPEATED_OR_CONFLICTING_PERFORMANCE_REPORT:'같은 차량의 기록부가 여러 건이거나 기록부 번호가 다릅니다.',
  BATCH_IDENTITY_CONFLICT:'선택한 서류에서 차량번호 또는 차대번호가 서로 충돌합니다.',
  DOCUMENT_VALUE_MISMATCH:'서류에 적힌 값이 서로 다릅니다.',
  MULTIPLE_DOCUMENT_KINDS:'한 페이지에서 두 종류의 서류가 감지됐습니다.',
  CONFLICT:'서로 다른 값이 인식됐습니다.',
  OCR_CONFLICT:'서로 다른 값이 인식됐습니다.',
  OCR_INVALID_FIELD:'인식값을 원본에서 확인하세요.',
  UNREADABLE:'인식값을 원본에서 확인하세요.'
};
const reviewMessage = (code,label) => [label,reviewMessages[code]??'원본 서류를 확인하세요.'].filter(Boolean).join(' · ');

function reviewInput(key,label,value,highlight=true) {
  const wrapper=create('label',label+' ');
  const flag=create('strong','확인 필요');
  const input=create('input');
  input.name=key;
  input.value=display(value);
  wrapper.append(flag,input);
  const refresh=()=>{
    flag.hidden=!highlight || !!input.value.trim();
    wrapper.classList.toggle('scan-needs-review',!flag.hidden);
  };
  input.addEventListener('input',refresh);
  refresh();
  return {wrapper,input};
}

function amountReview(review) {
  const section=create('fieldset');
  section.append(create('legend','금액 정보'));
  const inputs={};
  for (const [key,label] of Object.entries(moneyFields)) {
    const {wrapper,input}=reviewInput(key,label,review.values[key],
      key==='warrantyInsuranceWon');
    input.inputMode='numeric';
    inputs[key]=input;
    section.append(wrapper);
  }
  const feeLabel=create('label','차량 구분 ');
  const fee=create('select');
  fee.name='transferVehicleKind';
  for (const [value,label] of Object.entries(transferVehicleClasses)) fee.add(new Option(label,value));
  feeLabel.append(fee);
  const transfer=create('output');
  const total=create('output');
  const transferLabel=create('p','이전비(매도비 포함) ');
  transferLabel.append(transfer);
  const totalLabel=create('p','합계 ');
  totalLabel.append(total);
  const supply=create('output'), basis=create('output'), tax=create('output');
  const progress=create('p');
  progress.setAttribute('role','status');
  const supplyLabel=create('p','공급가액 '), basisLabel=create('p','취득세 기준 '), taxLabel=create('p','견적 취득세 ');
  supplyLabel.append(supply); basisLabel.append(basis); taxLabel.append(tax);
  section.append(feeLabel,supplyLabel,basisLabel,taxLabel,create('p','매도비 '+won(fixedDocumentFee)),transferLabel,totalLabel,progress,create('p',transferEstimateNotice));
  const refresh=()=>{
    try {
      const quote=estimateTransfer({receipt:inputs.cashReceiptWon.value,taxable:inputs.taxableBaseWon.value,
        confirmed:inputs.transferOverrideWon.value,kind:fee.value});
      supply.value=won(quote.supply==null ? null : Math.round(quote.supply));
      basis.value=transferBasisLabel(quote);
      tax.value=won(quote.tax);
      transfer.value=won(quote.transfer);
      const insurance=readAmount(inputs.warrantyInsuranceWon.value);
      total.value=quote.transfer==null || insurance==null ? '합계 미확정' : won(quote.transfer+insurance);
      progress.textContent=transferInputStatus(quote,insurance);
    } catch {
      for (const output of [supply,basis,tax,transfer]) output.value='—';
      total.value='금액 확인 필요';
      progress.textContent='입력한 금액을 원 단위 정수로 확인하세요. 확정 이전비에는 매도비 440,000원이 포함돼야 합니다.';
    }
  };
  section.addEventListener('input',refresh);
  section.addEventListener('change',refresh);
  refresh();
  return section;
}

export function mountPerformanceRegistration(panel, { adapter, onSaved, onExisting, scannerButton }) {
  const recognition = panel.querySelector('[data-scan-recognize]');
  const source = panel.querySelector('[data-scan-source]');
  const previews = panel.querySelector('[data-scan-previews]');
  const result = panel.querySelector('[data-scan-result]');
  const status = panel.querySelector('[data-scan-status]');
  const form = panel.querySelector('form');
  const confirm = form.elements.namedItem('confirmed');
  const save = form.querySelector('button');
  let snapshot, urls=[];
  const pdfPreviews=[];
  let busy=false;
  let captureOpening=false;
  let queueTimer;
  const queue=panel.querySelector('[data-capture-queue]');
  function clear() {
    for (const preview of pdfPreviews.splice(0)) preview.destroy();
    for (const url of urls) URL.revokeObjectURL(url);
    urls=[];
    previews.replaceChildren();
    result.replaceChildren();
    snapshot=undefined;
    confirm.checked=false;
    save.disabled=true;
  }
  const observer=new MutationObserver(()=>{
    if (panel.isConnected) return;
    clear();
    clearInterval(queueTimer);
    observer.disconnect();
  });
  observer.observe(panel.closest('#app') || panel.parentNode,{childList:true,subtree:true});
  panel.addEventListener('toggle',()=>{if(!panel.open && !busy) clear();});
  source.addEventListener('change',()=>{ clear(); status.textContent=''; });

  if (!adapter) {
    status.textContent='이 환경에는 로컬 스캔 연결이 구성되어 있지 않습니다.';
    source.disabled=true;
    recognition.disabled=true;
    return;
  }

  if (adapter.localScanner && scannerButton) scannerButton.addEventListener('click',async()=>{
    if (busy || snapshot || source.files.length || scannerButton.disabled) return;
    panel.open=true;
    scannerButton.disabled=true;
    status.textContent='스캐너 연결 중';
    try {
      await adapter.localScanner.launch();
      status.textContent='Canon 작업 1번으로 양면 스캔 중 · PDF를 기다리고 있습니다.';
      const until=Date.now()+10*60000;
      while (panel.isConnected && panel.open && !snapshot && !source.files.length && Date.now()<until) {
        const {file,waiting}=await adapter.localScanner.next();
        if (!panel.isConnected || !panel.open || source.files.length || busy) return;
        if (file) { await recognizeFiles([file],'chrome-loopback'); return; }
        if (waiting) status.textContent='양면 스캔 중 · PDF 저장을 확인하고 있습니다.';
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
      if (panel.isConnected && panel.open && !snapshot && !source.files.length) {
        status.textContent='새 PDF가 감지되지 않았습니다. 급지대와 Canon 작업 1번을 확인하세요.';
      }
    } catch {
      if (panel.isConnected) status.textContent='로컬 스캔 연결을 확인하세요. 총무 PC에서 Chrome의 로컬 네트워크 접근을 허용해야 합니다.';
    } finally { scannerButton.disabled=false; }
  });

  if (typeof adapter.discardUnlinked==='function') {
    const discard=create('button','미연결 임시 파일 정리');
    discard.type='button';
    discard.className='btn outline';
    form.append(discard);
    discard.addEventListener('click',async()=>{
      if(busy || !snapshot || !window.confirm('이 검토에서 저장되지 않은 임시 업로드만 정리할까요?')) return;
      busy=true;
      try {
        const {removed}=await adapter.discardUnlinked();
        status.textContent=removed?'미연결 임시 파일을 정리했습니다.':'정리할 임시 파일이 없습니다.';
        clear();
      } catch {
        status.textContent='임시 파일 정리를 확인하지 못했습니다. 등록 상태를 확인한 뒤 다시 시도하세요.';
      } finally {busy=false;}
    });
  }

  recognition.addEventListener('click',()=>recognizeFiles([...source.files]));
  async function recognizeFiles(files,captureId) {
    if (busy) return;
    clear();
    status.textContent='';
    if (!files.length || files.length>8 || files.some(file=>
      !/\.(?:pdf|jpe?g|png)$/i.test(file.name) || !file.size ||
      file.size>(/\.pdf$/i.test(file.name)?24:8)*1024*1024)) {
      status.textContent='PDF·JPEG·PNG를 최대 8개 선택하세요.';
      return;
    }
    busy=true;
    recognition.disabled=true;
    source.disabled=true;
    status.textContent='AI 차량정보 인식 중';
    try {
      const { pages, existingVehicles, usedNumbers, registrationPdfs=[] } = await adapter.recognize(files);
      if (!panel.isConnected) return;
      const batch=reviewPerformanceBatch(pages,{ existingVehicles, usedNumbers });
      for (const [index,file] of files.entries()) {
        const figure=create('figure');
        const url=URL.createObjectURL(file);
        urls.push(url);
        figure.append(create('figcaption',file.name));
        previews.append(figure);
        if (/\.pdf$/i.test(file.name)) {
          const download=create('a','원본 PDF 다운로드');
          download.href=url;
          download.download=file.name;
          const registrationPdf=registrationPdfs[index];
          if (registrationPdf) {
            const registered=create('a','앞면부터 보기 · 등록용 PDF 다운로드');
            registered.href=URL.createObjectURL(registrationPdf);
            urls.push(registered.href);
            registered.download=registrationPdf.name;
            figure.append(registered);
          }
          const preview=create('div');
          preview.className='inventory-scan-pdf';
          const zoomLabel=create('label','원본 확대·축소 ');
          const zoom=create('input');
          zoom.type='range'; zoom.min='75'; zoom.max='300'; zoom.step='25'; zoom.value='125';
          zoomLabel.append(zoom);
          figure.append(download,zoomLabel,preview);
          const viewer=createInventoryPdfPreview(preview,registrationPdf??file,(registrationPdf??file).name);
          pdfPreviews.push(viewer);
          void viewer.setZoom(125);
          zoom.addEventListener('input',()=>void viewer.setZoom(zoom.value));
        } else {
          const image=create('img');
          image.alt=file.name;
          image.src=url;
          figure.append(image);
        }
      }
      const flags=[...new Set([...batch.unresolved.map(row=>reviewMessage(row.reason)),...batch.reviews.flatMap(review=>[
        ...review.issues.map(row=>reviewMessage(row.code,labels[row.field])),
        ...review.conflicts.map(row=>reviewMessage(row.code,labels[row.field]))
      ])])];
      const canRegister=canStagePerformanceReview(batch);
      const review=batch.reviews.length===1 ? batch.reviews[0] : null;
      if (!review) {
        status.textContent=flags.join(' ')||'성능기록부의 앞면과 뒷면을 확인하세요.';
        await markCapture(captureId,'error');
        return;
      }
      const identity=create('p','차량번호 '+review.values.plate+' · 차대번호 '+(review.values.vin??'확인 필요'));
      result.append(identity);
      for (const key of primaryFields) {
        const {wrapper,input}=reviewInput(key,labels[key],review.values[key]);
        input.maxLength=key==='vin'?17:key==='color'?80:120;
        if (key==='vin'||key==='model') input.required=true;
        if (key==='color') {
          const picker=create('select');
          const options=['흰색','펄 화이트','검정','회색','은색','빨강','파랑','녹색'];
          picker.setAttribute('aria-label','차량 색상 선택');
          picker.add(new Option('색상 선택',''));
          for (const option of options) picker.add(new Option(option,option));
          picker.add(new Option('직접 입력','custom'));
          picker.value=review.values.color??'';
          input.hidden=true;
          input.placeholder='색상 직접 입력';
          picker.addEventListener('change',()=>{
            input.hidden=picker.value!=='custom';
            input.value=input.hidden?picker.value:'';
            input.dispatchEvent(new Event('input',{bubbles:true}));
            if (!input.hidden) input.focus();
          });
          wrapper.insertBefore(picker,input);
        }
        result.append(wrapper);
      }
      if (!canRegister) {
        status.textContent=flags.join(' ');
        const match=review.existingVehicle??review.existingWithoutVin;
        if (match && files.length===1 && !batch.unresolved.length && onExisting &&
            !review.issues.some(issue=>!issue.field && issue.code!=='EXISTING_IDENTITY_REVIEW') &&
            !review.conflicts.some(item=>['plate','vin'].includes(item.field))) {
          const requiresVin=!review.existingVehicle;
          result.append(create('p',requiresVin
            ? '같은 차량번호가 이미 등록되어 있고 저장된 차대번호가 비어 있습니다. 원본 대조 후 기존 차량의 차대번호를 확인하세요.'
            : '차량번호와 차대번호가 모두 일치합니다. 기존 차량에 원본을 첨부할 수 있습니다.'));
          const link=create('button',requiresVin?'기존 차량의 차대번호 확인':'기존 차량에 원본 첨부 준비');
          link.type='button';
          link.className='btn outline';
          link.addEventListener('click',async()=>{
            link.disabled=true;
            try { await onExisting(match,files[0]); }
            catch { status.textContent='기존 차량의 차량번호와 차대번호를 다시 확인하세요.'; }
            finally { link.disabled=false; }
          });
          result.append(link);
        } else if (review.issues.some(issue=>issue.code==='EXISTING_IDENTITY_REVIEW')) {
          result.append(create('p','차량번호와 차대번호를 원본 및 기존 자료와 대조하세요. 일치가 확인되기 전에는 첨부할 수 없습니다.'));
        }
        await markCapture(captureId,'error');
        return;
      }
      const sequence=create('label','관리번호 (1~70)');
      const input=create('input');
      input.name='sequence';
      input.inputMode='numeric';
      input.value=review.suggestedNumber??'';
      sequence.append(input);
      result.append(sequence);
      result.append(amountReview(review));
      for (const [key,label] of [['stockInDate','입고일'],['manager','담당자']]) {
        const {wrapper,input}=reviewInput(key,label,null,false);
        if (key==='stockInDate') input.type='date';
        else input.maxLength=80;
        result.append(wrapper);
      }
      const due=create('output',review.reinspectionOn??'성능점검일 입력 필요');
      const dueLabel=create('p','성능검사일 (+4개월) ');
      dueLabel.append(due);
      result.append(dueLabel);
      form.elements.namedItem('inspectionOn').addEventListener('input',event=>{
        due.value=addFourCalendarMonths(event.target.value)??'성능점검일 확인 필요';
      });
      snapshot={files,captureId,inspectionDate:review.values.inspectionDate,identity:{plate:review.values.plate,vin:review.values.vin}};
      status.textContent='자동입력 완료 · 원본과 확인 후 저장하세요.';
      save.disabled=false;
    } catch {
      status.textContent='로컬 OCR 또는 검토에 실패했습니다.';
      await markCapture(captureId,'error');
    } finally {
      busy=false;
      recognition.disabled=false;
      source.disabled=false;
    }
  }

  async function markCapture(id, state) {
    if (!id) return;
    try {
      if (id==='chrome-loopback') {
        if (state==='saved') await adapter.localScanner.saved();
      } else await adapter.markCapture(id,state);
    } catch {}
  }

  if (typeof adapter.listCapture==='function' && typeof adapter.openCapture==='function' && typeof adapter.markCapture==='function') {
    queue.hidden=false;
    const title=create('h4','스캔 폴더 수신함');
    const folderStatus=create('p','폴더 확인 중');
    folderStatus.setAttribute('role','status');
    const list=create('ul');
    queue.append(title,folderStatus,list);
    const labels={waiting:'저장 중',invalid:'파일 확인 필요',duplicate:'중복',ready:'검토 대기',error:'인식 오류',saved:'저장 완료'};
    let previous;
    let refreshing=false;
    async function refreshCapture() {
      if (!panel.open || !panel.isConnected || refreshing) return;
      refreshing=true;
      try {
        const rows=await adapter.listCapture();
        if (!panel.isConnected) return;
        folderStatus.textContent=rows.length?'감지 '+rows.length+'건':'감지된 파일이 없습니다.';
        const serialized=JSON.stringify(rows);
        if (serialized===previous) return;
        previous=serialized;
        list.replaceChildren(...rows.map(row=>{
          const item=create('li');
          item.append(create('span',row.name),' · ',create('span',labels[row.status]??'확인 필요'),' ');
          if (row.id && ['ready','error'].includes(row.status)) {
            const start=create('button',row.status==='error'?'다시 인식':'원본 검토');
            start.type='button';
            start.className='btn outline';
            start.addEventListener('click',async()=>{
              if (busy || captureOpening) return;
              captureOpening=true;
              start.disabled=true;
              try {await recognizeFiles([await adapter.openCapture(row.id)],row.id);}
              catch {status.textContent='파일이 바뀌었거나 아직 읽을 수 없습니다. 잠시 뒤 다시 확인하세요.';}
              finally {captureOpening=false;start.disabled=false;await refreshCapture();}
            });
            item.append(start);
          }
          return item;
        }));
      } catch {folderStatus.textContent='스캔 폴더를 확인할 수 없습니다.'; previous=undefined;list.replaceChildren();}
      finally {refreshing=false;}
    }
    panel.addEventListener('toggle',()=>void refreshCapture());
    queueTimer=setInterval(()=>void refreshCapture(),2500);
    void refreshCapture();
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    event.stopPropagation();
    if (!snapshot || busy || !confirm.checked) return;
    const data=new FormData(form);
    const edits=Object.fromEntries(Object.keys(labels).map(key=>[key,String(data.get(key)??'').trim()]));
    let vehicle;
    try {
      const plate=normalizePlate(edits.plate);
      const vin=edits.vin.toUpperCase();
      const year=edits.modelYear;
      const mileage=edits.mileageKm;
      const sequence=readSequence(data.get('sequence'));
      const fee=edits.warrantyInsuranceWon.replaceAll(',','');
      edits.inspectionDate=snapshot.inspectionDate??'';
      const money=Object.fromEntries(Object.keys(moneyFields).map(key=>[key,readAmount(data.get(key))]));
      const {transferOverrideWon,...savedMoney}=money;
      const quote=estimateTransfer({receipt:money.cashReceiptWon,taxable:money.taxableBaseWon,
        confirmed:transferOverrideWon,kind:data.get('transferVehicleKind')});
      const stockInDate=String(data.get('stockInDate')??'');
      const manager=String(data.get('manager')??'').trim();
      if (!validPlate(plate) || !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || !edits.model ||
          (fee && (!/^\d{1,10}$/.test(fee) || Number(fee)>2147483647)) ||
          (edits.inspectionOn && !addFourCalendarMonths(edits.inspectionOn)) || (year && !/^(?:19|20)\d{2}$/.test(year)) ||
          (mileage && !/^\d{1,7}$/.test(mileage))) throw Error('SCAN_INPUT');
      const identityCorrected=plate!==snapshot.identity.plate || vin!==snapshot.identity.vin;
      vehicle={plate,vin,identityCorrected,sequence_number:sequence,reinspectionOn:addFourCalendarMonths(edits.inspectionOn),
        ...Object.fromEntries(stagedFields.filter(key=>edits[key]).map(key=>[key,edits[key]])),
        ...savedMoney,confirmedTransferWon:quote.net,vehicleFeeClass:'normal',stockInDate,manager};
    } catch {
      status.textContent='차량번호·차대번호·연식·주행거리·점검일·금액·관리번호를 확인하세요.';
      return;
    }
    busy=true;
    save.disabled=true;
    recognition.disabled=true;
    source.disabled=true;
    try {
      const saved=await adapter.save({vehicle,edits,files:snapshot.files,confirmed:true});
      if (saved?.plate!==vehicle.plate) throw Error('SCAN_SAVE_NOT_VERIFIED');
      await markCapture(snapshot.captureId,'saved');
      clear();
      status.textContent='차량과 원본 서류를 저장했습니다.';
      await onSaved(saved.plate);
    } catch (error) {
      const messages={
        SCAN_DUPLICATE_IDENTITY:'같은 차량번호 또는 차대번호가 이미 등록되어 있습니다.',
        SCAN_REVIEW_VERSION_REQUIRED:'금액 정보를 함께 저장하려면 검토 화면에 맞는 서버 업데이트가 필요합니다.'
      };
      status.textContent=messages[error?.message]??'저장 완료를 확인하지 못했습니다. 목록에서 등록 여부를 확인하세요.';
    } finally {
      busy=false;
      save.disabled=!snapshot;
      recognition.disabled=false;
      source.disabled=false;
    }
  });
}
