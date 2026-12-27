export type ViewMode = 'preview' | 'markdown';
export type Eol = 'lf' | 'crlf' | 'none' | 'mixed';
export type ErrorCode = 'CANCELLED' | 'INVALID_EXTENSION' | 'INVALID_ENCODING' | 'FILE_TOO_LARGE' | 'FILE_MISSING' | 'NOT_REGULAR_FILE' | 'READ_ONLY' | 'PERMISSION_DENIED' | 'READ_FAILED' | 'SAVE_FAILED' | 'EXTERNAL_CONFLICT' | 'WRITE_RACE' | 'DISK_FULL' | 'RECOVERY_FAILED' | 'ASSET_DENIED' | 'ASSET_TOO_LARGE' | 'INVALID_LINK' | 'BUSY' | 'INVALID_SETTINGS' | 'INTERNAL';
export class AppError extends Error {
  constructor(public code: ErrorCode, message: string) { super(message); this.name = 'AppError'; }
}
export interface Settings {
  schemaVersion: 1; theme: 'system' | 'light' | 'dark'; defaultView: ViewMode;
  editorFontSizePx: number; previewFontSizePx: number; wordWrap: boolean;
  lineNumbers: boolean; tabSize: 2 | 4; recoveryEnabled: boolean; confirmExternalLinks: boolean;
}
export interface Metadata {
  handle: string; displayName: string; path: string | null; readOnly: boolean;
  hadUtf8Bom: boolean; originalLineEnding: Eol; hadFinalNewline: boolean;
  originalByteLength: number; lastSavedSha256: string | null; lastSavedMtimeMs: number | null;
}
export interface Opened { metadata: Metadata; text: string; recoveryId?: string }
export interface Saved { metadata: Metadata; committed: boolean; message?: string }
export type ExternalState = 'unchanged' | 'changed' | 'missing' | 'unreadable';
export interface Snapshot {
  schemaVersion: 1; snapshotId: string; displayName: string; originalPath: string | null;
  baselineSha256: string | null; sourceText: string; revision: number; updatedAt: string;
  hadUtf8Bom: boolean; originalLineEnding: Eol;
}
export interface Asset { bytes: number[]; mime: string }
export interface Bridge {
  kind: 'desktop' | 'browser';
  newDocument(): Promise<Opened>;
  open(): Promise<Opened>;
  reload(handle: string): Promise<Opened>;
  release(handle: string): Promise<void>;
  save(handle: string, text: string, revision: number, eol: 'lf' | 'crlf' | null, as: boolean): Promise<Saved>;
  checkExternal(handle: string): Promise<ExternalState>;
  asset(handle: string, ref: string): Promise<Asset>;
  writeRecovery(snapshot: Snapshot): Promise<void>;
  listRecovery(): Promise<Snapshot[]>;
  discardRecovery(id: string): Promise<void>;
  restoreDocument(id: string): Promise<Opened>;
  setTitle?(title: string): Promise<void>;
  setWindowTheme?(theme: Settings['theme']): Promise<void>;
  readSettings(): Promise<{ settings: Settings; warning?: string }>;
  writeSettings(settings: Settings): Promise<void>;
  openUrl(url: string): Promise<void>;
  subscribeLaunch?(callback: (requestId: string) => void): Promise<() => void>;
  readLaunch?(id: string): Promise<Opened>;
  subscribeClose?(callback: () => Promise<boolean>): Promise<() => void>;
}
export interface Decision {
  title: string; message: string; choices: {id: string; label: string; danger?: boolean}[];
}
export type Decide = (decision: Decision) => Promise<string>;
export interface DocumentState {
  metadata: Metadata; text: string; baseline: string; revision: number; savedRevision: number;
  key: number; recovered: boolean; recoveryId: string;
}
export interface State {
  document: DocumentState | null; view: ViewMode; settings: Settings;
  busy: boolean; status: string; error: string | null;
  external: ExternalState; recoveryStatus: string | null; pendingRecovery: Snapshot[];
}
