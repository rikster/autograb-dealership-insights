import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import { ErrorResponseSchema, PublicResponseSchema, QueryRequestSchema } from "@dealership-insights/contracts";
import type { DealershipInsightsRepository } from "@dealership-insights/db";
import { createDatabase, InMemoryRepository, makeDemoData, NeonRepository } from "@dealership-insights/db";
import { BoundedOrchestrator, MockModelGateway, type ModelGateway } from "@dealership-insights/orchestrator";

export type ApplicationMode = "demo" | "live";
const DEMO_SNAPSHOT_AT = "2026-08-12T00:01:00.000Z";

export interface AppOptions {
  logger?: boolean;
  repository?: DealershipInsightsRepository;
  model?: ModelGateway;
  mode?: ApplicationMode;
}

export function buildApp(options: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, genReqId: () => crypto.randomUUID() });
  const mode: ApplicationMode = options.mode ?? (process.env.APP_MODE === "live" ? "live" : "demo");
  const isDemoMode = mode === "demo";
  const demoNow = () => new Date(DEMO_SNAPSHOT_AT);
  const repository = options.repository ?? (isDemoMode
    ? new InMemoryRepository(makeDemoData(demoNow()), { keepFresh: true, now: demoNow })
    : process.env.DATABASE_URL
      ? new NeonRepository(createDatabase())
      : new InMemoryRepository(makeDemoData(), { keepFresh: true }));
  const model = options.model ?? (isDemoMode ? new MockModelGateway() : undefined);
  const orchestrator = new BoundedOrchestrator(repository, {
    ...(model ? { model } : {}),
    ...(isDemoMode && !options.repository ? { now: demoNow } : {}),
  });
  const allowlist = new Set((process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",").map((origin) => origin.trim()));
  void app.register(cors, {
    origin(origin, callback) {
      if (!origin || allowlist.has(origin)) callback(null, true);
      else callback(new Error("Origin is not allowed"), false);
    },
    methods: ["GET", "POST"],
  });

  app.get("/health", async () => ({ status: "ok", service: "dealership-insights-api" }));
  app.get("/ready", async () => ({
    status: "ready",
    appMode: mode,
    modelMode: isDemoMode ? "mock" : process.env.MODEL_MODE ?? "mock",
    dataMode: isDemoMode ? "prepared-demo" : process.env.DATABASE_URL ? "neon" : "memory",
  }));

  app.get("/v1/demo/principals", async () => (await repository.listPrincipals()).map(({ id, name, description }) => ({ id, name, description })));
  app.get("/v1/demo/scenarios", async () => isDemoMode ? [
    { id: "normal", label: "Prepared demo dataset", description: "Deterministic snapshot; no refresh required", production: false },
  ] : [
    { id: "normal", label: "Fresh data", description: "Freshness checks passed", production: false },
    { id: "stale-inventory", label: "Inventory needs refresh", description: "Inventory needs refreshing before analysis", production: false },
    { id: "stale-valuation", label: "Valuation data needs refresh", description: "Valuation data needs refreshing before analysis", production: false },
    { id: "catalogue-timeout", label: "Catalogue temporarily unavailable", description: "The catalogue source is temporarily unavailable", production: false },
    { id: "forbidden-site", label: "Outside this role’s access", description: "The selected role cannot access the requested site", production: false },
  ]);

  app.post("/v1/query", async (request, reply) => {
    const parsed = QueryRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const body = ErrorResponseSchema.parse({
        status: "failed", requestId: request.id, message: "Invalid query request.",
        issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      });
      return reply.code(400).send(body);
    }
    // Demo mode deliberately neutralises fault-injection scenarios. The public
    // presentation always runs against the bundled, current in-memory snapshot.
    const query = isDemoMode ? { ...parsed.data, scenario: "normal" as const } : parsed.data;
    const response = PublicResponseSchema.parse(await orchestrator.query(query));
    request.log.info({ workflowRequestId: response.requestId, status: response.status, timingsMs: response.timingsMs, sourceCalls: response.budgets.sourceCallsUsed }, "bounded query completed");
    return reply.code(200).send(response);
  });

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ err: error, requestId: request.id }, "unexpected API failure");
    const body = ErrorResponseSchema.parse({ status: "failed", requestId: request.id, message: "The API could not complete the request." });
    const statusCode = typeof error === "object" && error !== null && "statusCode" in error && typeof error.statusCode === "number" && error.statusCode < 500 ? error.statusCode : 500;
    void reply.code(statusCode).send(body);
  });

  return app;
}
