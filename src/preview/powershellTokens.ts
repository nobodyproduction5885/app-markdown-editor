// Bounded, non-executing PowerShell preview highlighting.
// Not a full parser or a claim to replicate live PSReadLine settings.
export type TokenKind='comment'|'string'|'variable'|'parameter'|'keyword'|'command'|'operator'|'type'|'number';
export interface PowerShellPart {text:string;kind:TokenKind|null}
const LIMIT=100_000,MAX_PARTS=12_000;
const keywords=new Set([
 'begin','break','catch','class','continue','do','else','elseif','end',
 'enum','exit','filter','finally','for','foreach','function','hidden','if',
 'in','param','process','return','switch','throw','trap','try','until',
 'using','while','workflow'
]);
const operators=new Set([
 '-and','-as','-band','-bnot','-bor','-bxor','-contains','-eq','-ge','-gt',
 '-in','-is','-isnot','-join','-le','-like','-lt','-match','-ne','-not',
 '-notcontains','-notin','-notlike','-notmatch','-or','-replace',
 '-shl','-shr','-split','-xor','-ceq','-cne','-ieq','-ine'
]);
// Match complete comments, strings and here-strings before their contents.
// \x60 represents the PowerShell backtick escaping character.
const partsRx=/<#[\s\S]*?#>|@"[\s\S]*?"@|@'[\s\S]*?'@|"(?:\x60[\s\S]|[^"\x60])*"|'(?:''|[^'])*'|#[^\r\n]*|\$\{[^}\r\n]*\}|\$[a-zA-Z_?^$][\w:]*|-[a-zA-Z][\w-]*|\[[A-Za-z_][\w.+]*(?:\[\])?\]|\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?)\b|\b[A-Za-z_][\w-]*\b/g;
function classify(text:string,offset:number,source:string):TokenKind|null{
 if(text.startsWith('<#')||text.startsWith('#'))return 'comment';
 if(text.startsWith('"')||text.startsWith("'")||text.startsWith('@"')||text.startsWith("@'"))return 'string';
 if(text.startsWith('$'))return 'variable';
 if(text.startsWith('['))return 'type';
 if(/^(?:0x[\da-f]+|\d)/i.test(text))return 'number';
 const low=text.toLowerCase();
 if(keywords.has(low))return 'keyword';
 if(text.startsWith('-'))return operators.has(low)?'operator':'parameter';
 if(/^[A-Za-z][\w]*-[A-Za-z][\w-]*$/.test(text))return 'command';
 const start=source.lastIndexOf('\n',offset-1)+1;
 const prefix=source.slice(start,offset);
 if(/^\s*(?:&\s*|\.\s*)?$/.test(prefix)||/[|;]\s*$/.test(prefix))return 'command';
 return null;
}
export function tokenizePowerShell(source:string):PowerShellPart[]|null{
 if(source.length>LIMIT)return null;
 const result:PowerShellPart[]=[];
 let position=0;partsRx.lastIndex=0;
 for(let match:RegExpExecArray|null;(match=partsRx.exec(source))!==null;){
  if(match.index>position)result.push({kind:null,text:source.slice(position,match.index)});
  result.push({kind:classify(match[0],match.index,source),text:match[0]});
  position=partsRx.lastIndex;
  if(result.length>MAX_PARTS)return null;
 }
 if(position<source.length)result.push({kind:null,text:source.slice(position)});
 return result;
}
