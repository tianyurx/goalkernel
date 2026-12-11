import type { ErrorCode, SyscallError } from "./types.ts";

export class KernelError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  constructor(code: ErrorCode, message: string, retryable = false) {
    super(`${code}: ${message}`);
    this.code = code;
    this.retryable = retryable;
  }
  toSyscallError(): SyscallError {
    return { code: this.code, message: this.message.slice(this.code.length + 2), retryable: this.retryable };
  }
}

export function fail(code: ErrorCode, message: string, retryable = false): never {
  throw new KernelError(code, message, retryable);
}

export function asSyscallError(e: unknown): SyscallError {
  if (e instanceof KernelError) return e.toSyscallError();
  return { code: "UNAVAILABLE", message: "internal kernel error", retryable: false };
}
