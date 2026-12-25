import {
  DomainError,
  parseWithDomainError,
  ProductSlugParamSchema,
  UsdOnlyQuerySchema
} from "@lumora/core/server";
import { runRoute, type W2RouteContext } from "../../_lib/http";
import { getServices } from "../../_lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE: W2RouteContext = { method: "GET", path: "/api/products/[slug]" };
type ParamsContext = { params: Promise<{ slug: string }> };

export async function GET(request: Request, context: ParamsContext): Promise<Response> {
  return runRoute(request, ROUTE, async () => {
    const url = new URL(request.url);
    parseWithDomainError(UsdOnlyQuerySchema, Object.fromEntries(url.searchParams.entries()));
    const { slug } = parseWithDomainError(ProductSlugParamSchema, await context.params);
    const product = await getServices().catalog.getProductBySlug(slug);
    if (!product) throw new DomainError("NOT_FOUND");
    return product;
  });
}
