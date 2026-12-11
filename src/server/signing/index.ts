import { verifyGithubWebhook } from "./github";
import {
  type HeaderMap,
  signStandardWebhook,
  verifyStandardWebhook,
} from "./standard-webhooks";

export type VerificationScheme = "STANDARD_WEBHOOKS" | "GITHUB" | "NONE";
export type VerificationResult = "VERIFIED" | "FAILED" | "SKIPPED";

export interface VerifyBySchemeInput {
  scheme: VerificationScheme;
  headers: HeaderMap;
  body: Uint8Array;
  secret: string;
  now?: () => number;
}

export interface VerifyBySchemeOutput {
  result: VerificationResult;
  reason?: string;
}

export function verifyByScheme(
  input: VerifyBySchemeInput,
): VerifyBySchemeOutput {
  switch (input.scheme) {
    case "NONE":
      return { result: "SKIPPED" };

    case "STANDARD_WEBHOOKS": {
      const check = verifyStandardWebhook({
        headers: input.headers,
        body: input.body,
        secret: input.secret,
        now: input.now,
      });
      return check.valid
        ? { result: "VERIFIED" }
        : { result: "FAILED", reason: check.reason };
    }

    case "GITHUB": {
      const check = verifyGithubWebhook({
        headers: input.headers,
        body: input.body,
        secret: input.secret,
      });
      return check.valid
        ? { result: "VERIFIED" }
        : { result: "FAILED", reason: check.reason };
    }

    default: {
      const exhaustive: never = input.scheme;
      throw new Error(`Unsupported verification scheme: ${String(exhaustive)}`);
    }
  }
}

export { signStandardWebhook, verifyStandardWebhook, verifyGithubWebhook };
export type { HeaderMap };
