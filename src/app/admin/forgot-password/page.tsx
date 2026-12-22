import { AuthCard } from "../login/auth-card";
import { ForgotForm } from "./forgot-form";

export const metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Forgot password" subtitle="We will send you a link to set a new password.">
      <ForgotForm />
    </AuthCard>
  );
}
