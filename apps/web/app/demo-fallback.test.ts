import { describe, expect, it } from "vitest";
import { PublicResponseSchema } from "@dealership-insights/contracts";
import { getBundledDemoResponse, shouldUseBundledDemoResponse } from "./demo-fallback";

describe("bundled demo fallback", () => {
  it.each([
    ["Which vehicles at Sydney Central have been in stock over 60 days?", "stock_ageing"],
    ["Which vehicles at Sydney Central are more than 10% above market?", "market_pricing"],
    ["Which Toyota models are ageing fastest in NSW?", "regional_model_ageing"],
  ])("returns a complete validated answer for %s", (question, intent) => {
    const response = PublicResponseSchema.parse(getBundledDemoResponse(question));
    expect(response.status).toBe("answered");
    expect(response.interpretation?.intent).toBe(intent);
    expect(response.answer).not.toBeNull();
    expect(response.metrics.length).toBeGreaterThan(0);
    expect(response.evidence.length).toBeGreaterThan(0);
    expect(response.sources.every((source) => source.freshness.classification === "fresh")).toBe(true);
  });

  it("only replaces technical or source-freshness failures", () => {
    const answered = getBundledDemoResponse("Which vehicles at Sydney Central have been in stock over 60 days?");
    expect(shouldUseBundledDemoResponse(answered)).toBe(false);
    expect(shouldUseBundledDemoResponse({ ...answered, status: "failed" })).toBe(true);
    expect(shouldUseBundledDemoResponse({
      ...answered,
      sources: answered.sources.map((source) => ({ ...source, freshness: { ...source.freshness, classification: "stale" as const } })),
    })).toBe(true);
  });
});
