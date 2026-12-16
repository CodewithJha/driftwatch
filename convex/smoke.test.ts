import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import schema from "./schema";
import { modules } from "./test/modules.helper";

describe("convex-test harness", () => {
  it("boots an in-memory backend from the schema", async () => {
    const t = convexTest(schema, modules);
    const result = await t.run(() => Promise.resolve(1 + 1));
    expect(result).toBe(2);
  });
});
