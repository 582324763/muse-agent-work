import { parseWithDomainError, UsdOnlyQuerySchema } from "@lumora/core/server";
import { runRoute, type W2RouteContext } from "../_lib/http";
import { getServices, requireCartTokenHash } from "../_lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE: W2RouteContext = { method: "GET", path: "/api/cart" };

export async function GET(request: Request): Promise<Response> {
  return runRoute(request, ROUTE, () => {
    const url = new URL(request.url);
    parseWithDomainError(UsdOnlyQuerySchema, Object.fromEntries(url.searchParams.entries()));
    const tokenHash = requireCartTokenHash(request);
    return getServices().cart.getCart(tokenHash);
  });
}
