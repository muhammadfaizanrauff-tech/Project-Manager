"use server";

import { revalidatePath } from "next/cache";
import { recordAudit } from "@/lib/audit";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import {
  generateToken,
  encryptToken,
} from "@/lib/integration-tokens";
import { createServiceClient } from "@/lib/supabase/service";

async function requireAdmin() {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") {
    throw new Error("Not authorized.");
  }
  return profile;
}

export async function requestIntegrationToken(
  name: string,
  accessLevel: "read" | "read_write",
  reason?: string,
) {
  const user = await getCurrentUser();
  if (!user) return { error: "Not signed in." };

  const trimmed = name.trim();
  if (!trimmed) return { error: "A name is required." };

  const service = createServiceClient();

  const { data: pending } = await service
    .from("integration_token_requests")
    .select("id")
    .eq("requested_by", user.id)
    .eq("status", "pending");
  if (pending && pending.length >= 5) {
    return { error: "You already have 5 pending requests. Wait for them to be reviewed." };
  }

  const { error } = await service.from("integration_token_requests").insert({
    requested_by: user.id,
    name: trimmed,
    access_level: accessLevel,
    reason: reason?.trim() || null,
  });

  if (error) return { error: error.message };

  void recordAudit({
    actorId: user.id,
    action: "token.request",
    entityType: "token_request",
    entityName: trimmed,
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function approveTokenRequest(requestId: string) {
  const admin = await requireAdmin();
  const service = createServiceClient();

  const { data: req } = await service
    .from("integration_token_requests")
    .select("id, requested_by, name, access_level, status")
    .eq("id", requestId)
    .single();

  if (!req) return { error: "Request not found." };
  if (req.status !== "pending") return { error: "This request is already resolved." };

  const { token, prefix } = generateToken();
  const encrypted = encryptToken(token);

  const { error: tokenErr } = await service.from("integration_tokens").insert({
    user_id: req.requested_by,
    request_id: req.id,
    name: req.name,
    prefix,
    encrypted_token: encrypted,
    access_level: req.access_level,
  });

  if (tokenErr) return { error: tokenErr.message };

  await service
    .from("integration_token_requests")
    .update({
      status: "approved",
      resolved_at: new Date().toISOString(),
      resolved_by: admin.id,
    })
    .eq("id", requestId);

  void recordAudit({
    actorId: admin.id,
    action: "token.approve",
    entityType: "token_request",
    entityId: requestId,
    entityName: req.name,
    meta: { for_user: req.requested_by },
  });

  revalidatePath("/settings");
  return { token };
}

export async function rejectTokenRequest(requestId: string) {
  const admin = await requireAdmin();
  const service = createServiceClient();

  const { data: req } = await service
    .from("integration_token_requests")
    .select("id, name, status, requested_by")
    .eq("id", requestId)
    .single();

  if (!req) return { error: "Request not found." };
  if (req.status !== "pending") return { error: "This request is already resolved." };

  await service
    .from("integration_token_requests")
    .update({
      status: "rejected",
      resolved_at: new Date().toISOString(),
      resolved_by: admin.id,
    })
    .eq("id", requestId);

  void recordAudit({
    actorId: admin.id,
    action: "token.reject",
    entityType: "token_request",
    entityId: requestId,
    entityName: req.name,
    meta: { for_user: req.requested_by },
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function revokeToken(tokenId: string) {
  const user = await getCurrentUser();
  const profile = await getCurrentProfile();
  if (!user || !profile) return { error: "Not signed in." };

  const service = createServiceClient();

  const { data: token } = await service
    .from("integration_tokens")
    .select("id, user_id, name, revoked_at")
    .eq("id", tokenId)
    .single();

  if (!token) return { error: "Token not found." };
  if (token.revoked_at) return { error: "Token is already revoked." };

  if (token.user_id !== user.id && profile.role !== "admin") {
    return { error: "You can only revoke your own tokens." };
  }

  await service
    .from("integration_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", tokenId);

  void recordAudit({
    actorId: user.id,
    action: "token.revoke",
    entityType: "token",
    entityId: tokenId,
    entityName: token.name,
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function generateAdminToken(
  name: string,
  accessLevel: "read" | "read_write",
  userId?: string,
) {
  const admin = await requireAdmin();

  const trimmed = name.trim();
  if (!trimmed) return { error: "A name is required." };

  const targetUserId = userId || admin.id;

  const { token, prefix } = generateToken();
  const encrypted = encryptToken(token);

  const service = createServiceClient();
  const { error } = await service.from("integration_tokens").insert({
    user_id: targetUserId,
    name: trimmed,
    prefix,
    encrypted_token: encrypted,
    access_level: accessLevel,
  });

  if (error) return { error: error.message };

  void recordAudit({
    actorId: admin.id,
    action: "token.generate",
    entityType: "token",
    entityName: trimmed,
    meta: { for_user: targetUserId, access_level: accessLevel },
  });

  revalidatePath("/settings");
  return { token };
}
