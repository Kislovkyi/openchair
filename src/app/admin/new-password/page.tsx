import { Suspense } from "react";
import { AuthCard } from "../login/auth-card";
import { NewPasswordForm } from "./new-password-form";

export const metadata = { title: "New password" };

export default function NewPasswordPage() {
  return (
    <AuthCard title="New password" subtitle="At least 10 characters. You will be signed out on all devices.">
      <Suspense fallback={<div className="mt-6 h-48 animate-pulse rounded-xl bg-fg/[0.04]" />}>
        <NewPasswordForm />
      </Suspense>
    </AuthCard>
  );
}
