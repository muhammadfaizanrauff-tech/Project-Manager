import { AuthShell } from "@/components/marketing/auth-shell";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    expired?: string;
    passwordChanged?: string;
    passwordRequested?: string;
  }>;
}) {
  const { next, expired, passwordChanged, passwordRequested } = await searchParams;

  return (
    <AuthShell caption="Sign in to your workspace">
      <div className="flex flex-col gap-5">
        {expired && (
          <p className="rounded-xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground">
            You were signed out because the browser was closed. Sign in again.
          </p>
        )}

        {passwordChanged && (
          <p className="rounded-xl bg-muted px-4 py-3 text-center text-sm text-muted-foreground">
            Password updated. Sign in with your new password.
          </p>
        )}

        {passwordRequested && (
          <p className="rounded-xl bg-secondary px-4 py-3 text-center text-sm text-secondary-foreground">
            Your password change was sent to the Admin for approval. Keep using
            your current password until they approve it.
          </p>
        )}

        <LoginForm next={next ?? "/dashboard"} />

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          Accounts are provisioned by your Admin or Manager — there&apos;s no
          public sign-up.
        </p>
      </div>
    </AuthShell>
  );
}
