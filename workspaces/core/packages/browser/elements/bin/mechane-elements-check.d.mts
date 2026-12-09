export type CheckError = {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
};

export type UnsafeRef = { readonly file: string; readonly line: number };

export type CheckReport = {
  readonly errors: ReadonlyArray<CheckError>;
  readonly unsafeRefs: ReadonlyArray<UnsafeRef>;
  readonly fileCount: number;
};

export type CheckOptions = { readonly cwd?: string; readonly allowUnsafe?: boolean; readonly maxUnsafe?: number };

export declare function checkElementsPaths(scanPaths: ReadonlyArray<string>, options?: CheckOptions): CheckReport;

export type CheckCliResult = { readonly ok: boolean; readonly output: string };

export declare function runCheckCli(): CheckCliResult;
