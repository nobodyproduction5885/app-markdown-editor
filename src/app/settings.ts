import type {Settings} from '../document/types';
export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  schemaVersion: 1, theme: 'system', defaultView: 'preview', editorFontSizePx: 14,
  previewFontSizePx: 16, wordWrap: true, lineNumbers: false, tabSize: 2,
  recoveryEnabled: true, confirmExternalLinks: true,
});
export function validateSettings(value: unknown): {settings: Settings; warning?: string} {
  const out = {...DEFAULT_SETTINGS};
  if (value == null) return {settings: out};
  if (typeof value !== 'object' || Array.isArray(value)) return {settings: out, warning: 'Invalid preferences were reset.'};
  const r=value as Record<string, unknown>;
  let invalid = r.schemaVersion !== 1;
  if (invalid) return {settings: out, warning: 'Unsupported preferences version. Safe defaults are in use.'};
  const oneOf=(key: keyof Settings, choices: readonly unknown[]) => {
    if (choices.includes(r[key])) (out as unknown as Record<string, unknown>)[key]=r[key]; else invalid=true;
  };
  oneOf('theme',['system','light','dark']); oneOf('defaultView',['preview','markdown']); oneOf('tabSize',[2,4]);
  for (const k of ['wordWrap','lineNumbers','recoveryEnabled','confirmExternalLinks'] as const) {
    if (typeof r[k] === 'boolean') out[k]=r[k] as boolean; else invalid=true;
  }
  for(const [k,min,max] of [['editorFontSizePx',11,24],['previewFontSizePx',12,28]] as const) {
    if(typeof r[k]==='number' && Number.isInteger(r[k]) && (r[k] as number)>=min && (r[k] as number)<=max) out[k]=r[k] as number;
    else invalid=true;
  }
  return {settings:out,...(invalid?{warning:'Some invalid preferences were reset to safe defaults.'}:{})};
}
