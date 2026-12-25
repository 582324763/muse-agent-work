import { parseWithDomainError, SoftLaunchProductListQuerySchema } from "@lumora/core/server";
import { runRoute, type W2RouteContext } from "../_lib/http";
import { getServices } from "../_lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE: W2RouteContext = { method: "GET", path: "/api/products" };

export async function GET(request: Request): Promise<Response> {
  return runRoute(request, ROUTE, () => {
    const url = new URL(request.url);
    const query = parseWithDomainError(
      SoftLaunchProductListQuerySchema,
      Object.fromEntries(url.searchParams.entries())
    );
    return getServices().catalog.listProducts(query);
  });
}
