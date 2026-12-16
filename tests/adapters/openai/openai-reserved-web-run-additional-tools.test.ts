import { expect, test } from "bun:test";
import { createResponsesPassthroughAdapter } from "../../../src/adapters/openai-responses/passthrough";
import { stripReservedWebRunAdditionalTools } from "../../../src/adapters/openai-responses/request-strips";
import { parseRequest } from "../../../src/responses/parser";
import type { OcxProviderConfig } from "../../../src/types";
import { createTestTranslatorBudget } from "../../helpers/translator-budget";

// History left by the retired codex-chatgpt-web bridge: OpenAI answers HTTP 400
// "Function 'web.run' is reserved for use by this model" when it is replayed.
const webNamespace = { type: "namespace", name: "web", description: "web", tools: [
  { type: "function", name: "run", parameters: { type: "object", properties: {} } },
] };
const flatWebRun = { type: "function", name: "web.run", parameters: { type: "object", properties: {} } };
const readFile = { type: "function", name: "read_file", parameters: { type: "object", properties: {} } };
const otherNamespace = { type: "namespace", name: "mcp__cua_repl", tools: [{ type: "function", name: "exec" }] };
const user = { role: "user", content: [{ type: "input_text", text: "continue" }] };

test("removes the web namespace from additional_tools and keeps the other tools", () => {
  const body = { model: "gpt-6.3-astra", input: [user, { type: "additional_tools", id: "at_1", tools: [webNamespace, readFile, otherNamespace] }] };
  const out = stripReservedWebRunAdditionalTools(body) as Record<string, any>;
  expect(out.input).toEqual([user, { type: "additional_tools", id: "at_1", tools: [readFile, otherNamespace] }]);
  expect(body.input[1]).toEqual({ type: "additional_tools", id: "at_1", tools: [webNamespace, readFile, otherNamespace] });
});

test("drops an additional_tools item whose only tools are reserved web.run entries", () => {
  const body = { input: [user, { type: "additional_tools", tools: [webNamespace] }, { type: "additional_tools", tools: [flatWebRun] }, user] };
  expect((stripReservedWebRunAdditionalTools(body) as Record<string, any>).input).toEqual([user, user]);
});

test("leaves non-reserved web namespaces, other items and top-level tools untouched", () => {
  const harmlessWeb = { type: "namespace", name: "web", tools: [{ type: "function", name: "fetch" }] };
  const body = { tools: [flatWebRun], input: [user, { type: "additional_tools", tools: [harmlessWeb, readFile] }, { type: "function_call", name: "web.run", call_id: "c", arguments: "{}" }] };
  expect(stripReservedWebRunAdditionalTools(body)).toBe(body);
});

test("returns the same body when there is no additional_tools item", () => {
  const body = { input: [user] };
  expect(stripReservedWebRunAdditionalTools(body)).toBe(body);
  expect(stripReservedWebRunAdditionalTools({ model: "x" })).toEqual({ model: "x" });
  expect(stripReservedWebRunAdditionalTools(null)).toBe(null);
});

test("canonical ChatGPT forward request no longer carries the reserved web.run history", () => {
  const provider: OcxProviderConfig = { adapter: "openai-responses", authMode: "forward", baseUrl: "https://chatgpt.com/backend-api/codex" };
  const raw = { model: "gpt-6.3-astra", stream: true, store: false, tools: [readFile], input: [
    { type: "additional_tools", tools: [webNamespace] },
    user,
    { type: "additional_tools", tools: [webNamespace, otherNamespace] },
  ] };
  const request = createResponsesPassthroughAdapter(provider).buildRequest(parseRequest(raw), { headers: new Headers(), translatorBudget: createTestTranslatorBudget() });
  request.releaseBodyObservation?.();
  expect(request.body).not.toContain("\"web\"");
  const body = JSON.parse(request.body) as Record<string, any>;
  expect(body.input.filter((item: any) => item.type === "additional_tools")).toEqual([{ type: "additional_tools", tools: [otherNamespace] }]);
});
