import { Suspense } from "react";
import { AuthCard } from "./auth-card";
import { LoginForm, ResetNotice } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthCard title="Team sign-in" subtitle="For the salon team.">
      <Suspense fallback={null}>
        <ResetNotice />
      </Suspense>
      <LoginForm />
    </AuthCard>
  );
}
