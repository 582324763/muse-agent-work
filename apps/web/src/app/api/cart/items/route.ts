import { NextResponse } from "next/server";
import {
  rejectForbiddenPriceFields,
  readJsonBody,
  runRoute,
  type W2RouteContext
} from "../../_lib/http";
import { attachCartCookie, getServices, resolveOrIssueCartToken } from "../../_lib/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE: W2RouteContext = { method: "POST", path: "/api/cart/items" };

export async function POST(request: Request): Promise<Response> {
  return runRoute(request, ROUTE, async () => {
    const body = await readJsonBody(request);
    rejectForbiddenPriceFields(body);
    const { tokenHash, newToken } = resolveOrIssueCartToken(request);
    const data = await getServices().cart.addItem(tokenHash, body);
    const response = NextResponse.json({ data });
    return newToken ? attachCartCookie(response, newToken) : response;
  });
}
