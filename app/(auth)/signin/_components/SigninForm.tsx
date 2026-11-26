"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, Field, Notice } from "@/components/ui";
import { bff, failureMessage } from "@/lib/http/browser";
import { validateDraft } from "@/lib/screens/validation";
import { sessionSchema } from "@/lib/storefront/schemas";

const FIELDS = [
  { key: "email", label: "Email", kind: "text" as const, required: true },
  { key: "password", label: "Password", kind: "password" as const, required: true },
];

export interface SigninFormProps {
  nextPath: string;
}

export default function SigninForm({ nextPath }: SigninFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"idle" | "loading" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validation = validateDraft(FIELDS, { email, password });
    if (!validation.ok) {
      setErrors(validation.errors);
      setPhase("error");
      setMessage("Fix the highlighted fields and try again.");
      return;
    }
    setErrors({});
    setPhase("loading");
    setMessage("");
    const result = await bff("/api/auth/login", {
      method: "POST",
      body: { email, password },
      schema: sessionSchema,
    });
    if (!result.ok) {
      setPhase("error");
      setMessage(result.kind === "unauthorized" ? "Email or password is incorrect." : failureMessage(result));
      return;
    }
    // Still loading: the navigation is the success state.
    router.replace(nextPath);
    router.refresh();
  }

  return (
    <form className="sf-panel flex flex-col gap-4" onSubmit={onSubmit} noValidate data-state={phase}>
      <Field
        label="Email"
        name="email"
        value={email}
        onChange={setEmail}
        required
        placeholder="admin@example.com"
        error={errors.email}
      />
      <Field
        label="Password"
        name="password"
        kind="password"
        value={password}
        onChange={setPassword}
        required
        error={errors.password}
      />
      {phase === "error" ? <Notice state="error" message={message} /> : null}
      <Button type="submit" loading={phase === "loading"}>Sign in</Button>
    </form>
  );
}
