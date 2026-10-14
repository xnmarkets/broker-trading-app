import { SignIn } from "@clerk/nextjs";
import { AuthFrame } from "@/components/shell/auth-frame";

export const metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <AuthFrame title="Sign in" subtitle="Email, password and your authenticator code.">
      <SignIn path="/sign-in" routing="path" signUpUrl="/sign-up" fallbackRedirectUrl="/" />
    </AuthFrame>
  );
}
