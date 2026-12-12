import "server-only";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { encryptPassword, decryptPassword } from "@/lib/crypto";

const TOKEN_PREFIX = "pmk_";

export function generateToken(): { token: string; prefix: string } {
  const random = crypto.randomBytes(24).toString("hex");
  const token = `${TOKEN_PREFIX}${random}`;
  const prefix = token.slice(0, 12);
  return { token, prefix };
}

export function encryptToken(token: string): string {
  return encryptPassword(token);
}

export function decryptToken(encrypted: string): string {
  return decryptPassword(encrypted);
}

export async function validateApiToken(
  bearerValue: string,
): Promise<{
  userId: string;
  accessLevel: "read" | "read_write";
  tokenId: string;
} | null> {
  if (!bearerValue.startsWith(TOKEN_PREFIX)) return null;

  const service = createServiceClient();
  const { data: tokens } = await service
    .from("integration_tokens")
    .select("id, user_id, encrypted_token, access_level, revoked_at")
    .is("revoked_at", null)
    .like("prefix", bearerValue.slice(0, 12));

  if (!tokens || tokens.length === 0) return null;

  for (const row of tokens) {
    try {
      const decrypted = decryptToken(row.encrypted_token);
      if (decrypted === bearerValue) {
        void service
          .from("integration_tokens")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", row.id);

        return {
          userId: row.user_id,
          accessLevel: row.access_level as "read" | "read_write",
          tokenId: row.id,
        };
      }
    } catch {
      continue;
    }
  }

  return null;
}
