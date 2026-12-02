// Hosts that reach apps/web through their own Cloud Run domain mapping but
// aren't its origin: www.wovain.com, and nebius.wovain.com, the retired
// Nebius hackathon demo (infra/index.ts). A domain mapping can't redirect,
// so the app sends each to the apex, keeping the path and query: one origin
// for cookies, Better Auth's trusted origins and the OAuth issuer.
const ALIAS_PREFIXES = ["www.", "nebius."] as const;

// The apex URL to send a request to, or undefined when its host is the
// origin itself.
export const apexRedirect = (host: string, path: string, search: string) => {
  const prefix = ALIAS_PREFIXES.find((alias) => host.startsWith(alias));
  if (prefix === undefined) {
    return;
  }
  const target = new URL(path, `https://${host.slice(prefix.length)}`);
  target.search = search;
  return target;
};
