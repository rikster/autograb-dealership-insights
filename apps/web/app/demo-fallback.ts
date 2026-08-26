import type {
  Answer,
  AuthorisedScope,
  Evidence,
  ExecutionPlan,
  InterpretedQuestion,
  Metric,
  PublicResponse,
  SourceName,
  SourceResult,
} from "@dealership-insights/contracts";

const SNAPSHOT_TIME = "2026-08-12T00:00:00.000Z";
const REQUEST_ID = "00000000-0000-4000-8000-000000000001";

const dealershipScope: AuthorisedScope = {
  principalId: "head-office-analyst",
  type: "dealership",
  displayName: "Sydney Central",
  dealershipIds: ["d-sydney-central"],
};

const regionScope: AuthorisedScope = {
  principalId: "head-office-analyst",
  type: "region",
  displayName: "NSW",
  dealershipIds: ["d-sydney-central", "d-newcastle", "d-parramatta"],
  regionId: "r-nsw",
};

function preparedSource(source: SourceName, rowCount: number): SourceResult {
  return {
    source,
    sourceTime: SNAPSHOT_TIME,
    fetchedAt: SNAPSHOT_TIME,
    freshness: {
      classification: "fresh",
      ageSeconds: 0,
      maxAgeSeconds: null,
      reason: "Prepared demo snapshot; live freshness policy is not applied",
    },
    rowCount,
    required: true,
    error: null,
  };
}

function answeredResponse(options: {
  scope: AuthorisedScope;
  interpretation: InterpretedQuestion;
  plan: ExecutionPlan;
  summary: string;
  metrics: Metric[];
  evidence: Evidence[];
  sources: SourceResult[];
  caveats?: string[];
}): PublicResponse {
  const answer: Answer = {
    summary: options.summary,
    bullets: [{ text: options.summary, evidenceIds: options.metrics.flatMap((metric) => metric.evidenceIds) }],
    caveats: [
      `Resolved scope: ${options.scope.displayName}.`,
      "Prepared demo snapshot dated 12 Aug 2026.",
      ...(options.caveats ?? []),
    ],
  };

  return {
    requestId: REQUEST_ID,
    status: "answered",
    answer,
    resolvedScope: options.scope,
    interpretation: options.interpretation,
    plan: options.plan,
    metrics: options.metrics,
    evidence: options.evidence,
    sources: options.sources,
    validation: {
      passed: true,
      checks: [
        { name: "prepared_demo_sources", passed: true, detail: "Bundled demo sources are available without a live refresh" },
        { name: "numeric_invariants", passed: true, detail: "All metrics are finite, non-negative, and counts are integers" },
        { name: "evidence_coverage", passed: true, detail: "Every metric maps to bundled supporting evidence" },
      ],
    },
    timingsMs: { total: 0, planner: 0, authorisation: 0, sources: 0, analytics: 0, answer: 0 },
    budgets: { sourceCallsUsed: options.sources.length, sourceCallsMax: 6, plannerAttemptsUsed: 1, plannerAttemptsMax: 2 },
  };
}

function stockAgeingResponse(): PublicResponse {
  const evidence: Evidence[] = [
    { id: "E001", source: "inventory", label: "V001: 104 days", detail: "Active inventory, price $55,000", sourceTime: SNAPSHOT_TIME, vehicleId: "V001" },
    { id: "E002", source: "inventory", label: "V002: 89 days", detail: "Active inventory, price $42,000", sourceTime: SNAPSHOT_TIME, vehicleId: "V002" },
  ];
  return answeredResponse({
    scope: dealershipScope,
    interpretation: { intent: "stock_ageing", scopeType: "dealership", scopeTerm: "Sydney Central", filters: { minDaysOnLot: 60 }, metric: "vehicle_count", needsClarification: false },
    plan: { intent: "stock_ageing", metric: "vehicle_count", steps: [{ source: "inventory", required: true, mode: "parallel", maxRows: 10_000 }] },
    summary: "2 active vehicles are at least 60 days old.",
    metrics: [{ id: "stock-count", name: "vehicle_count", label: "Vehicles at least 60 days old", value: 2, unit: "count", evidenceIds: ["E001", "E002"], dimensions: {} }],
    evidence,
    sources: [preparedSource("inventory", 3)],
  });
}

function marketPricingResponse(): PublicResponse {
  const evidence: Evidence[] = [
    { id: "E001", source: "valuation", label: "V001: 22.2% above market", detail: "Listed $55,000; market $45,000", sourceTime: SNAPSHOT_TIME, vehicleId: "V001" },
  ];
  return answeredResponse({
    scope: dealershipScope,
    interpretation: { intent: "market_pricing", scopeType: "dealership", scopeTerm: "Sydney Central", filters: { minPercentAboveMarket: 10 }, metric: "price_delta_percent", needsClarification: false },
    plan: { intent: "market_pricing", metric: "price_delta_percent", steps: [
      { source: "inventory", required: true, mode: "parallel", maxRows: 10_000 },
      { source: "valuation", required: true, mode: "parallel", maxRows: 10_000 },
    ] },
    summary: "1 vehicle is more than 10% above market.",
    metrics: [{ id: "market-count", name: "vehicle_count", label: "Vehicles more than 10% above market", value: 1, unit: "count", evidenceIds: ["E001"], dimensions: {} }],
    evidence,
    sources: [preparedSource("inventory", 3), preparedSource("valuation", 3)],
    caveats: ["1 zero-valued valuation was excluded to prevent division by zero."],
  });
}

function regionalAgeingResponse(): PublicResponse {
  const evidence: Evidence[] = [
    { id: "E001", source: "catalogue", label: "Toyota Camry: 114.0 average days", detail: "1 active matched vehicle", sourceTime: SNAPSHOT_TIME },
    { id: "E002", source: "catalogue", label: "Toyota Corolla: 114.0 average days", detail: "1 active matched vehicle", sourceTime: SNAPSHOT_TIME },
    { id: "E003", source: "catalogue", label: "Toyota RAV4: 104.0 average days", detail: "1 active matched vehicle", sourceTime: SNAPSHOT_TIME },
  ];
  return answeredResponse({
    scope: regionScope,
    interpretation: { intent: "regional_model_ageing", scopeType: "region", scopeTerm: "NSW", filters: { make: "Toyota" }, metric: "average_days_on_lot", needsClarification: false },
    plan: { intent: "regional_model_ageing", metric: "average_days_on_lot", steps: [
      { source: "inventory", required: true, mode: "parallel", maxRows: 10_000 },
      { source: "catalogue", required: true, mode: "lazy_batch", maxRows: 10_000 },
    ] },
    summary: "Toyota Camry is ageing fastest at 114.0 average days on lot.",
    metrics: [
      { id: "model-1", name: "average_days_on_lot", label: "Toyota Camry", value: 114, unit: "days", evidenceIds: ["E001"], dimensions: { rank: "1", vehicleCount: "1" } },
      { id: "model-2", name: "average_days_on_lot", label: "Toyota Corolla", value: 114, unit: "days", evidenceIds: ["E002"], dimensions: { rank: "2", vehicleCount: "1" } },
      { id: "model-3", name: "average_days_on_lot", label: "Toyota RAV4", value: 104, unit: "days", evidenceIds: ["E003"], dimensions: { rank: "3", vehicleCount: "1" } },
    ],
    evidence,
    sources: [preparedSource("inventory", 5), preparedSource("catalogue", 4)],
    caveats: ["Vehicles without a catalogue match were excluded from model ranking."],
  });
}

function unsupportedResponse(): PublicResponse {
  const message = "The prepared demo supports stock ageing, market pricing and regional model ageing. Choose one of the sample questions to continue.";
  return {
    requestId: REQUEST_ID,
    status: "refused",
    answer: null,
    message,
    resolvedScope: null,
    interpretation: null,
    plan: null,
    metrics: [],
    evidence: [],
    sources: [],
    validation: { passed: false, checks: [{ name: "demo_scope", passed: false, detail: message }], refusalReason: message },
    timingsMs: { total: 0 },
    budgets: { sourceCallsUsed: 0, sourceCallsMax: 6, plannerAttemptsUsed: 0, plannerAttemptsMax: 2 },
  };
}

export function getBundledDemoResponse(question: string): PublicResponse {
  if (/above market|market pric/i.test(question)) return marketPricingResponse();
  if (/models?.*ageing|ageing fastest/i.test(question)) return regionalAgeingResponse();
  if (/stock|vehicles?.*(?:days?|old)|days? on lot/i.test(question)) return stockAgeingResponse();
  return unsupportedResponse();
}

export function shouldUseBundledDemoResponse(response: PublicResponse): boolean {
  return response.status === "failed" || response.sources.some((source) => source.error || source.freshness.classification !== "fresh");
}
