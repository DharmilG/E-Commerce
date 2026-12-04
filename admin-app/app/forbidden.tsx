import Notice from "@/components/ui/Notice";

export default function Forbidden() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <Notice
        state="forbidden"
        message="Ask an administrator for the admin role, or sign in with an account that has it."
        action={<a className="sf-rows__link" href="/signin">Back to sign in</a>}
      />
    </main>
  );
}
