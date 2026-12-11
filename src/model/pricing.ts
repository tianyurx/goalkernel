import type { CatalogModel, TurnInput, Usage } from "../protocol/types.ts";
import { add, chargeFor } from "../protocol/money.ts";

/** Upper bound for one turn: input upper bound + enforced output cap, rounded up, at the locked price. */
export function maxChargeFor(model: CatalogModel, input: Pick<TurnInput, "inputTokensUpperBound" | "model">): number {
  return add(
    chargeFor(input.inputTokensUpperBound, model.inputMicroUsdPerMTok),
    chargeFor(input.model.maxOutputTokens, model.outputMicroUsdPerMTok),
  );
}

/** Actual charge. Reasoning tokens are billed as output unless the provider already included them. */
export function chargeForUsage(model: CatalogModel, u: Usage): number {
  return add(
    chargeFor(u.inputTokens, model.inputMicroUsdPerMTok),
    chargeFor(u.outputTokens + (u.billedReasoningTokens ?? 0), model.outputMicroUsdPerMTok),
  );
}
