import { test } from "node:test";
import assert from "node:assert/strict";
import { AnthropicGateway, toAnthropic } from "../../src/model/anthropic.ts";

test("kernel context maps to Messages API turns with paired tool_use / tool_result", () => {
  const r = toAnthropic([
    { role: "system", content: "rules" },
    { role: "user", content: "objective" },
    { role: "assistant", content: "", toolCalls: [{ id: "t1:0", name: "execute", args: { toolId: "files.list" } }, { id: "t1:1", name: "budget_status", args: {} }] },
    { role: "tool", toolCallId: "t1:0", name: "execute", content: { ok: true } },
    { role: "tool", toolCallId: "t1:1", name: "budget_status", content: { ok: true } },
    { role: "system", content: "kernel note" },
  ] as never);
  assert.equal(r.system, "rules");
  assert.deepEqual(r.messages.map((m) => m.role), ["user", "assistant", "user"]);
  const results = (r.messages[2]!.content as { type: string; tool_use_id?: string }[]);
  assert.deepEqual(results.map((b) => b.type), ["tool_result", "tool_result", "text"]);
  assert.equal(results[0]!.tool_use_id, "t1_0");
  assert.equal((r.messages[1]!.content as { id?: string }[])[0]!.id, "t1_0");
});

test("with no host-wide paid cap configured, a paid call is refused before any request", async () => {
  delete process.env.GOALKERNEL_PAID_CAP_USD;
  const model = { id: "anthropic:claude-haiku-5-5", provider: "anthropic", efforts: ["none"], maxContextTokens: 200000, maxOutputTokens: 16000, toolsSupported: true, priceVersion: "a1", inputMicroUsdPerMTok: 100000, outputMicroUsdPerMTok: 500000 };
  const gw = new AnthropicGateway([model as never], { kind: "anthropic" });
  await assert.rejects(
    gw.turn({ attemptId: "x", model: { modelId: model.id, effort: "none", maxOutputTokens: 1000 } as never, messages: [], tools: [], inputTokensUpperBound: 1000, priceVersion: "a1" }, new AbortController().signal),
    /paid cap/,
  );
});
