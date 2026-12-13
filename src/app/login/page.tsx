import { Card, Crest } from "@/components/ui";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <div className="flex flex-1 flex-col">
      <div className="bg-gradient-to-b from-hero to-hero-2 text-hero-foreground">
        <div className="mx-auto max-w-md px-4 pt-12 pb-20 sm:pt-20">
          <Crest size="lg" />
          <p className="mt-8 text-sm font-medium text-gold-bright">Delta Sigma Pi at UCLA</p>
          <h1 className="mt-1 font-display text-[2.75rem] leading-[1.05] tracking-tight">Rush starts here.</h1>
          <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-white/75">
            Sign in with your UCLA email to register, see your schedule and follow your status.
          </p>
        </div>
      </div>
      <div className="mx-auto -mt-10 w-full max-w-md px-4 pb-16">
        <Card className="p-5 shadow-pop">
          <LoginForm />
        </Card>
        <p className="mt-4 text-center text-xs text-muted">Actives sign in here too.</p>
      </div>
    </div>
  );
}
