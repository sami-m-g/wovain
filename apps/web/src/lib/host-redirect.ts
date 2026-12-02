// Hosts that reach apps/web through their own Cloud Run domain mapping but
// aren't its origin: www.wovain.com, and nebius.wovain.com, the retired
// Nebius hackathon demo (infra/index.ts). A domain mapping can't redirect,
// so the app sends each to the apex, keeping the path and query: one origin
// for cookies, Better Auth's trusted origins and the OAuth issuer.
const APEX = "https://wovain.com";
// Exact hosts only: the Host header is the client's, so a prefix match would
// redirect any host it chose.
const ALIASES = new Set(["www.wovain.com", "nebius.wovain.com"]);

// The apex URL to send a request to, or undefined when its host isn't an
// alias. The path is set, never resolved against the apex, so a path such
// as `//evil.example` stays on wovain.com.
export const apexRedirect = (host: string, path: string, search: string) => {
  // The Host header may carry a port (`www.wovain.com:443`).
  const name = host.toLowerCase().replace(/:\d+$/u, "");
  if (!ALIASES.has(name)) {
    return;
  }
  const target = new URL(APEX);
  target.pathname = path;
  target.search = search;
  return target;
};
