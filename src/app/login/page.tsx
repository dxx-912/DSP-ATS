import { Card, Page } from "@/components/ui";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <Page>
      <div className="mt-8 mb-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">DSP Rush</h1>
        <p className="text-sm text-muted">Delta Sigma Pi at UCLA</p>
      </div>
      <Card>
        <LoginForm />
      </Card>
    </Page>
  );
}
