const paper = {
  wide:{width:297,height:210,columns:[3,12,3.5,5,3.5,8,7,8],label:'1~40번 가로'},
  tall:{width:210,height:297,columns:[7,23,7,12,8,17,12,14],label:'41~70번 세로'}
};

export function usesMobileBoardPreview() {
  return navigator.userAgentData?.mobile===true ||
    /Android|iPhone|iPad|iPod/u.test(navigator.userAgent) ||
    (navigator.maxTouchPoints>1 && matchMedia('(pointer: coarse)').matches);
}

function element(tag,text,className) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  if (className) node.className=className;
  return node;
}

function displaySheet(sheet,format) {
  const {width,height,columns,label}=paper[format];
  const canvas=element('canvas');
  canvas.width=width*8;
  canvas.height=height*8;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','위드카 차량현황표 '+label);
  const ink=canvas.getContext('2d');
  ink.scale(8,8);
  ink.fillStyle='#fff';
  ink.fillRect(0,0,width,height);
  ink.fillStyle='#111';
  ink.textAlign='center';
  ink.textBaseline='middle';
  ink.font='bold 5px sans-serif';
  ink.fillText(sheet.querySelector('h2').textContent,width/2,9);
  ink.font='3.2px sans-serif';
  ink.fillText(sheet.querySelector('p').textContent,width/2,17);
  const rows=[...sheet.querySelectorAll('tr')];
  const cellHeight=(height-28)/rows.length;
  const columnTotal=columns.reduce((sum,item)=>sum+item,0)*(format==='wide'?2:1);
  const printableWidth=width-12;
  ink.lineWidth=.2;
  ink.strokeStyle='#555';
  for (const [rowIndex,row] of rows.entries()) {
    const top=22+rowIndex*cellHeight;
    let left=6;
    for (const [index,cell] of [...row.cells].entries()) {
      const position=index%columns.length;
      const size=printableWidth*columns[position]/columnTotal;
      if (!rowIndex || !position) {
        ink.fillStyle='#eee';
        ink.fillRect(left,top,size,cellHeight);
      }
      ink.strokeRect(left,top,size,cellHeight);
      ink.fillStyle='#111';
      ink.font=(!rowIndex || position===0 || position===5?'bold ':'')+
        (format==='wide'?'3px ':'3.2px ')+'sans-serif';
      const value=cell.textContent;
      const available=size-1.1;
      if (ink.measureText(value).width>available) {
        let first='';
        for (const char of value) {
          if (first && ink.measureText(first+char).width>available) break;
          first+=char;
        }
        ink.fillText(first,left+size/2,top+cellHeight*.29,available);
        ink.fillText(value.slice(first.length),left+size/2,top+cellHeight*.73,available);
      } else ink.fillText(value,left+size/2,top+cellHeight/2,available);
      left+=size;
    }
  }
  return {canvas,width,height,label};
}

const styles=`
.inventory-board-mobile[open]{position:fixed;inset:0;margin:0;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none;background:#edf1f5;color:#14263a;display:grid;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden}
.inventory-board-mobile header,.inventory-board-mobile footer{display:flex;align-items:center;justify-content:space-between;gap:.3rem;flex-wrap:wrap;padding:.45rem max(.5rem,env(safe-area-inset-right)) .45rem max(.5rem,env(safe-area-inset-left));background:white}
.inventory-board-mobile header{padding-top:max(.45rem,env(safe-area-inset-top))}
.inventory-board-mobile footer{padding-bottom:max(.45rem,env(safe-area-inset-bottom));justify-content:center}
.inventory-board-mobile button,.inventory-board-mobile a{background:#14263a;color:white;border:0;border-radius:.35rem;min-height:42px;padding:.4rem .58rem;font:inherit}
.inventory-board-mobile a{display:inline-flex;align-items:center;text-decoration:none}
.inventory-board-mobile button:disabled,.inventory-board-mobile a[aria-disabled=true]{opacity:.55;pointer-events:none}
.inventory-board-pan{overflow:auto;touch-action:pan-x pan-y;overscroll-behavior:contain;padding:6px}
.inventory-board-pan canvas{display:block;max-width:none;height:auto;max-height:none;margin-inline:auto;background:white}
.inventory-board-mobile output{font-size:.87rem}
`;

export function showMobileBoardPreview(markup,selected,date) {
  const template=element('template');
  template.innerHTML=markup;
  const pages=[...template.content.querySelectorAll('.live-board-sheet')]
    .map(sheet=>({sheet,format:sheet.classList.contains('wide')?'wide':'tall'}))
    .filter(({format})=>selected==='all'||selected===format)
    .map(({sheet,format})=>displaySheet(sheet,format));
  const dialog=element('dialog',null,'inventory-board-mobile');
  dialog.setAttribute('aria-label','차량현황표 미리보기');
  const style=element('style',styles);
  const header=element('header');
  const previous=element('button','이전 장');
  const next=element('button','다음 장');
  const status=element('output');
  status.setAttribute('aria-live','polite');
  const close=element('button','닫기');
  const viewport=element('div',null,'inventory-board-pan');
  const actions=element('footer');
  const minus=element('button','축소');
  const plus=element('button','확대');
  const download=element('a','PDF 저장');
  download.setAttribute('aria-disabled','true');
  const share=element('button','PDF 공유');
  share.disabled=true;
  share.hidden=typeof navigator.share!=='function';
  const feedback=element('output');
  feedback.setAttribute('aria-live','polite');
  header.append(previous,status,next,close);
  actions.append(minus,plus,download,share,feedback);
  dialog.append(style,header,viewport,actions);
  document.body.append(dialog);
  dialog.showModal();
  let index=0,zoom=1,url,pinch,swipe;

  function resize() {
    pages[index].canvas.style.width=Math.round(Math.max(1,viewport.clientWidth-12)*zoom)+'px';
    viewport.style.touchAction=zoom>1?'pan-x pan-y':'pan-y';
    minus.disabled=zoom<=1;
    plus.disabled=zoom>=5;
  }
  function magnify(value,x=viewport.clientWidth/2,y=viewport.clientHeight/2) {
    const before=zoom;
    zoom=Math.min(5,Math.max(1,value));
    const left=viewport.scrollLeft,top=viewport.scrollTop;
    resize();
    viewport.scrollTo((left+x)*zoom/before-x,(top+y)*zoom/before-y);
  }
  function show(page) {
    index=Math.max(0,Math.min(pages.length-1,page));
    zoom=1;
    viewport.replaceChildren(pages[index].canvas);
    resize();
    viewport.scrollTo(0,0);
    previous.disabled=index===0;
    next.disabled=index===pages.length-1;
    status.textContent=pages[index].label+' · '+(index+1)+' / '+pages.length;
  }
  previous.onclick=()=>show(index-1);
  next.onclick=()=>show(index+1);
  minus.onclick=()=>magnify(zoom/1.4);
  plus.onclick=()=>magnify(zoom*1.4);
  close.onclick=()=>dialog.close();
  const observer=new ResizeObserver(resize);
  observer.observe(viewport);
  const distance=touches=>Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
  viewport.addEventListener('touchstart',event=>{
    if (event.touches.length===2) {
      pinch={size:distance(event.touches),zoom};
      swipe=null;
    } else if (event.touches.length===1 && zoom===1) {
      const {clientX,clientY}=event.touches[0];
      swipe={clientX,clientY};
    }
  },{passive:true});
  viewport.addEventListener('touchmove',event=>{
    if (!pinch?.size || event.touches.length!==2) return;
    if (event.cancelable) event.preventDefault();
    const [a,b]=event.touches;
    const bounds=viewport.getBoundingClientRect();
    magnify(pinch.zoom*distance(event.touches)/pinch.size,
      (a.clientX+b.clientX)/2-bounds.left,(a.clientY+b.clientY)/2-bounds.top);
  },{passive:false});
  viewport.addEventListener('touchend',event=>{
    const end=event.changedTouches[0];
    if (swipe && end && !event.touches.length) {
      const x=end.clientX-swipe.clientX,y=end.clientY-swipe.clientY;
      if (Math.abs(x)>55 && Math.abs(x)>Math.abs(y)*1.5) show(index+(x<0?1:-1));
    }
    swipe=null;
    pinch=null;
  },{passive:true});
  viewport.addEventListener('touchcancel',()=>{pinch=null;swipe=null;});
  dialog.addEventListener('close',()=>{
    observer.disconnect();
    if (url) URL.revokeObjectURL(url);
    dialog.remove();
  },{once:true});
  show(0);

  void (async()=>{
    const {PDFDocument}=await import('../assets/pdf-lib/pdf-lib-1.17.1.min.mjs');
    const pdf=await PDFDocument.create();
    for (const {canvas,width,height} of pages) {
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
      if (!jpeg) throw Error('BOARD_PDF_RENDER');
      const image=await pdf.embedJpg(await jpeg.arrayBuffer());
      const page=pdf.addPage([width*72/25.4,height*72/25.4]);
      page.drawImage(image,{x:0,y:0,width:page.getWidth(),height:page.getHeight()});
    }
    const file=new File([await pdf.save()],'위드카-차량현황표-'+date+'.pdf',{type:'application/pdf'});
    if (!dialog.open) return;
    url=URL.createObjectURL(file);
    download.href=url;
    download.download=file.name;
    download.removeAttribute('aria-disabled');
    const payload={files:[file]};
    if (navigator.canShare?.(payload)) {
      share.disabled=false;
      share.onclick=async()=>{
        try { await navigator.share(payload); }
        catch(error) { if(error.name!=='AbortError') feedback.textContent='공유하지 못했습니다. PDF를 저장해 주세요.'; }
      };
    } else share.hidden=true;
  })().catch(()=>{if(dialog.open)feedback.textContent='PDF를 만들지 못했습니다. 미리보기를 다시 열어 주세요.';});
}
