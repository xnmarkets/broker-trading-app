import { SignUp } from "@clerk/nextjs";
import { AuthFrame } from "@/components/shell/auth-frame";

export const metadata = { title: "Accept invitation" };

/** Invitation links land here; public sign-up is disabled in the XN Markets Admin Clerk app. */
export default function SignUpPage() {
  return (
    <AuthFrame title="Accept your invitation" subtitle="Set a password, then turn on two-factor authentication.">
      <SignUp path="/sign-up" routing="path" signInUrl="/sign-in" fallbackRedirectUrl="/" />
    </AuthFrame>
  );
}
