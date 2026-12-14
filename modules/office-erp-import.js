// Local, read-only import preview. No network, evaluator, storage or approval
// authority lives here. All accepted rows still require the server approval gate.
import * as XLSX from '../vendor/office-erp/xlsx-0.20.3.mjs';
import * as codepages from '../vendor/office-erp/cpexcel-0.20.3.mjs';
XLSX.set_cptable(codepages);

export const officeErpImportContract=Object.freeze({version:1,formats:Object.freeze(['xls','xlsx','xlsb','csv']),maximumFileBytes:8388608,maximumExpandedBytes:67108864,maximumZipEntries:1024,maximumCompressionRatio:200,maximumSheets:12,maximumRowsPerSheet:10001,maximumColumns:64,maximumCells:200000,maximumCellCharacters:16000,formulaEvaluation:false,externalRequests:false,macrosExecuted:false,approvalRequired:true,writesPerformed:false});
const C=officeErpImportContract,fail=code=>{throw Object.assign(new Error(code),{code});},need=(v,c)=>{if(!v)fail(c);};
const freeze=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;};
const own=(o,k)=>Object.getOwnPropertyDescriptor(o??{},k)?.value;
const plain=o=>o&&typeof o==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(o))&&Reflect.ownKeys(o).every(k=>typeof k==='string')&&Object.values(Object.getOwnPropertyDescriptors(o)).every(d=>Object.hasOwn(d,'value')&&d.enumerable);
const formula=v=>typeof v==='string'&&/^[\s\uFEFF]*[=+@\-]/u.test(v);
const primitive=v=>v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v);
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
function safeName(name){need(typeof name==='string'&&name.length>0&&name.length<=160&&!/[\u0000-\u001f/\\]/u.test(name),'INVALID_FILENAME');const ext=name.split('.').pop().toLowerCase();need(C.formats.includes(ext),'UNSUPPORTED_FORMAT');return ext;}
const u16=(v,i)=>v.getUint16(i,true),u32=(v,i)=>v.getUint32(i,true);

// Check the actual compressed members before handing bytes to the parser. ZIP64,
// encrypted/multidisk files, traversal, duplicate names and external resources
// are not supported. Expanded bytes are streamed with an independent hard cap.
async function inspectZip(bytes,format){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(v,i)===0x06054b50&&i+22+u16(v,i+20)===bytes.length){end=i;break;}
 need(end>=0,'INVALID_ZIP');const count=u16(v,end+10),centralSize=u32(v,end+12),central=u32(v,end+16);
 need(u16(v,end+4)===0&&u16(v,end+6)===0&&u16(v,end+8)===count&&count>0&&count<=C.maximumZipEntries&&count!==65535&&central+centralSize===end,'ZIP_LIMIT_OR_LAYOUT');
 const seen=new Set(),regions=[],members=[];let cursor=central,total=0;
 for(let n=0;n<count;n++){
  need(cursor+46<=end&&u32(v,cursor)===0x02014b50,'INVALID_ZIP');const flags=u16(v,cursor+8),method=u16(v,cursor+10),compressed=u32(v,cursor+20),expanded=u32(v,cursor+24),nameSize=u16(v,cursor+28),extra=u16(v,cursor+30),comment=u16(v,cursor+32),offset=u32(v,cursor+42);
  need(!(flags&1)&&[0,8].includes(method)&&u16(v,cursor+34)===0&&compressed!==0xffffffff&&expanded!==0xffffffff&&offset!==0xffffffff,'UNSUPPORTED_ZIP');
  need(cursor+46+nameSize+extra+comment<=end,'INVALID_ZIP');const name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(cursor+46,cursor+46+nameSize));
  need(name&&!name.startsWith('/')&&!name.includes('\\')&&!name.includes('\0')&&!name.split('/').includes('..')&&!seen.has(name),'UNSAFE_ZIP_MEMBER');seen.add(name);
  need(!/vbaProject|externalLinks|connections\.xml|queryTables|embeddings\//i.test(name),'ACTIVE_CONTENT_NOT_ALLOWED');
  need(offset+30<=central&&u32(v,offset)===0x04034b50&&u16(v,offset+6)===flags&&u16(v,offset+8)===method,'ZIP_LOCAL_MISMATCH');
  if(!(flags&8))need(u32(v,offset+18)===compressed&&u32(v,offset+22)===expanded,'ZIP_LOCAL_MISMATCH');else need([0,compressed].includes(u32(v,offset+18))&&[0,expanded].includes(u32(v,offset+22)),'ZIP_LOCAL_MISMATCH');
  const localName=u16(v,offset+26),localExtra=u16(v,offset+28),start=offset+30+localName+localExtra,finish=start+compressed;
  need(finish<=central&&new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(offset+30,offset+30+localName))===name,'ZIP_LOCAL_MISMATCH');
  need((total+=expanded)<=C.maximumExpandedBytes&&expanded<=C.maximumExpandedBytes&&expanded<=Math.max(1,compressed)*C.maximumCompressionRatio,'ZIP_EXPANSION_LIMIT');
  need(regions.every(([a,b])=>finish<=a||offset>=b),'ZIP_OVERLAP');regions.push([offset,finish]);members.push({name,method,start,finish,expanded});cursor+=46+nameSize+extra+comment;
 }
 need(cursor===end,'INVALID_ZIP');need(seen.has(format==='xlsb'?'xl/workbook.bin':'xl/workbook.xml'),'FORMAT_SIGNATURE_MISMATCH');
 let actualTotal=0;
 for(const m of members){
  let stream=new Blob([bytes.subarray(m.start,m.finish)]).stream();if(m.method===8)stream=stream.pipeThrough(new DecompressionStream('deflate-raw'));
  const reader=stream.getReader(),parts=[];let actual=0;
  try{for(;;){const item=await reader.read();if(item.done)break;actual+=item.value.length;actualTotal+=item.value.length;need(actual<=m.expanded&&actualTotal<=C.maximumExpandedBytes,'ZIP_EXPANSION_LIMIT');if(m.name.endsWith('.rels'))parts.push(item.value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  need(actual===m.expanded,'ZIP_SIZE_MISMATCH');
  if(parts.length){const joined=new Uint8Array(actual);let p=0;for(const b of parts){joined.set(b,p);p+=b.length;}const text=new TextDecoder('utf-8',{fatal:true}).decode(joined);need(!/<!DOCTYPE|<!ENTITY/i.test(text),'ACTIVE_CONTENT_NOT_ALLOWED');for(const attribute of text.matchAll(/\bTargetMode\s*=\s*(["'])(.*?)\1/gi))need(attribute[2]==='Internal','EXTERNAL_REFERENCES_NOT_ALLOWED');}
 }
}
function decodeCsv(bytes){
 if(bytes[0]===0xff&&bytes[1]===0xfe)return {text:new TextDecoder('utf-16le',{fatal:true}).decode(bytes.subarray(2)),encoding:'utf-16le'};
 if(bytes[0]===0xfe&&bytes[1]===0xff)return {text:new TextDecoder('utf-16be',{fatal:true}).decode(bytes.subarray(2)),encoding:'utf-16be'};
 try{return {text:new TextDecoder('utf-8',{fatal:true}).decode(bytes),encoding:'utf-8'};}catch{try{return {text:new TextDecoder('euc-kr',{fatal:true}).decode(bytes),encoding:'euc-kr'};}catch{fail('UNSUPPORTED_TEXT_ENCODING');}}
}
function csvRows(text){
 need(!text.includes('\0'),'INVALID_CSV');text=text.replace(/^\uFEFF/,'');const rows=[],row=[];let value='',quoted=false,afterQuote=false,cells=0;
 function field(){need(value.length<=C.maximumCellCharacters&&row.length<C.maximumColumns,'CELL_OR_COLUMN_LIMIT');row.push(value);value='';afterQuote=false;need(++cells<=C.maximumCells,'CELL_LIMIT');}
 function line(){field();rows.push(row.splice(0));need(rows.length<=C.maximumRowsPerSheet,'ROW_LIMIT');}
 for(let i=0;i<text.length;i++){
  const ch=text[i];if(quoted){if(ch==='"'){if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;afterQuote=true;}}else value+=ch;}
  else if(ch===',')field();else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;line();}
  else if(ch==='"'){need(!afterQuote&&value==='','INVALID_CSV_QUOTES');quoted=true;}else{need(!afterQuote,'INVALID_CSV_QUOTES');value+=ch;}
  need(value.length<=C.maximumCellCharacters,'CELL_LIMIT');
 }
 need(!quoted,'INVALID_CSV_QUOTES');if(value!==''||row.length||afterQuote)line();need(rows.length>0,'EMPTY_WORKBOOK');return rows;
}
function validDate(text){if(typeof text!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(text))return false;const d=new Date(text+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===text;}
function excelDate(cell,date1904){const d=XLSX.SSF.parse_date_code(cell.v,{date1904});if(!d)return null;const value=String(d.y).padStart(4,'0')+'-'+String(d.m).padStart(2,'0')+'-'+String(d.d).padStart(2,'0');return validDate(value)?value:null;}

export async function parseErpWorkbook({bytes,filename}={}){
 need(bytes instanceof Uint8Array||bytes instanceof ArrayBuffer,'INVALID_BYTES');const data=new Uint8Array(bytes instanceof ArrayBuffer?bytes:bytes.buffer,bytes instanceof ArrayBuffer?0:bytes.byteOffset,bytes.byteLength).slice();need(data.length>0&&data.length<=C.maximumFileBytes,'FILE_SIZE_LIMIT');const format=safeName(filename),source=freeze({filename,byteLength:data.length,sha256:await sha(data)}),issues=[],warnings=[];let sheets,encoding=null;
 if(format==='csv'){const decoded=decodeCsv(data);encoding=decoded.encoding;sheets=[{name:'CSV',rows:csvRows(decoded.text)}];if(encoding!=='utf-8')warnings.push({code:'LEGACY_TEXT_ENCODING',encoding});}
 else{
  if(format==='xls')need(data.length>=8&&[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((b,i)=>data[i]===b),'FORMAT_SIGNATURE_MISMATCH');else await inspectZip(data,format);
  let workbook;try{workbook=XLSX.read(data,{type:'array',raw:true,cellFormula:true,cellHTML:false,cellNF:true,cellDates:false,bookVBA:true,bookDeps:false,bookFiles:false,sheetRows:C.maximumRowsPerSheet+1,dense:false,WTF:true});}catch{fail('WORKBOOK_PARSE_FAILED');}
  need(!workbook.vbaraw&&!workbook.Workbook?.Sheets?.some(s=>s.type==='macro')&&!workbook.SheetNames.some(name=>workbook.Sheets[name]?.['!type']==='macro'),'MACROS_NOT_ALLOWED');need(workbook.SheetNames.length>0&&workbook.SheetNames.length<=C.maximumSheets,'SHEET_LIMIT');let cells=0;
  sheets=workbook.SheetNames.map(name=>{
   need(typeof name==='string'&&name.length<=160,'INVALID_SHEET_NAME');const ws=workbook.Sheets[name],ref=ws?.['!fullref']??ws?.['!ref'];need(ref,'EMPTY_WORKSHEET');const range=XLSX.utils.decode_range(ref);need(range.e.r<C.maximumRowsPerSheet&&range.e.c<C.maximumColumns,'ROW_OR_COLUMN_LIMIT');const rows=[];
   for(let r=0;r<=range.e.r;r++){const row=[];for(let c=0;c<=range.e.c;c++){
    need(++cells<=C.maximumCells,'CELL_LIMIT');const cell=ws[XLSX.utils.encode_cell({r,c})];let value=cell?.v??null;
    if(cell?.f!==undefined||cell?.F!==undefined){issues.push({sheet:name,row:r+1,column:c+1,code:'FORMULA_NOT_ALLOWED'});value=null;}
    else if(cell?.t==='e'){issues.push({sheet:name,row:r+1,column:c+1,code:'EXCEL_CELL_ERROR'});value=null;}
    else if(cell?.t==='n'&&cell.z&&XLSX.SSF.is_date(cell.z)){value=excelDate(cell,!!workbook.Workbook?.WBProps?.date1904);if(value===null)issues.push({sheet:name,row:r+1,column:c+1,code:'INVALID_EXCEL_DATE'});}
    need(primitive(value)&&!(typeof value==='string'&&value.length>C.maximumCellCharacters),'INVALID_CELL');row.push(value);
   }rows.push(row);}return {name,rows};
  });
 }
 for(const s of sheets)for(let r=0;r<s.rows.length;r++)for(let c=0;c<s.rows[r].length;c++)if(formula(s.rows[r][c]))issues.push({sheet:s.name,row:r+1,column:c+1,code:'FORMULA_LIKE_TEXT_NOT_ALLOWED'});
 return freeze({version:1,format,sheets,issues,warnings,source,encoding,formulaEvaluation:false,macrosExecuted:false,externalRequests:false});
}

const caseFields=['vehicleId','inventoryPlate','vin','dealerId','acquisitionDate','transferDate','contractPurchaseWon','actualPurchaseWon','taxableBaseWon','saleAmountWon','depositWon','balanceWon','saleDate','disposalType','disposalCompletedDate','memo'];
const entryFields=['id','date','accountId','direction','kind','amountWon','caseId','transferId','loanRef','category','memo','sourceRef'];
const amountFields=new Set(['contractPurchaseWon','actualPurchaseWon','taxableBaseWon','saleAmountWon','depositWon','balanceWon','amountWon']);
const dateFields=new Set(['acquisitionDate','transferDate','saleDate','disposalCompletedDate','date']);
const enumAliases=Object.freeze({disposalType:Object.freeze({'일반판매':'normal','수출':'export','폐차':'scrap','위탁취소':'consignment_cancel'}),direction:Object.freeze({'입금':'in','출금':'out'}),kind:Object.freeze({'수입':'income','비용':'expense','원금차입':'loan_draw','원금상환':'loan_repayment','이자':'loan_interest','계좌이체':'transfer'})});
const canonicalEnum=(field,value)=>typeof value==='string'&&Object.hasOwn(enumAliases,field)&&Object.hasOwn(enumAliases[field],value)?enumAliases[field][value]:value;
const idValue=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9:_./-]{0,159}$/.test(v);
function amount(v,unit){if(typeof v!=='string'&&typeof v!=='number')return null;if(typeof v==='number'&&!Number.isFinite(v))return null;const x=String(v).trim();if(!(unit==='MANWON'?/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,4})?$/:/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)$/).test(x))return null;const [whole,fraction='']=x.replaceAll(',','').split('.'),n=unit==='MANWON'?BigInt(whole)*10000n+BigInt(fraction.padEnd(4,'0')):BigInt(whole);return n<=1000000000000n?Number(n):null;}
const stable=v=>JSON.stringify(Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])));
const businessKey=e=>stable({date:e.date,accountId:e.accountId,direction:e.direction,kind:e.kind,amountWon:e.amountWon,caseId:e.caseId??null,transferId:e.transferId??null,memo:e.memo??''});
function collection(existing,key){const x=own(existing,key)??[];need(Array.isArray(x)&&x.length<=100000&&x.every(plain),'INVALID_EXISTING_DATA');return x;}

export function previewErpImport({workbook,sheet,mapping,existing={},kind,headerRow=0,dataStartRow=headerRow+1,moneyUnit='KRW',defaults={},caseUpdateMode='reject-existing'}={}){
 need(plain(workbook)&&workbook.version===1&&Array.isArray(workbook.sheets)&&Array.isArray(workbook.issues)&&plain(workbook.source)&&/^[a-f0-9]{64}$/.test(workbook.source.sha256),'INVALID_WORKBOOK');need(['cases','entries'].includes(kind),'INVALID_IMPORT_KIND');need(plain(mapping)&&Object.keys(mapping).length>0&&plain(existing),'INVALID_MAPPING');
 need(['KRW','MANWON'].includes(moneyUnit),'INVALID_MONEY_UNIT');need(['reject-existing','update-existing'].includes(caseUpdateMode)&&(kind==='cases'||caseUpdateMode==='reject-existing'),'INVALID_CASE_UPDATE_MODE');need(plain(defaults)&&Object.keys(defaults).every(k=>kind==='entries'&&['accountId','direction','kind'].includes(k)),'INVALID_DEFAULTS');const originalDefaults={...defaults};defaults=Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,canonicalEnum(k,v)]));for(const [field,value]of Object.entries(defaults))need(typeof value==='string'&&(field==='accountId'?idValue(value):field==='direction'?['in','out'].includes(value):['income','expense','loan_draw','loan_interest','loan_repayment','transfer'].includes(value)),'INVALID_DEFAULTS');
 const selected=workbook.sheets.find(s=>s.name===sheet);need(selected&&Array.isArray(selected.rows)&&selected.rows.length<=C.maximumRowsPerSheet,'INVALID_SHEET');const allowed=kind==='cases'?caseFields:entryFields,used=new Set();
 for(const [field,column]of Object.entries(mapping)){need(allowed.includes(field)&&Number.isInteger(column)&&column>=0&&column<C.maximumColumns&&!used.has(column),'INVALID_MAPPING');used.add(column);}
 need((kind==='cases'?['vehicleId']:['date','accountId','direction','kind','amountWon']).every(k=>Object.hasOwn(mapping,k)||Object.hasOwn(defaults,k)),'MISSING_REQUIRED_MAPPING');need(Number.isInteger(headerRow)&&headerRow>=0&&Number.isInteger(dataStartRow)&&dataStartRow>headerRow&&dataStartRow<=selected.rows.length,'INVALID_HEADER_ROW');
 const header=selected.rows[headerRow];need(Array.isArray(header),'INVALID_HEADER_ROW');const mappedHeaders=Object.values(mapping).map(c=>header[c]);need(mappedHeaders.every(h=>typeof h==='string'&&h.trim()&&!formula(h))&&new Set(mappedHeaders.map(h=>h.trim().normalize('NFC'))).size===mappedHeaders.length,'AMBIGUOUS_HEADERS');
 const vehicles=collection(existing,'vehicles'),cases=collection(existing,'cases'),entries=collection(existing,'entries'),accounts=collection(existing,'accounts'),vehicleIds=new Set(vehicles.map(v=>v.id)),caseIds=new Set(cases.map(v=>v.id??v.vehicleId)),accountIds=new Set(accounts.map(v=>v.id)),entryIds=new Set(entries.map(v=>v.id)),sourceRefs=new Set(entries.map(v=>v.sourceRef).filter(Boolean)),keys=new Set(entries.map(businessKey)),seenIds=new Set(),seenKeys=new Set(),seenRefs=new Set(),rows=[],errors=[],duplicates=[];
 for(let index=dataStartRow;index<selected.rows.length;index++){
  const source=selected.rows[index];need(Array.isArray(source)&&source.length<=C.maximumColumns&&source.every(primitive),'INVALID_WORKBOOK_ROW');if(source.every(v=>v===null||v===''))continue;const rowNumber=index+1,value={...defaults},originalValues={},rowErrors=[];
  const issueCodes=workbook.issues.filter(i=>i.sheet===sheet&&i.row===rowNumber&&used.has(i.column-1)).map(i=>i.code);for(const code of new Set(issueCodes))rowErrors.push({code});
  for(const [field,column]of Object.entries(mapping)){
   const raw=source[column]??null;originalValues[field]=raw;delete value[field];if(raw===null||raw===''){if((kind==='cases'&&field==='vehicleId')||(kind==='entries'&&['date','accountId','direction','kind','amountWon'].includes(field)))rowErrors.push({field,code:'REQUIRED_VALUE'});continue;}
   if(formula(raw)){rowErrors.push({field,code:'FORMULA_LIKE_TEXT_NOT_ALLOWED'});continue;}
   if(amountFields.has(field)){const n=amount(raw,moneyUnit);if(n===null||(field==='amountWon'&&n===0))rowErrors.push({field,code:'INVALID_WON_AMOUNT'});else value[field]=n;}
   else if(dateFields.has(field)){if(!validDate(raw))rowErrors.push({field,code:'INVALID_DATE_USE_ISO'});else value[field]=raw;}
   else if(['vehicleId','dealerId','accountId','caseId','transferId','loanRef','id'].includes(field)){if(!idValue(raw))rowErrors.push({field,code:'INVALID_ID'});else value[field]=raw;}
   else{if(typeof raw!=='string'||raw.length>(field==='memo'?2000:512)||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(raw))rowErrors.push({field,code:'INVALID_TEXT'});else value[field]=canonicalEnum(field,raw.trim().normalize('NFC'));}
  }
  if(kind==='cases'){
   if(value.vehicleId&&!vehicleIds.has(value.vehicleId))rowErrors.push({field:'vehicleId',code:'EXISTING_VEHICLE_REQUIRED_NO_AUTO_CREATE'});
   if(value.disposalType&&!['normal','export','scrap','consignment_cancel'].includes(value.disposalType))rowErrors.push({field:'disposalType',code:'INVALID_DISPOSAL_TYPE'});
   if(value.vin&&!/^[A-HJ-NPR-Z0-9]{17}$/.test(value.vin))rowErrors.push({field:'vin',code:'INVALID_VIN'});
   if(value.inventoryPlate&&!/^\d{2,3}[가-힣]\d{4}$/.test(value.inventoryPlate))rowErrors.push({field:'inventoryPlate',code:'INVALID_INVENTORY_PLATE'});
   value.id=value.vehicleId;
  }else{
   if(value.accountId&&!accountIds.has(value.accountId))rowErrors.push({field:'accountId',code:'EXISTING_ACCOUNT_REQUIRED'});
   if(value.caseId&&!caseIds.has(value.caseId))rowErrors.push({field:'caseId',code:'EXISTING_CASE_REQUIRED'});
   if(value.direction&&!['in','out'].includes(value.direction))rowErrors.push({field:'direction',code:'INVALID_DIRECTION'});
   if(value.kind&&!['income','expense','loan_draw','loan_interest','loan_repayment','transfer'].includes(value.kind))rowErrors.push({field:'kind',code:'INVALID_ENTRY_KIND'});
   if(value.kind==='transfer'&&!value.transferId)rowErrors.push({field:'transferId',code:'TRANSFER_REFERENCE_REQUIRED'});
   if(value.kind==='income'||value.kind==='loan_draw'){if(value.direction!=='in')rowErrors.push({field:'direction',code:'ENTRY_DIRECTION_MISMATCH'});}
   if(['expense','loan_interest','loan_repayment'].includes(value.kind)&&value.direction!=='out')rowErrors.push({field:'direction',code:'ENTRY_DIRECTION_MISMATCH'});
   value.sourceRef??='import:'+workbook.source.sha256+':'+encodeURIComponent(sheet)+':'+rowNumber;value.id??='import-'+workbook.source.sha256.slice(0,32)+'-'+rowNumber;
  }
  if(rowErrors.length){errors.push({rowNumber,issues:rowErrors});continue;}
  let reason=null;const key=kind==='entries'?businessKey(value):value.id;
  if(kind==='cases'&&caseIds.has(value.id)&&caseUpdateMode!=='update-existing')reason='EXISTING_CASE_REQUIRES_SEPARATE_UPDATE';else if(kind==='entries'&&entryIds.has(value.id))reason='EXISTING_ENTRY_ID';else if(seenIds.has(value.id))reason='DUPLICATE_ID_IN_FILE';else if(kind==='entries'&&(sourceRefs.has(value.sourceRef)||seenRefs.has(value.sourceRef)))reason='DUPLICATE_SOURCE_REFERENCE';else if(kind==='entries'&&(keys.has(key)||seenKeys.has(key)))reason='POSSIBLE_DUPLICATE_TRANSACTION';
  if(reason){duplicates.push({rowNumber,code:reason,requiresReview:true});continue;}
  seenIds.add(value.id);seenKeys.add(key);if(value.sourceRef)seenRefs.add(value.sourceRef);rows.push({rowNumber,action:kind==='cases'&&caseIds.has(value.id)?'update':'create',value,originalValues,moneyUnit,sourceFingerprint:workbook.source.sha256+':'+encodeURIComponent(sheet)+':'+rowNumber});
 }
 if(kind==='entries'){
  const groups=new Map();for(const row of rows)if(row.value.kind==='transfer'){const id=row.value.transferId;if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row);}
  const invalid=new Set();for(const group of groups.values()){const [a,b]=group.map(row=>row.value);if(group.length!==2||a.date!==b.date||a.amountWon!==b.amountWon||a.accountId===b.accountId||a.direction===b.direction){for(const row of group){invalid.add(row);errors.push({rowNumber:row.rowNumber,issues:[{field:'transferId',code:'BALANCED_TRANSFER_PAIR_REQUIRED'}]});}}}
  for(let i=rows.length-1;i>=0;i--)if(invalid.has(rows[i]))rows.splice(i,1);
 }
 return freeze({version:1,kind,sheet,source:workbook.source,moneyUnit,defaults:{...defaults},originalDefaults,caseUpdateMode,rows,validRows:rows,errors,duplicates,summary:{accepted:rows.length,errors:errors.length,duplicates:duplicates.length},warnings:rows.some(r=>r.action==='update')?[{code:'EXISTING_CASE_UPDATES_REQUIRE_APPROVAL',count:rows.filter(r=>r.action==='update').length}]:[],approvalRequired:true,writesPerformed:false,canCommit:false});
}
