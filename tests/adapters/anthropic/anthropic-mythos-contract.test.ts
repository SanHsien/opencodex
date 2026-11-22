/**
 * Claude Mythos 5 / 5.1 / 5.2 share the Fable request contract of the same version (claude-api skill
 * model-migration guide, Fable 5.1 and Fable 5.2 sections, read 2026-11-23). Before the alias, a
 * `claude-mythos-*` id matched no family: forced `tool_choice` and sampling fields went out and 400'd.
 */
import { describe, expect, test } from "bun:test";
import { createAnthropicAdapter } from "../../../src/adapters/anthropic";
import {
  rejectsCombinedSampling, rejectsForcedToolChoice, rejectsSamplingParameters, sidecarThinkingOff,
  supportsExplicitThinkingDisable, usesAdaptiveThinking, usesBetweenToolsFloor,
} from "../../../src/adapters/anthropic-model-contract";
import type { OcxParsedRequest, OcxProviderConfig, OcxTool } from "../../../src/types";

const provider = { adapter: "anthropic", baseUrl: "https://api.anthropic.com", apiKey: "sk-x", authMode: "apiKey" } as unknown as OcxProviderConfig;
const TOOL = { name: "lookup", description: "Look something up", parameters: { type: "object", properties: {} } } as OcxTool;

async function wireBody(modelId: string, options: Record<string, unknown>, tools?: OcxTool[]): Promise<Record<string, unknown>> {
  const parsed = {
    modelId, stream: false, options,
    context: { messages: [{ role: "user", content: "hi", timestamp: 0 }], ...(tools ? { tools } : {}) },
  } as unknown as OcxParsedRequest;
  const { body } = await createAnthropicAdapter(provider).buildRequest(parsed);
  return JSON.parse(typeof body === "string" ? body : JSON.stringify(body)) as Record<string, unknown>;
}

const PAIRS = [["claude-mythos-5", "claude-fable-5"], ["claude-mythos-5-1", "claude-fable-5-1"], ["claude-mythos-5-2", "claude-fable-5-2"]] as const;

describe("Claude Mythos wire contract follows the matching Fable version", () => {
  test.each(PAIRS)("%s answers every contract predicate like %s", (mythos, fable) => {
    for (const predicate of [usesAdaptiveThinking, usesBetweenToolsFloor, supportsExplicitThinkingDisable, rejectsForcedToolChoice, rejectsSamplingParameters, rejectsCombinedSampling]) {
      expect(predicate(mythos)).toBe(predicate(fable));
    }
    expect(sidecarThinkingOff(mythos)).toEqual(sidecarThinkingOff(fable));
  });

  test("Mythos 5.1 and 5.2 reject forced tool_choice; Mythos 5 still accepts it", () => {
    expect(rejectsForcedToolChoice("claude-mythos-5-1")).toBe(true);
    expect(rejectsForcedToolChoice("claude-mythos-5-2")).toBe(true);
    expect(rejectsForcedToolChoice("anthropic/claude-mythos-5.2")).toBe(true);
    expect(rejectsForcedToolChoice("claude-mythos-5")).toBe(false);
  });

  test.each(["claude-mythos-5", "claude-mythos-5-1", "claude-mythos-5-2"])("%s drops sampling and has no thinking-off switch", modelId => {
    expect(rejectsSamplingParameters(modelId)).toBe(true);
    expect(usesAdaptiveThinking(modelId)).toBe(true);
    expect(supportsExplicitThinkingDisable(modelId)).toBe(false);
    expect(sidecarThinkingOff(modelId)).toEqual({ output_config: { effort: "low" } });
  });

  test.each(PAIRS)("%s builds the same wire body as %s", async (mythos, fable) => {
    for (const options of [
      { reasoning: "none", temperature: 0.2, topP: 0.9, toolChoice: "required" },
      { reasoning: "high", toolChoice: { name: "lookup" } },
      { temperature: 0.5 },
    ]) {
      const m = await wireBody(mythos, options, [TOOL]);
      const f = await wireBody(fable, options, [TOOL]);
      expect({ ...m, model: undefined }).toEqual({ ...f, model: undefined });
    }
  });

  test("Mythos 5.2 request carries no forced tool_choice, sampling or disabled thinking", async () => {
    const body = await wireBody("claude-mythos-5-2", { reasoning: "none", temperature: 0.2, topP: 0.9, toolChoice: "required" }, [TOOL]);
    expect((body.tool_choice as { type?: string } | undefined)?.type).not.toBe("any");
    expect(body.temperature).toBeUndefined();
    expect(body.top_p).toBeUndefined();
    expect(body.thinking).not.toEqual({ type: "disabled" });
  });
});
