/**
 * HIG's QR code: the encoder and the drawing geometry, shared by the web and native `QRCode` so both platforms draw the same
 * modules from the same arithmetic. Pure TypeScript with no DOM, React, React Native or package dependency.
 *
 * The encoder follows ISO/IEC 18004 (QR Code Model 2): numeric, alphanumeric and byte (UTF-8) modes, versions 1 to 40, error
 * correction L/M/Q/H, Reed–Solomon blocks, all eight masks scored with the four penalty rules, format and version information.
 */
/** Error correction level: roughly 7%, 15%, 25% and 30% of the code can be lost and still read. */
export type QRErrorCorrection='low'|'medium'|'quartile'|'high';
/** How the payload is packed: digits only, the 45-character upper-case alphabet, or UTF-8 bytes. */
export type QRMode='numeric'|'alphanumeric'|'byte';
export interface QREncodeOptions {
 /** Error correction level; default `medium`. */
 errorCorrection?:QRErrorCorrection;
 /** Symbol version 1 to 40 (21 to 177 modules a side). Omitted, the smallest version that holds the value is used. */
 version?:number;
 /** Mask pattern 0 to 7. Omitted, the mask with the lowest penalty score is used. */
 mask?:number;
 /** Packing mode. Omitted, the densest mode the whole value fits: `numeric`, then `alphanumeric`, then `byte`. */
 mode?:QRMode;
}
/** An encoded symbol, without a quiet zone. */
export interface QRMatrix {
 /** Modules per side: `17 + 4 × version`. */
 size:number;
 version:number;
 errorCorrection:QRErrorCorrection;
 /** The mask pattern applied, 0 to 7. */
 mask:number;
 mode:QRMode;
 /** `size × size` modules in row order; 1 is dark. */
 modules:Uint8Array;
}
const LEVELS:readonly QRErrorCorrection[]=['low','medium','quartile','high'];
// ISO/IEC 18004 Table 9, versions 1 to 40: error correction codewords in each block, then the number of blocks.
const ECC_WORDS:Readonly<Record<QRErrorCorrection,readonly number[]>>={
 low:[7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
 medium:[10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28],
 quartile:[13,22,18,26,18,24,18,22,20,24,28,26,24,20,30,24,28,28,26,30,28,30,30,30,30,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
 high:[17,28,22,16,22,28,26,26,24,28,24,28,22,24,24,30,28,28,26,28,30,24,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
};
const BLOCKS:Readonly<Record<QRErrorCorrection,readonly number[]>>={
 low:[1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25],
 medium:[1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49],
 quartile:[1,1,2,2,4,4,6,6,8,8,8,10,12,16,12,17,16,18,21,20,23,23,25,27,29,34,34,35,38,40,43,45,48,51,53,56,59,62,65,68],
 high:[1,1,2,4,4,4,5,6,8,8,11,11,16,16,18,16,19,21,25,25,25,34,30,32,35,37,40,42,45,48,51,54,57,60,63,66,70,74,77,81],
};
// Table 12: the two format bits that name each level.
const LEVEL_BITS:Readonly<Record<QRErrorCorrection,number>>={low:1,medium:0,quartile:3,high:2};
const MODE_BITS:Readonly<Record<QRMode,number>>={numeric:1,alphanumeric:2,byte:4};
// Table 3: bits in the character count, for versions 1–9, 10–26 and 27–40.
const COUNT_BITS:Readonly<Record<QRMode,readonly number[]>>={numeric:[10,12,14],alphanumeric:[9,11,13],byte:[8,16,16]};
/** Table 5: the alphanumeric alphabet in value order. */
export const QR_ALPHANUMERIC='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const ALPHANUMERIC_VALUE=new Int8Array(128).fill(-1);
for(let i=0;i<QR_ALPHANUMERIC.length;i++)ALPHANUMERIC_VALUE[QR_ALPHANUMERIC.charCodeAt(i)]=i;
const alphaVal=(code:number)=>code<128?ALPHANUMERIC_VALUE[code]!:-1;
/** Modules that carry data and error correction in a version: the symbol less its function patterns. */
function rawModules(version:number):number{
 let bits=(16*version+128)*version+64;
 if(version>=2){const align=Math.floor(version/7)+2;bits-=(25*align-10)*align-55;if(version>=7)bits-=36;}
 return bits;
}
/** Data capacity and block layout of a version at a level. */
function layout(version:number,level:QRErrorCorrection){
 const total=rawModules(version)>>>3,ecc=ECC_WORDS[level][version-1]!,blocks=BLOCKS[level][version-1]!;
 return {total,ecc,blocks,short:blocks-total%blocks,shortData:Math.floor(total/blocks)-ecc,data:total-ecc*blocks};
}
/** Centres of the alignment patterns along one axis (Annex E); empty for version 1 or out-of-range versions. */
export function qrAlignmentCentres(version:number):number[]{
 if(!Number.isInteger(version)||version<2||version>40)return [];
 const count=Math.floor(version/7)+2,size=17+4*version,step=Math.floor((version*8+count*3+5)/(count*4-4))*2,centres=[6];
 for(let position=size-7;centres.length<count;position-=step)centres.splice(1,0,position);
 return centres;
}
/** The 15 format bits for a level and mask: five data bits, ten BCH(15,5) bits, masked with 101010000010010. */
export function qrFormatBits(level:QRErrorCorrection,mask:number):number{
 const data=LEVEL_BITS[level]<<3|mask;let remainder=data;
 for(let i=0;i<10;i++)remainder=remainder<<1^(remainder>>>9)*0x537;
 return (data<<10|remainder)^0x5412;
}
/** The 18 version bits for versions 7 and up: six data bits and twelve Golay(18,6) bits. */
export function qrVersionBits(version:number):number{
 let remainder=version;
 for(let i=0;i<12;i++)remainder=remainder<<1^(remainder>>>11)*0x1f25;
 return version<<12|remainder;
}
// GF(2^8) over x^8 + x^4 + x^3 + x^2 + 1. Doubled so products need no modulo, plus 255 zeros so log 510 multiplies to 0 branchlessly.
const EXP=new Uint8Array(765),LOG=new Uint8Array(256);
for(let i=0,x=1;i<255;i++){EXP[i]=x;EXP[i+255]=x;LOG[x]=i;x<<=1;if(x&0x100)x^=0x11d;}
const genLogs=new Map<number,Uint16Array>();
function genLog(degree:number):Uint16Array{
 const known=genLogs.get(degree);if(known)return known;
 const poly=new Uint8Array(degree);poly[degree-1]=1;
 for(let i=0;i<degree;i++){
  const root=EXP[i]!;
  for(let j=0;j<degree;j++){const c=poly[j]!;poly[j]=(c?EXP[LOG[c]!+LOG[root]!]!:0)^(j+1<degree?poly[j+1]!:0);}
 }
 const logs=new Uint16Array(degree);
 for(let j=0;j<degree;j++)logs[j]=poly[j]?LOG[poly[j]!]!:510;
 genLogs.set(degree,logs);return logs;
}
function rem(data:Uint8Array,g:Uint16Array):Uint8Array{
 const d=g.length,last=d-1,out=new Uint8Array(d);
 for(let i=0;i<data.length;i++){
  const f=data[i]!^out[0]!;
  if(f){const l=LOG[f]!;for(let j=0;j<last;j++)out[j]=out[j+1]!^EXP[g[j]!+l]!;out[last]=EXP[g[last]!+l]!;}
  else{for(let j=0;j<last;j++)out[j]=out[j+1]!;out[last]=0;}
 }
 return out;
}
/** The Reed–Solomon error correction codewords of one block: `count` codewords for the data codewords given. */
export function qrErrorCorrectionCodewords(data:Uint8Array,count:number):Uint8Array{
 if(!Number.isInteger(count)||count<1||count>255)throw new RangeError('QR error correction count must be an integer from 1 to 255');
 return rem(data,genLog(count));
}
/** UTF-8 bytes of a string; an unpaired surrogate becomes U+FFFD, as `TextEncoder` writes it. */
export function qrUtf8(text:string):Uint8Array{
 const len=text.length,out=new Uint8Array(len);
 for(let i=0;i<len;i++){
  const c=text.charCodeAt(i);
  if(c>=0x80){
   const buf=new Uint8Array(i+(len-i)*3);buf.set(out.subarray(0,i));let p=i;
   for(let j=i;j<len;j++){
    let code=text.charCodeAt(j);
    if(code>=0xd800&&code<=0xdbff&&j+1<len){const low=text.charCodeAt(j+1);if(low>=0xdc00&&low<=0xdfff){code=0x10000+(code-0xd800<<10)+(low-0xdc00);j++;}}
    if(code>=0xd800&&code<=0xdfff)code=0xfffd;
    if(code<0x80)buf[p++]=code;
    else if(code<0x800){buf[p++]=0xc0|code>>6;buf[p++]=0x80|code&63;}
    else if(code<0x10000){buf[p++]=0xe0|code>>12;buf[p++]=0x80|code>>6&63;buf[p++]=0x80|code&63;}
    else{buf[p++]=0xf0|code>>18;buf[p++]=0x80|code>>12&63;buf[p++]=0x80|code>>6&63;buf[p++]=0x80|code&63;}
   }
   return buf.subarray(0,p);
  }
  out[i]=c;
 }
 return out;
}
/** The densest mode that holds every character of a value: digits are `numeric`, the Table 5 alphabet `alphanumeric`, anything else `byte`. */
export function qrMode(value:string):QRMode{
 let mode:QRMode='numeric';
 for(let i=0;i<value.length;i++){const v=alphaVal(value.charCodeAt(i));if(v<0)return 'byte';if(v>9)mode='alphanumeric';}
 return mode;
}
const countBits=(mode:QRMode,version:number)=>COUNT_BITS[mode][Math.floor((version+7)/17)]!;
/** Payload bits after the mode and count fields. */
function payloadBits(mode:QRMode,length:number):number{return mode==='numeric'?Math.floor(length/3)*10+[0,4,7][length%3]!:mode==='alphanumeric'?Math.floor(length/2)*11+length%2*6:length*8;}
/** The interleaved data and error correction codewords of a symbol. */
function codewords(value:string,bytes:Uint8Array|null,mode:QRMode,version:number,level:QRErrorCorrection):Uint8Array{
 const plan=layout(version,level),data=new Uint8Array(plan.data),length=bytes?bytes.length:value.length;
 let position=0,held=0,heldBits=0;
 // Most significant bit first; at most 16 bits a push, so the accumulator stays well inside 32 bits.
 const push=(bits:number,count:number)=>{held=held<<count|bits;for(heldBits+=count;heldBits>=8;)data[position++]=held>>>(heldBits-=8)&0xff;};
 push(MODE_BITS[mode],4);push(length,countBits(mode,version));
 if(bytes)for(let i=0;i<length;i++)push(bytes[i]!,8);
 else if(mode==='numeric')for(let i=0;i<length;i+=3){const digits=Math.min(3,length-i);push(Number(value.slice(i,i+digits)),[0,4,7,10][digits]!);}
 else{for(let i=0;i+1<length;i+=2)push(alphaVal(value.charCodeAt(i))*45+alphaVal(value.charCodeAt(i+1)),11);if(length&1)push(alphaVal(value.charCodeAt(length-1)),6);}
 // Terminator (up to four zero bits), zero bits to the next codeword, then the two pad codewords in turn.
 let used=position*8+heldBits;
 if(heldBits)data[position]=held<<8-heldBits&0xff;
 used+=Math.min(4,plan.data*8-used);
 for(let i=Math.ceil(used/8),pad=0;i<plan.data;i++,pad^=1)data[i]=pad?0x11:0xec;
 // Split into blocks (the short ones first), then interleave data codewords and error correction codewords.
 const gen=genLog(plan.ecc),blocks:Uint8Array[]=[],parity:Uint8Array[]=[];
 for(let i=0,start=0;i<plan.blocks;i++){const size=plan.shortData+(i<plan.short?0:1),block=data.subarray(start,start+size);blocks.push(block);parity.push(rem(block,gen));start+=size;}
 const result=new Uint8Array(plan.total);let out=0;
 for(let i=0;i<=plan.shortData;i++)for(const block of blocks)if(i<block.length)result[out++]=block[i]!;
 for(let i=0;i<plan.ecc;i++)for(const block of parity)result[out++]=block[i]!;
 return result;
}
/** Whether mask pattern `mask` inverts the module at a column and row (Table 10). */
export function qrMaskAt(mask:number,column:number,row:number):boolean{
 switch(mask){
  case 0:return (column+row)%2===0;
  case 1:return row%2===0;
  case 2:return column%3===0;
  case 3:return (column+row)%3===0;
  case 4:return (Math.floor(column/3)+Math.floor(row/2))%2===0;
  case 5:return column*row%2+column*row%3===0;
  case 6:return (column*row%2+column*row%3)%2===0;
  default:return ((column+row)%2+column*row%3)%2===0;
 }
}
/**
 * The mask search reads a symbol as bits, 32 cells a word, so a mask is scored in a few operations a word, not many a cell.
 * A line (a row or a column) is cut into words that start every `SPAN` cells and overlap: word k holds cells 21k−1 to 21k+30,
 * the cell 21k−1+j at bit j. A word answers for the runs and sequences that start in its own cells, bits 1 to 21 (`OWN`):
 * the bit before them says whether a run began earlier, and the ten after them complete an eleven-cell sequence.
 */
const SPAN=21,OWN=0x3ffffe;
const MASK_COLUMNS=8*12*2;let maskWords:Int32Array|undefined;
/**
 * Each mask pattern as words, built when a symbol is first encoded: every pattern repeats each 6 columns and 12 rows. For a
 * row, by `row % 12` and the word's parity (a word starts 21 columns after the last); then, from `MASK_COLUMNS`, for a column,
 * by `column % 6` and the word's index modulo 4.
 */
function maskPatterns():Int32Array{
 if(maskWords)return maskWords;
 const words=maskWords=new Int32Array(MASK_COLUMNS+8*6*4),tile=new Uint8Array(12);
 for(let mask=0;mask<8;mask++){
  for(let row=0;row<12;row++){
   let six=0;for(let column=0;column<6;column++)if(qrMaskAt(mask,column,row))six|=1<<column;
   tile[row]=six;
   // Bit j of a row's word is column 21k−1+j: column j+5 of the tile in an even word, j+2 in an odd one. Six bits repeat to fill the word.
   for(let phase=0;phase<2;phase++){const turn=5-3*phase;words[(mask*12+row)*2+phase]=Math.imul((six>>>turn|six<<6-turn)&63,0x41041041);}
  }
  for(let column=0;column<6;column++){
   let twelve=0;for(let row=0;row<12;row++)twelve|=(tile[row]!>>>column&1)<<row;
   // Bit j of a column's word is row 21k−1+j: row j+11, j+8, j+5 and j+2 of the tile in words 0 to 3.
   for(let phase=0;phase<4;phase++){const turn=11-3*phase;words[MASK_COLUMNS+(mask*6+column)*4+phase]=Math.imul((twelve>>>turn|twelve<<12-turn)&4095,0x1001001);}
  }
 }
 return words;
}
/** Packs `src` (with optional `xor` bit inversion) into overlapping 21-cell words for rows then columns into `out`. */
function packBits(src:Uint8Array,size:number,xor:number,out:Int32Array):Int32Array{
 const words=Math.ceil(size/SPAN);
 for(let pass=0,at=0;pass<2;pass++){
  const step=pass?size:1,stride=pass?1:size;
  for(let line=0;line<size;line++,at+=words){
   for(let word=0,cell=0,index=line*stride;word<words;word++){
    let bits=0;
    for(let bit=1,end=Math.min(cell+SPAN,size);cell<end;cell++,bit++,index+=step)bits|=(src[index]!^xor)<<bit;
    out[at+word]=bits;
   }
   for(let word=at,last=at+words-1;word<=last;word++){
    if(word>at)out[word]=out[word]!|out[word-1]!>>>SPAN&1;
    if(word<last)out[word]=out[word]!|(out[word+1]!&0x7fe)<<SPAN;
   }
  }
 }
 return out;
}
/** How many bits of a word are set. */
function count(word:number):number{word-=word>>>1&0x55555555;word=(word&0x33333333)+(word>>>2&0x33333333);return Math.imul(word+(word>>>4)&0x0f0f0f0f,0x01010101)>>>24;}
/** Points of one word of a line for runs (rule 1) and finder-like sequences (rule 3) that start in its own cells. */
function wordPenalty(word:number,equal:number,in10:number):number{
 let score=0;
 const five=equal&equal>>>1&equal>>>2&equal>>>3&OWN;
 if(five)score=count(five)+2*count(five&~(equal<<1));
 const core=word&~(word>>>1)&word>>>2&word>>>3&word>>>4&~(word>>>5)&word>>>6;
 if(core){const light=~(word|word>>>1|word>>>2|word>>>3),found=(core&light>>>7|light&core>>>4)&in10;if(found)score+=40*count(found);}
 return score;
}
interface InsideMasks {eq:Int32Array;in10:Int32Array}
function insideMasks(size:number):InsideMasks{
 const words=Math.ceil(size/SPAN),eq=new Int32Array(words),in10=new Int32Array(words);
 for(let word=0;word<words;word++){const cells=size+1-word*SPAN,v=(cells<32?(1<<cells)-1:-1)&(word?-1:-2);eq[word]=v&v>>>1;in10[word]=v>>>10&OWN;}
 return {eq,in10};
}
interface QRTemplate {modules:Uint8Array;reserved:Uint8Array;free:Int32Array;masks:InsideMasks;order:Int32Array}
const templates:Array<QRTemplate|undefined>=new Array(41);
/** Cached function patterns of a version and their prepacked mask metadata. */
function template(version:number):QRTemplate{
 const cached=templates[version];if(cached)return cached;
 const size=17+4*version,modules=new Uint8Array(size*size),reserved=new Uint8Array(size*size);
 const set=(c:number,r:number,dark:boolean|number)=>{modules[r*size+c]=dark?1:0;reserved[r*size+c]=1;};
 for(const [left,top] of [[0,0],[size-7,0],[0,size-7]] as const)for(let dy=-1;dy<8;dy++)for(let dx=-1;dx<8;dx++){
  const c=left+dx,r=top+dy;if(c<0||r<0||c>=size||r>=size)continue;
  const ring=Math.max(Math.abs(dx-3),Math.abs(dy-3));set(c,r,ring!==2&&ring<4);
 }
 const centres=qrAlignmentCentres(version);
 for(const r of centres)for(const c of centres){
  if(reserved[r*size+c])continue;
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(c+dx,r+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 }
 for(let i=0;i<size;i++){if(!reserved[6*size+i])set(i,6,i%2===0);if(!reserved[i*size+6])set(6,i,i%2===0);}
 for(let i=0;i<9;i++){
  if(i!==6){set(8,i,0);set(i,8,0);}
  if(i<8){set(size-1-i,8,0);set(8,size-1-i,0);}
 }
 if(version>=7)for(let i=0;i<18;i++){const a=size-11+i%3,b=Math.floor(i/3);set(a,b,0);set(b,a,0);}
 const words=Math.ceil(size/SPAN),free=packBits(reserved,size,1,new Int32Array(2*size*words)),masks=insideMasks(size),order=new Int32Array(rawModules(version));
 for(let right=size-1,step=-size,k=0;right>=1;right-=2,step=-step){
  if(right===6)right=5;
  for(let i=0,at=(step<0?size-1:0)*size+right;i<size;i++,at+=step)for(let cell=at;cell>at-2;cell--)if(!reserved[cell])order[k++]=cell;
 }
 return templates[version]={modules,reserved,free,masks,order};
}
let scratchLines=new Int32Array(0),scratchAbove=new Int32Array(0);
function maskPenalty(lines:Int32Array,free:Int32Array,size:number,mask:number,limit:number,masks:InsideMasks):number{
 const {eq,in10}=masks,words=eq.length,patterns=maskPatterns(),need=2*words;
 if(scratchAbove.length<need)scratchAbove=new Int32Array(need);
 const above=scratchAbove;above.fill(0,0,need);
 let score=0,dark=0,at=0;
 for(let row=0,r12=0;row<size;row++,r12=r12===11?0:r12+1){
  const pattern=(mask*12+r12)*2;
  for(let word=0;word<words;word++,at++){
   const cells=lines[at]!^patterns[pattern+(word&1)]!&free[at]!,equal=~(cells^cells>>>1)&eq[word]!;
   const blocks=equal&above[words+word]!&~(cells^above[word]!)&OWN;
   if(blocks)score+=3*count(blocks);
   above[word]=cells;above[words+word]=equal;dark+=count(cells&OWN);score+=wordPenalty(cells,equal,in10[word]!);
  }
  if(score>=limit)return limit;
 }
 for(let col=0,c6=0;col<size;col++,c6=c6===5?0:c6+1){
  const pattern=MASK_COLUMNS+(mask*6+c6)*4;
  for(let word=0;word<words;word++,at++){const cells=lines[at]!^patterns[pattern+(word&3)]!&free[at]!;score+=wordPenalty(cells,~(cells^cells>>>1)&eq[word]!,in10[word]!);}
  if(score>=limit)return limit;
 }
 const total=size*size;
 return score+10*Math.ceil(Math.max(0,Math.abs(dark*100-total*50)-total*5)/(total*5));
}
/**
 * The mask penalty of a symbol (ISO/IEC 18004 §7.8.3): runs of five or more, 2×2 blocks, finder-like sequences and the share of
 * dark modules. `encodeQR` scores each candidate with its format and version cells still light, as the `qr` encoder behind Cuer
 * and python-qrcode do, so HIG picks the same mask they pick.
 */
export function qrPenalty(modules:Uint8Array,size:number):number{
 if(!Number.isInteger(size)||size<=0||size*size>modules.length)return 0;
 const n=2*size*Math.ceil(size/SPAN);
 return maskPenalty(packBits(modules,size,0,new Int32Array(n)),new Int32Array(n),size,0,Infinity,insideMasks(size));
}
/** Why a value cannot be encoded: it is longer than a version 40 symbol (or the requested version) holds at the level. */
export class QRCapacityError extends RangeError {constructor(message:string){super(message);this.name='QRCapacityError';}}
/**
 * Encodes a string as a QR code symbol. Throws `QRCapacityError` when the value does not fit, and `RangeError` or `TypeError`
 * for an option outside its range. The same value and options always give the same modules.
 */
export function encodeQR(value:string,options:QREncodeOptions={}):QRMatrix{
 if(typeof value!=='string')throw new TypeError('QR value must be a string');
 const level=options.errorCorrection??'medium';
 if(!LEVELS.includes(level))throw new RangeError(`Unknown QR error correction: ${String(level)}`);
 const mode=options.mode??qrMode(value);
 if(!Object.hasOwn(MODE_BITS,mode))throw new RangeError(`Unknown QR mode: ${String(mode)}`);
 if(mode!=='byte'){const limit=mode==='numeric'?10:45;for(let i=0;i<value.length;i++){const v=alphaVal(value.charCodeAt(i));if(v<0||v>=limit)throw new RangeError(`QR ${mode} mode cannot hold ${JSON.stringify(value[i])}`);}}
 if(options.version!==undefined&&(!Number.isInteger(options.version)||options.version<1||options.version>40))throw new RangeError('QR version must be an integer from 1 to 40');
 if(options.mask!==undefined&&(!Number.isInteger(options.mask)||options.mask<0||options.mask>7))throw new RangeError('QR mask must be an integer from 0 to 7');
 const bytes=mode==='byte'?qrUtf8(value):null,length=bytes?bytes.length:value.length,payload=payloadBits(mode,length);
 const fits=(version:number)=>length<2**countBits(mode,version)&&4+countBits(mode,version)+payload<=layout(version,level).data*8;
 let version=options.version??1;
 if(options.version===undefined)while(version<=40&&!fits(version))version++;
 if(version>40||!fits(version))throw new QRCapacityError(`QR value of ${length} ${mode==='byte'?'bytes':'characters'} does not fit ${options.version===undefined?'a version 40 symbol':`version ${version}`} at ${level} error correction`);
 const size=17+4*version,base=template(version),modules=base.modules.slice(),reserved=base.reserved,stream=codewords(value,bytes,mode,version,level),order=base.order;
 for(let i=0;i<stream.length;i++){
  const byte=stream[i]!,b=i<<3;
  modules[order[b]!]=byte>>>7&1;modules[order[b+1]!]=byte>>>6&1;modules[order[b+2]!]=byte>>>5&1;modules[order[b+3]!]=byte>>>4&1;
  modules[order[b+4]!]=byte>>>3&1;modules[order[b+5]!]=byte>>>2&1;modules[order[b+6]!]=byte>>>1&1;modules[order[b+7]!]=byte&1;
 }
 // The candidates are scored from the symbol as bits; only the mask that wins is applied to the modules.
 let mask=options.mask;
 if(mask===undefined){
  const need=base.free.length;if(scratchLines.length<need)scratchLines=new Int32Array(need);
  const lines=packBits(modules,size,0,scratchLines);let lowest=Infinity;mask=0;
  for(let candidate=0;candidate<8;candidate++){const score=maskPenalty(lines,base.free,size,candidate,lowest,base.masks);if(score<lowest){lowest=score;mask=candidate;}}
 }
 // A row's pattern words hold its columns 21 a word, from bit 1: the mask inverts each cell that is not reserved.
 const patterns=maskPatterns();
 for(let row=0,at=0,end=size;row<size;row++,end+=size){
  const pattern=(mask*12+row%12)*2;
  for(let word=0;at<end;word++)for(let inverts=patterns[pattern+(word&1)]!>>>1,stop=Math.min(at+SPAN,end);at<stop;at++,inverts>>>=1)modules[at]=modules[at]!^inverts&(reserved[at]!^1);
 }
 const result=modules,format=qrFormatBits(level,mask);
 const set=(column:number,row:number,bit:number)=>{result[row*size+column]=bit;};
 for(let i=0;i<15;i++){
  const bit=format>>>i&1;
  if(i<6)set(8,i,bit);else if(i<8)set(8,i+1,bit);else if(i===8)set(7,8,bit);else set(14-i,8,bit);
  if(i<8)set(size-1-i,8,bit);else set(8,size-15+i,bit);
 }
 set(8,size-8,1);
 if(version>=7){const bits=qrVersionBits(version);for(let i=0;i<18;i++){const bit=bits>>>i&1,a=size-11+i%3,b=Math.floor(i/3);set(a,b,bit);set(b,a,bit);}}
 return {size,version,errorCorrection:level,mask,mode,modules:result};
}
/** The modules of a symbol as rows of booleans (`true` is dark), the shape other encoders return. */
export function qrRows(matrix:Pick<QRMatrix,'size'|'modules'>):boolean[][]{
 return Array.from({length:matrix.size},(_,row)=>Array.from({length:matrix.size},(_,column)=>matrix.modules[row*matrix.size+column]===1));
}
/** Modules a finder pattern spans on each side. */
export const QR_FINDER=7;
/** Quiet zone ISO/IEC 18004 asks for around a symbol, in modules. */
export const QR_QUIET_ZONE=4;
/** Radius of a data module's dot, in modules: Cuer's cell with its 10% inset, fully rounded. */
export const QR_DOT_RADIUS=0.4;
export interface QRGeometryOptions {
 /** Clears the centre square for an arena: an image or mark drawn over the code. */
 arena?:boolean;
}
/** A QR code's drawing in module units, measured from the symbol's top-left corner (the quiet zone is outside it). */
export interface QRGeometry {
 /** Modules per side. */
 size:number;
 /** One SVG path for the whole code: a round dot for every dark data module, then the three finder patterns, each a rounded ring around a rounded core. Fill it with the non-zero rule (the default). */
 path:string;
 /** Dots in `path`: the dark modules outside the finder patterns and the arena. */
 dots:number;
 /** Top-left module of each finder pattern: top left, top right, bottom left. */
 finders:readonly {x:number;y:number}[];
 /** The centre square cleared of modules, or `null` without an arena. `origin` is its first column and row and `size` its edge, in whole modules. */
 arena:{origin:number;size:number}|null;
}
/** Edge of the cleared centre square for a symbol: a quarter of the side, made odd so it is centred on the centre module. */
export function qrArenaSize(size:number):number{const quarter=Math.floor(size/4);return quarter%2===1?quarter:quarter+1;}
// A rounded square as one closed sub-path, clockwise or anticlockwise; a ring is a clockwise square around an anticlockwise one.
function roundedSquare(x:number,y:number,edge:number,radius:number,clockwise:boolean):string{
 const side=edge-2*radius,r=`${radius} ${radius}`;
 return clockwise
  ?`M${x+radius} ${y}h${side}a${r} 0 0 1 ${radius} ${radius}v${side}a${r} 0 0 1 ${-radius} ${radius}h${-side}a${r} 0 0 1 ${-radius} ${-radius}v${-side}a${r} 0 0 1 ${radius} ${-radius}z`
  :`M${x+radius} ${y}a${r} 0 0 0 ${-radius} ${radius}v${side}a${r} 0 0 0 ${radius} ${radius}h${side}a${r} 0 0 0 ${radius} ${-radius}v${-side}a${r} 0 0 0 ${-radius} ${-radius}z`;
}
const QR_FINDER_RADIUS=1.75;
const colStarts:string[]=[],rowTails:string[]=[],finderPaths=new Map<number,string>();
const dotArc=`a${QR_DOT_RADIUS} ${QR_DOT_RADIUS} 0 1 0 `;
/**
 * The Cuer look as one path: round dots for the data modules and rounded finder patterns, with the centre left clear when an
 * arena is drawn. The ring is Cuer's one-module stroke around a 6×6 square of radius 1.25, written as a filled outline (7×7,
 * radius 1.75) with a hole (5×5, radius 0.75); the core is 3×3 with radius 0.5.
 */
export function qrGeometry(matrix:Pick<QRMatrix,'size'|'modules'>,options:QRGeometryOptions={}):QRGeometry{
 const {size,modules}=matrix,far=size-QR_FINDER,cleared=options.arena?qrArenaSize(size):0,origin=(size-cleared)/2,diameter=QR_DOT_RADIUS*2;
 for(let i=colStarts.length;i<size;i++){colStarts.push(`M${(i*10+1)/10} `);rowTails.push(`${i+0.5}${dotArc}${diameter} 0${dotArc}${-diameter} 0`);}
 let path='',dots=0;
 for(let row=0;row<size;row++){
  const tail=rowTails[row]!,at=row*size,start=row<QR_FINDER||row>=far?QR_FINDER:0,end=row<QR_FINDER?far:size;
  if(cleared>0&&row>=origin&&row<origin+cleared){
   for(let c=start;c<origin;c++)if(modules[at+c]){path+=colStarts[c]!+tail;dots++;}
   for(let c=origin+cleared;c<end;c++)if(modules[at+c]){path+=colStarts[c]!+tail;dots++;}
  }else for(let c=start;c<end;c++)if(modules[at+c]){path+=colStarts[c]!+tail;dots++;}
 }
 const finders=[{x:0,y:0},{x:far,y:0},{x:0,y:far}];
 let fp=finderPaths.get(far);
 if(fp===undefined){
  fp='';for(const {x,y} of finders)fp+=roundedSquare(x,y,QR_FINDER,QR_FINDER_RADIUS,true)+roundedSquare(x+1,y+1,5,0.75,false)+roundedSquare(x+2,y+2,3,0.5,true);
  finderPaths.set(far,fp);
 }
 return {size,path:path+fp,dots,finders,arena:cleared?{origin,size:cleared}:null};
}
export interface QRCodeOptions {
 /** Error correction level. Omitted, `high` with an arena and `medium` without; under an arena `low` and `medium` are raised to `quartile`. */
 errorCorrection?:QRErrorCorrection;
 /** Clears the centre for an arena. */
 arena?:boolean;
}
/**
 * The error correction a code is drawn with. Without an arena it is the host's level, or `medium`. An arena covers the centre
 * of the code, so there the default is `high` and a host's `low` or `medium` is raised to `quartile`: with the centre covered,
 * `quartile` and `high` codes decoded in every case tested (tests/qr-model.test.ts), while some `medium` and most `low` ones did not.
 */
export function qrErrorCorrection(errorCorrection:QRErrorCorrection|undefined,arena:boolean):QRErrorCorrection{
 if(!arena)return errorCorrection??'medium';
 return errorCorrection===undefined?'high':errorCorrection==='low'||errorCorrection==='medium'?'quartile':errorCorrection;
}
/**
 * Encodes a value and lays it out, for a renderer: `null` when the value does not fit a QR code, so a component can draw
 * nothing instead of throwing while it renders.
 */
export function qrCodeGeometry(value:string,options:QRCodeOptions={}):QRGeometry|null{
 const arena=options.arena===true;
 try{return qrGeometry(encodeQR(value,{errorCorrection:qrErrorCorrection(options.errorCorrection,arena)}),{arena});}
 catch(error){if(error instanceof QRCapacityError)return null;throw error;}
}
/** Where a renderer draws a code inside a square of `edge` pixels with `quietZone` clear modules on every side. */
export interface QRFrame {
 /** Clear modules on every side, as drawn: never below zero. */
 quietZone:number;
 /** Modules across the square: the symbol and both quiet zones. */
 span:number;
 /** The SVG `viewBox`: module units with the symbol's top-left corner at the origin, so the path needs no transform. */
 viewBox:string;
 /** Pixels per module. */
 unit:number;
 /** Corner radius of the background tile, in modules: half the quiet zone, so a code without one has square corners. */
 tileRadius:number;
 /**
  * The arena's box, half a module inside the cleared square with a one-module corner radius; `null` without an arena.
  * `x`, `size` and `radius` are in modules from the symbol's corner (for a drawing inside the SVG); `left`, `edge` and
  * `corner` are the same box in pixels from the square's corner (for an overlay of fixed size); `inset` and `extent` are
  * its offset and edge as fractions of the square's edge (for an overlay that scales with the square).
  */
 arena:{x:number;size:number;radius:number;left:number;edge:number;corner:number;inset:number;extent:number}|null;
}
/** Lays a geometry out in a square: the view box, the module size and the arena's box. A `quietZone` below zero or not finite counts as zero. */
export function qrFrame(geometry:Pick<QRGeometry,'size'|'arena'>,edge:number,quietZone:number=QR_QUIET_ZONE):QRFrame{
 const quiet=Number.isFinite(quietZone)&&quietZone>0?quietZone:0,span=geometry.size+2*quiet,unit=edge/span,arena=geometry.arena;
 return {quietZone:quiet,span,viewBox:`${-quiet} ${-quiet} ${span} ${span}`,unit,tileRadius:quiet/2,arena:arena?{x:arena.origin+0.5,size:arena.size-1,radius:1,left:(quiet+arena.origin+0.5)*unit,edge:(arena.size-1)*unit,corner:unit,inset:(quiet+arena.origin+0.5)/span,extent:(arena.size-1)/span}:null};
}
/** SVG background dimensions in module units. An explicit tile padding rounds the tile concentrically with the finder rings. */
export function qrTileAttributes({quietZone,span,tileRadius}:QRFrame,tilePadding?:number):{x:number;y:number;width:number;height:number;rx:number}{
 if(!Number.isFinite(tilePadding))return {x:-quietZone,y:-quietZone,width:span,height:span,rx:tileRadius};
 const padding=Math.max(0,Math.min(quietZone,tilePadding as number)),edge=span-2*(quietZone-padding);
 return {x:-padding,y:-padding,width:edge,height:edge,rx:QR_FINDER_RADIUS+padding};
}
