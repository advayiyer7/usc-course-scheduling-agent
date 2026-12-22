import { beforeEach, expect, it, vi } from "vitest";
import { inputs } from "../packages/contracts/src/index.js";

const state = vi.hoisted(() => ({
  clients: [] as { onclose?: () => void; close: ReturnType<typeof vi.fn> }[],
  connectGate: undefined as Promise<void> | undefined,
  tools: [] as { name: string; inputSchema: object }[],
  structuredContent: undefined as unknown,
}));
vi.mock("@modelcontextprotocol/sdk/client/index.js", () => ({
  Client: class {
    onclose?: () => void;
    close = vi.fn(async () => this.onclose?.());
    constructor() {
      state.clients.push(this);
    }
    async connect() {
      await state.connectGate;
    }
    async listTools() {
      return { tools: state.tools };
    }
    async callTool() {
      return { structuredContent: state.structuredContent };
    }
  },
}));
vi.mock("@modelcontextprotocol/sdk/client/streamableHttp.js", () => ({
  StreamableHTTPClientTransport: class {},
}));
import { McpCourseTools } from "../apps/companion/src/course-tools.js";

beforeEach(() => {
  state.clients.length = 0;
  state.connectGate = undefined;
  state.tools = Object.keys(inputs).map((name) => ({
    name,
    inputSchema: { type: "object" },
  }));
  state.structuredContent = {
    data: [],
    meta: {
      term_code: null,
      snapshot_version: null,
      checked_at: null,
      fetch_interval: null,
      stale: false,
      coverage_status: "ingested_terms_only",
      warnings: [],
    },
  };
});

it("rejects duplicated advertised tools even when the advertised count matches", async () => {
  const tools = new McpCourseTools();
  state.tools[1] = state.tools[0]!;
  await expect(tools.definitions()).rejects.toThrow("versions do not match");
  await tools.close();
});

it("exports the locally validated schema rather than a server-supplied schema", async () => {
  const tools = new McpCourseTools();
  const definitions = (await tools.definitions()) as {
    name: string;
    inputSchema: Record<string, unknown>;
  }[];
  expect(
    definitions.find((tool) => tool.name === "list_terms")!.inputSchema,
  ).toMatchObject({
    additionalProperties: false,
    properties: { include_archived: { type: "boolean" } },
  });
  await tools.close();
});

it("reconnects the course client after its transport closes", async () => {
  const tools = new McpCourseTools();
  await tools.call("list_terms", {});
  state.clients[0]!.onclose?.();
  await tools.call("list_terms", {});
  expect(state.clients).toHaveLength(2);
  await tools.close();
  await expect(tools.call("list_terms", {})).rejects.toThrow("closed");
  expect(state.clients).toHaveLength(2);
});

it("does not publish a connection that finishes after companion shutdown", async () => {
  let resolve!: () => void;
  state.connectGate = new Promise<void>((done) => {
    resolve = done;
  });
  const tools = new McpCourseTools();
  const starting = tools.definitions();
  const rejected = expect(starting).rejects.toThrow("local course service");
  await tools.close();
  resolve();
  await rejected;
  expect(state.clients[0]!.close).toHaveBeenCalled();
  await expect(tools.definitions()).rejects.toThrow("closed");
});

it.each([undefined, { data: [] }])(
  "returns a safe error for malformed structured content",
  async (value) => {
    state.structuredContent = value;
    const tools = new McpCourseTools();
    await expect(tools.call("list_terms", {})).rejects.toThrow(
      "invalid response",
    );
    await tools.close();
  },
);

it("limits UTF-8 result bytes before returning data to the runtime", async () => {
  (state.structuredContent as { data: unknown }).data = "👋".repeat(120000);
  const tools = new McpCourseTools();
  await expect(tools.call("list_terms", {})).rejects.toThrow("too large");
  await tools.close();
});
