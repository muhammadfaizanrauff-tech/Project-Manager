import { AuthShell } from "@/components/marketing/auth-shell";
import { getCurrentUser } from "@/lib/auth";
import { ChangePasswordForm } from "./change-password-form";

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ recovery?: string }>;
}) {
  const { recovery } = await searchParams;
  const user = await getCurrentUser();

  return (
    <AuthShell caption="Change your password">
      <ChangePasswordForm
        initialEmail={user?.email ?? undefined}
        loggedIn={Boolean(user)}
        skipToNew={recovery === "1"}
      />
    </AuthShell>
  );
}
