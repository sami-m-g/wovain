import { evlogMiddleware } from "evlog/next";
import createIntlMiddleware from "next-intl/middleware";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { routing } from "@/i18n/routing";
import { CONSENT_REGION_COOKIE, consentRegionFor } from "@/lib/consent";
import { visitorCountry } from "@/lib/geo";
import { apexRedirect } from "@/lib/host-redirect";

const logRequest = evlogMiddleware();
const localize = createIntlMiddleware(routing);

const PERMANENT_REDIRECT = 308;
// Files, Next internals, OAuth metadata and the PostHog proxy (/ingest,
// next.config.ts) keep their paths; pages get a locale.
const UNLOCALIZED = /^\/(?:_next|_vercel|\.well-known|ingest)\/|\.[^/]+$/u;
// A root-level file name or a .well-known document the app doesn't serve
// would otherwise fall into the [locale] segment and fail to render: answer
// 404 here instead. public/ keeps its files in folders (public/brand/).
const ROOT_FILE = /^\/[^/]+\.[^/]+$/u;
const ROOT_FILES = new Set([
  "/apple-icon.png",
  "/icon.png",
  "/icon.svg",
  "/llms.txt",
  "/manifest.webmanifest",
  "/robots.txt",
  "/sitemap.xml",
]);
const UNKNOWN_WELL_KNOWN =
  /^\/\.well-known\/(?!oauth-authorization-server|oauth-protected-resource)/u;
const NOT_FOUND = 404;

const CONSENT_REGION_MAX_AGE = 60 * 60 * 24 * 30;

// Pages stay static: the proxy, not the page, reads the country
// (lib/geo.ts: the edge's header, else a GeoLite2 lookup), and hands
// the browser its consent rule in a cookie that PostHog's setup reads.
const withConsentRegion = (request: NextRequest, response: NextResponse) => {
  const region = consentRegionFor(visitorCountry(request.headers));
  const current = request.cookies.get(CONSENT_REGION_COOKIE)?.value;
  if (region !== undefined && region !== current) {
    response.cookies.set(CONSENT_REGION_COOKIE, region, {
      maxAge: CONSENT_REGION_MAX_AGE,
      path: "/",
      sameSite: "lax",
    });
  }
  return response;
};

export const proxy = (request: NextRequest) => {
  // www.wovain.com and nebius.wovain.com go to the apex (lib/host-redirect.ts).
  const target = apexRedirect(
    request.headers.get("host") ?? "",
    request.nextUrl.pathname,
    request.nextUrl.search
  );
  if (target !== undefined) {
    return NextResponse.redirect(target, PERMANENT_REDIRECT);
  }
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return logRequest(request);
  }
  const unknownFile =
    (ROOT_FILE.test(pathname) && !ROOT_FILES.has(pathname)) ||
    UNKNOWN_WELL_KNOWN.test(pathname);
  if (unknownFile) {
    return new NextResponse(null, { status: NOT_FOUND });
  }
  if (UNLOCALIZED.test(pathname)) {
    return NextResponse.next();
  }
  return withConsentRegion(request, localize(request));
};

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
