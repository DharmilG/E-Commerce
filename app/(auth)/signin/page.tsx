import { safeNextPath } from "@/lib/auth/next";
import SigninForm from "./_components/SigninForm";

export default async function SigninPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Admin sign in</h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Authentication is handled by the storefront BFF. Session cookies are HttpOnly.
        </p>
      </div>
      <SigninForm nextPath={safeNextPath(params.next)} />
    </main>
  );
}
