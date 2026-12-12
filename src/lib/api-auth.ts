import "server-only";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { validateApiToken } from "@/lib/integration-tokens";

export type ApiContext = {
  userId: string;
  accessLevel: "read" | "read_write";
  tokenId: string;
  supabase: ReturnType<typeof createServiceClient>;
};

export async function authenticateApiRequest(
  request: Request,
): Promise<ApiContext | null> {
  const auth = request.headers.get("authorization");
  if (!auth || !auth.startsWith("Bearer ")) return null;

  const bearerValue = auth.slice(7);
  const result = await validateApiToken(bearerValue);
  if (!result) return null;

  return {
    ...result,
    supabase: createServiceClient(),
  };
}

export function unauthorizedResponse() {
  return NextResponse.json(
    { error: "Invalid or missing API token." },
    { status: 401 },
  );
}

export function forbiddenResponse(message = "Write access required.") {
  return NextResponse.json({ error: message }, { status: 403 });
}

export function requireWriteAccess(ctx: ApiContext): NextResponse | null {
  if (ctx.accessLevel !== "read_write") {
    return forbiddenResponse();
  }
  return null;
}
