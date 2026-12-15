import { describe, expect, it } from "vitest";
import { classifyResult, classifyThrown, extractIssueUrl, isConfigBug } from "./composioResult";

const named = (name: string, message = "x") => {
  const e = new Error(message);
  e.name = name;
  return e;
};

describe("extractIssueUrl", () => {
  it("finds html_url at the top level and in nested levels", () => {
    expect(extractIssueUrl({ data: { html_url: "https://github.com/a/b/issues/1" } })).toBe(
      "https://github.com/a/b/issues/1",
    );
    expect(
      extractIssueUrl({ data: { details: { html_url: "https://github.com/a/b/issues/2" } } }),
    ).toBe("https://github.com/a/b/issues/2");
    expect(
      extractIssueUrl({
        data: { response_data: { data: { html_url: "https://github.com/a/b/issues/3" } } },
      }),
    ).toBe("https://github.com/a/b/issues/3");
  });
  it("parses a JSON string payload and returns undefined when absent or unsafe", () => {
    expect(extractIssueUrl({ data: '{"html_url":"https://github.com/a/b/issues/4"}' })).toBe(
      "https://github.com/a/b/issues/4",
    );
    expect(extractIssueUrl({ data: "not json" })).toBeUndefined();
    expect(extractIssueUrl({ data: { number: 1 } })).toBeUndefined();
    expect(extractIssueUrl({ data: { html_url: "javascript:x" } })).toBeUndefined();
    expect(extractIssueUrl({})).toBeUndefined();
  });
});

describe("classifyResult", () => {
  it("treats successful as sent, with the issue url for GitHub only", () => {
    expect(
      classifyResult("github", {
        successful: true,
        data: { html_url: "https://github.com/a/b/issues/1" },
      }),
    ).toEqual({ kind: "sent", externalUrl: "https://github.com/a/b/issues/1" });
    expect(classifyResult("github", { successful: true, data: {} })).toEqual({
      kind: "sent",
      externalUrl: undefined,
    });
    expect(classifyResult("slack", { successful: true, data: { ts: "1.2" } })).toEqual({
      kind: "sent",
    });
  });
  it.each([
    ["Bad credentials", "auth"],
    ["HTTP 403 Forbidden", "auth"],
    ["Resource not accessible by integration", "auth"],
    ["account not connected", "auth"],
    ["Not Found", "fatal"],
    ["Issues are disabled for this repo (410)", "fatal"],
    ["Must have push access", "fatal"],
    ["rate limit exceeded", "retry"],
    ["HTTP 503", "retry"],
    ["Gateway timeout 504", "retry"],
    ["something odd", "retry"],
  ])("classifies GitHub error %s as %s", (error, kind) => {
    expect(classifyResult("github", { successful: false, error }).kind).toBe(kind);
  });
  it("maps Slack membership errors to the invite message and other Slack errors by text", () => {
    for (const error of ["not_in_channel", "channel_is_archived", "channel_not_found"]) {
      expect(classifyResult("slack", { successful: false, error })).toEqual({
        kind: "fatal",
        reason: "Invite the connected user to the channel",
      });
    }
    expect(classifyResult("slack", { successful: false, error: "team_not_found" }).kind).toBe(
      "fatal",
    );
    expect(classifyResult("slack", { successful: false, error: "invalid_auth" }).kind).toBe("auth");
    expect(classifyResult("slack", { successful: false, error: "ratelimited" }).kind).toBe("retry");
  });
  it("does not match status codes inside longer numbers, and redacts tokens in reasons", () => {
    expect(classifyResult("github", { successful: false, error: "id 14013 failed" }).kind).toBe(
      "retry",
    );
    const r = classifyResult("github", {
      successful: false,
      error: "failed with ghp_abcdefghij12345",
    });
    expect(r).toMatchObject({ kind: "retry" });
    expect(JSON.stringify(r)).not.toContain("ghp_");
  });
  it("handles a failure with no message", () => {
    expect(classifyResult("slack", { successful: false })).toMatchObject({ kind: "retry" });
  });
});

describe("classifyThrown", () => {
  it("retries cancelled and aborted requests", () => {
    expect(classifyThrown(named("ComposioRequestCancelledError"))).toEqual({
      kind: "retry",
      reason: "timeout",
    });
    expect(classifyThrown(named("TimeoutError"))).toEqual({ kind: "retry", reason: "timeout" });
  });
  it("treats config bugs as fatal and flags them", () => {
    const v = named("ComposioToolVersionRequiredError");
    expect(classifyThrown(v).kind).toBe("fatal");
    expect(isConfigBug(v)).toBe(true);
    expect(classifyThrown(named("ComposioToolNotFoundError")).kind).toBe("fatal");
    expect(isConfigBug(new Error("rate limit"))).toBe(false);
  });
  it("classifies missing accounts as auth and network failures as retry", () => {
    expect(classifyThrown(named("ComposioConnectedAccountNotFoundError")).kind).toBe("auth");
    expect(classifyThrown(new Error("fetch failed")).kind).toBe("retry");
    expect(classifyThrown("weird")).toMatchObject({ kind: "retry" });
  });
});
