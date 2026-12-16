# Replayed URL Citations

OpenAI-operated Responses destinations repair replayed `url_citation` annotations to the required
string title and non-negative integer indices through `repairUrlCitationAnnotations` in
`src/adapters/openai-responses/request-strips.ts`. Provider metadata stripping remains an
independent projection. The ordinary HTTP/WS adapter in
`src/adapters/openai-responses/passthrough.ts` applies citation repair only after destination
classification.

The direct native `/responses/compact` path in `src/server/responses/compact.ts` also captures display-only key rate-limit headers at the physical boundary and applies the same
gate in its final body builder for every physical send, including a provider destination refreshed
after key admission. It keeps the shared history free of citation repair so an OpenAI-to-gateway
refresh preserves the gateway's original annotations and the reverse refresh still repairs OpenAI
history. Opting a third-party gateway into native compaction declares protocol support, not
permission to rewrite its citations. `tests/responses/compact-key-selection.test.ts` covers exact
gateway preservation and both refresh directions;
`tests/responses/responses-native-item-extensions-compact.test.ts` covers official API and ChatGPT
compact repair, while `tests/responses/responses-url-citation-title-repair.test.ts` covers ordinary
HTTP/WS projection, helper independence and input immutability.

The same final compact body builder applies the captured exact-model custom-tool policy after
destination-specific citation projection, and only for an explicit `false`: with no declaration
the compact body keeps every custom tool and its history unchanged. A custom-tool history compatibility refusal returns
HTTP 400 before network dispatch and releases host admission without recording a transport failure.
`tests/responses/model-custom-tool-capability.test.ts` covers lowering and collision refusal.

The separate [Responses include normalization](responses-wire-shapes.md) follows its own destination policy; it does not change this projection or its destination boundary.

## Reserved `web.run` in replayed `additional_tools`

Threads that ran through the retired codex-chatgpt-web bridge keep `additional_tools` history items
declaring the model-reserved `web.run` tool (a `web` namespace holding a `run` function, or a flat
`web.run` function). That bridge removed them before native turns; replayed as-is, OpenAI rejects the
whole request with HTTP 400 `Function 'web.run' is reserved for use by this model`. Native Codex never
emits these entries, so `stripReservedWebRunAdditionalTools` in
`src/adapters/openai-responses/request-strips.ts` removes only them from `input` (dropping an item left
with no tools) at the head of the passthrough sanitize chain; other tools, other items and the
top-level `tools` list are unchanged (`tests/adapters/openai/openai-reserved-web-run-additional-tools.test.ts`).
