import { AppError } from "../../utils/api-error.js";

export class DefinitiveGraphError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly errorCode: string,
    message: string,
  ) {
    super(message);
    this.name = "DefinitiveGraphError";
  }
}

/** Outcome of the Graph call is unknown (timeout/5xx after the request may have been sent). */
export class AmbiguousGraphError extends Error {
  constructor(
    message: string,
    public readonly httpStatus: number | null = null,
  ) {
    super(message);
    this.name = "AmbiguousGraphError";
  }
}

export function classifyPublishError(err: unknown): "failed" | "unknown" {
  if (err instanceof AmbiguousGraphError) {
    return "unknown";
  }
  if (err instanceof DefinitiveGraphError) {
    return "failed";
  }
  if (err instanceof AppError) {
    return "failed";
  }
  return "unknown";
}

export function sanitizeGraphMessage(message: string): string {
  return message.replace(/access_token=[^&\s]+/gi, "access_token=[redacted]");
}