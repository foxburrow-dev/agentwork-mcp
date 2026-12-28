// Free sample responses from the public API. No payment, no wallet.
import { API_ORIGIN, USER_AGENT } from "./version.js";

export const SAMPLES = {
  web_read: "/v1/web/sample",
  pdf_text_extraction: "/v1/pdf/sample",
  sanctions_screen: "/v1/compliance/sanctions-screen/sample",
  table_extract: "/v1/table/extract/example",
  domain_info: "/v1/domain/info/example",
  x402_offer_check: "/v1/x402/offer-check/example",
};

export const EXAMPLES_TOOL = {
  name: "agentwork_examples",
  title: "AgentWork free examples",
  description:
    "Free, no payment: fetch a fixed sample response from AgentWork Web Evidence so you can see the output shape before paying. Optional argument sample: one of " +
    Object.keys(SAMPLES).join(", ") +
    ". Omit it to list the available samples.",
  inputSchema: {
    type: "object",
    properties: {
      sample: { type: "string", enum: Object.keys(SAMPLES), description: "Which free sample to fetch. Omit to list them." },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
};

export async function fetchSample(name, { origin = API_ORIGIN, fetchImpl = fetch } = {}) {
  const path = SAMPLES[name];
  if (!path) throw new Error(`Unknown sample "${name}". Choose one of: ${Object.keys(SAMPLES).join(", ")}`);
  const res = await fetchImpl(origin + path, { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Sample ${name} returned HTTP ${res.status}`);
  return { name, url: origin + path, text };
}

export function listSamples(origin = API_ORIGIN) {
  return Object.entries(SAMPLES).map(([name, path]) => ({ sample: name, url: origin + path }));
}

export async function examplesToolResult(args = {}, opts = {}) {
  if (!args || !args.sample) {
    return { content: [{ type: "text", text: JSON.stringify({ free_samples: listSamples(opts.origin) }, null, 2) }] };
  }
  try {
    const s = await fetchSample(args.sample, opts);
    return { content: [{ type: "text", text: s.text }] };
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: String(err.message || err) }] };
  }
}
