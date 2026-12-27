export type Diagnostic = (level: 'error' | 'warning', code: string, file: string, offset: number, message: string) => void;
export type ReadSource = (file: string, optional?: boolean) => string | null;
/** A required import passes optional=false and the location to report any read failure. */
export type ReadStylesheet = (file: string, optional?: boolean, binary?: false,
  origin?: {file: string; offset: number; request: string}) => string | null;
export interface StylesheetSettings {
  keyframeScope?: string;
  keyframePrefix?: string;
  /** Use this prefix for names defined only in the indicated entry (including its imports). */
  sharedKeyframes?: {entry: string; prefix: string};
  pageOwner?: boolean;
  /** In a global type-only export, admit descendant rules anchored to a visible application ancestor. */
  appAncestorOwner?: string;
  /** In the shadow type-only export, map each app ancestor class to a nonnegative integer host marker. */
  shadowAncestorId?: (className: string) => number;
  virtualHost?: boolean;
  sharing?: boolean;
  owner?: string;
  [name: string]: unknown;
}
export interface StylesheetCompiler {
  compile(entries: string[], read: ReadStylesheet, asset: (url: string, from: string, offset: number) => string,
    diagnostic: Diagnostic, scope?: string, customTags?: string[], settings?: StylesheetSettings): string;
  compileParts(entries: string[], read: ReadStylesheet, asset: (url: string, from: string, offset: number) => string,
    diagnostic: Diagnostic, scope?: string, customTags?: string[], settings?: StylesheetSettings): string[];
  externalRuleParts(parts: string[], owner?: string, settings?: {sharePageSelectors?: boolean; zeroSpecificityParts?: readonly number[]}): Array<Array<[className: string | null, css: string]>>;
  externalRules(css: string, owner?: string, settings?: {sharePageSelectors?: boolean; zeroSpecificityParts?: readonly number[]}): Array<[className: string | null, css: string]>;
  owned(css: string, owner: string, settings?: {zeroSpecificity?: boolean}): string;
}
export function createStylesheetCompiler(options?: {
  tags?: Iterable<string>;
  hostTags?: Record<string, string>;
  /** Cache parsed sources for these entries and their imports in this compiler instance. */
  cacheEntries?: Iterable<string>;
}): StylesheetCompiler;
export function createLessCompiler(options: {
  read: ReadSource; exists(file: string): boolean; diagnostic: Diagnostic; root(): string;
  common?(): string | undefined; records?: unknown[];
}): {compile(output: string): string | null; location(file: string, index: number): unknown; records: unknown[]; generated(): string[]};
