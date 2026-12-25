import { CartVariantIdParamSchema, parseWithDomainError } from "@lumora/core/server";
import {
  rejectForbiddenPriceFields,
  readJsonBody,
  runRoute,
  type W2RouteContext
} from "../../../_lib/http";
import { getServices, requireCartTokenHash } from "../../../_lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ParamsContext = { params: Promise<{ variantId: string }> };

const PATCH_ROUTE: W2RouteContext = { method: "PATCH", path: "/api/cart/items/[variantId]" };
const DELETE_ROUTE: W2RouteContext = { method: "DELETE", path: "/api/cart/items/[variantId]" };

export async function PATCH(request: Request, context: ParamsContext): Promise<Response> {
  return runRoute(request, PATCH_ROUTE, async () => {
    const body = await readJsonBody(request);
    rejectForbiddenPriceFields(body);
    const { variantId } = parseWithDomainError(CartVariantIdParamSchema, await context.params);
    const tokenHash = requireCartTokenHash(request);
    return getServices().cart.updateItem(tokenHash, variantId, body);
  });
}

export async function DELETE(request: Request, context: ParamsContext): Promise<Response> {
  return runRoute(request, DELETE_ROUTE, async () => {
    const { variantId } = parseWithDomainError(CartVariantIdParamSchema, await context.params);
    const tokenHash = requireCartTokenHash(request);
    return getServices().cart.removeItem(tokenHash, variantId);
  });
}
