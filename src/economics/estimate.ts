// estimate_cost (DESIGN v1.2 §3.5). Scenario arithmetic over the locked price
// list. Reasoning tokens are billed as output unless already included. Never
// used for reservations: real calls are reserved from the frozen request bound.
import type { CatalogModel, Effort } from "../protocol/types.ts";
import { chargeFor, formatMicro } from "../protocol/money.ts";

export type EstimateInput = {
  modelId: string; effort: Effort; inputTokens: number; outputTokens: number; reasoningTokens?: number; attempts?: number;
};

export type CostEstimate = {
  priceVersion: string;
  estimatedCharge: string | null;
  scenarioUpperCharge: string | null;
  assumptions: string[];
  unknownComponents: string[];
};

export function estimateCost(m: CatalogModel, e: EstimateInput): CostEstimate {
  const attempts = e.attempts ?? 1;
  const reasoning = e.reasoningTokens ?? 0;
  const once = chargeFor(e.inputTokens, m.inputMicroUsdPerMTok) + chargeFor(e.outputTokens + reasoning, m.outputMicroUsdPerMTok);
  const capped = Math.min(e.outputTokens + reasoning, m.maxOutputTokens);
  const upperOnce = chargeFor(e.inputTokens, m.inputMicroUsdPerMTok) + chargeFor(Math.max(capped, m.maxOutputTokens), m.outputMicroUsdPerMTok);
  const supported = m.efforts.includes(e.effort);
  return {
    priceVersion: m.priceVersion,
    estimatedCharge: formatMicro(once * attempts),
    scenarioUpperCharge: formatMicro(upperOnce * attempts),
    assumptions: [
      `${attempts} attempt(s) at the given token counts`,
      "reasoning tokens billed as output",
      "upper bound assumes every attempt uses the model's full output cap",
      ...(supported ? [] : [`effort ${e.effort} is not supported by ${m.id}; a real call would be refused`]),
    ],
    unknownComponents: ["cache read/write pricing", "tool charges", "provider charges outside the price list"],
  };
}
