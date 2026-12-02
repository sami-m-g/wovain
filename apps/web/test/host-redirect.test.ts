import { describe, expect, it } from "vitest";

import { apexRedirect } from "../src/lib/host-redirect";

describe("apexRedirect", () => {
  it("sends www to the apex with its path and query", () => {
    expect(apexRedirect("www.wovain.com", "/pricing", "?plan=free")?.href).toBe(
      "https://wovain.com/pricing?plan=free"
    );
  });

  it("sends the retired nebius demo host to the apex", () => {
    expect(apexRedirect("nebius.wovain.com", "/dashboard", "")?.href).toBe(
      "https://wovain.com/dashboard"
    );
  });

  it("never leaves wovain.com, whatever the path", () => {
    expect(apexRedirect("www.wovain.com", "//evil.example/x", "")?.origin).toBe(
      "https://wovain.com"
    );
    expect(apexRedirect("www.wovain.com", "/\\evil.example", "")?.origin).toBe(
      "https://wovain.com"
    );
  });

  it("redirects an alias whose Host carries a port", () => {
    expect(apexRedirect("www.wovain.com:443", "/", "")?.href).toBe(
      "https://wovain.com/"
    );
  });

  it("redirects only its own aliases, not any www. or nebius. host", () => {
    expect(apexRedirect("www.evil.example", "/", "")).toBeUndefined();
    expect(apexRedirect("nebius.evil.example", "/", "")).toBeUndefined();
  });

  it("leaves the apex and other hosts alone", () => {
    expect(apexRedirect("wovain.com", "/", "")).toBeUndefined();
    expect(apexRedirect("mcp.wovain.com", "/api/mcp", "")).toBeUndefined();
    expect(apexRedirect("localhost:3001", "/", "")).toBeUndefined();
  });
});
