import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ollama } from "ollama";

const {
  createLongMemoryProvider,
  isLongMemoryEnabled,
  closeLongMemoryProvider,
} = await import("../../build/core/longmemory-provider.js");

const { upsertNode, searchGraph } = await import("../../build/core/memory-graph.js");

const originalEmbed = Ollama.prototype.embed;
let fixture = null;

function mockEmbedding() {
  Ollama.prototype.embed = async function ({ input }) {
    const batch = Array.isArray(input) ? input : [input];
    return {
      embeddings: batch.map((text) => {
        const vec = new Array(64).fill(0);
        for (let i = 0; i < Math.min(text.length, 64); i++) vec[i] = (text.charCodeAt(i) % 100) / 100;
        const norm = Math.sqrt(vec.reduce((sum, value) => sum + value * value, 0));
        return norm > 0 ? vec.map((value) => value / norm) : vec;
      }),
    };
  };
}

afterEach(async () => {
  Ollama.prototype.embed = originalEmbed;
  delete process.env.CONTEXTPLUS_MEMORY_PROVIDER;
  delete process.env.CONTEXTPLUS_LONGMEMORY_USER_ID;
  await closeLongMemoryProvider();
  if (fixture) {
    await rm(fixture, { recursive: true, force: true });
    fixture = null;
  }
});

describe("longmemory provider", () => {
  it("stays disabled unless explicitly opted in", () => {
    assert.equal(isLongMemoryEnabled({}), false);
    assert.equal(isLongMemoryEnabled({ CONTEXTPLUS_MEMORY_PROVIDER: "graph" }), false);
    assert.equal(isLongMemoryEnabled({ CONTEXTPLUS_MEMORY_PROVIDER: "longmemory" }), true);
  });

  it("ingests and recalls through the lazy native adapter", async () => {
    const provider = await createLongMemoryProvider();
    try {
      await provider.ingest({ user_id: "alice", text: "I prefer TypeScript" });
      const result = await provider.recall({ text: "What language?", mode: "strict" });
      assert.ok(Array.isArray(result.items));
      assert.ok(result.items.length > 0);
      assert.ok(JSON.stringify(result.items).includes("TypeScript"));
    } finally {
      await provider.close();
    }
  });

  it("mirrors memory graph writes and recalls through the opt-in provider", async () => {
    process.env.CONTEXTPLUS_MEMORY_PROVIDER = "longmemory";
    process.env.CONTEXTPLUS_LONGMEMORY_USER_ID = "alice";
    fixture = await mkdtemp(join(tmpdir(), "contextplus-longmemory-"));
    mockEmbedding();

    await upsertNode(fixture, "note", "Language Preference", "I prefer TypeScript");
    const result = await searchGraph(fixture, "What language?", 0, 3);

    assert.ok(result.direct.some((entry) => entry.node.content.includes("TypeScript")));
  });
});
