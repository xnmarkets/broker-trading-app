import { Button, Section } from "@/components/ui";

export default function NotFound() {
  return (
    <Section className="text-center">
      <p className="font-mono text-sm text-gold">404</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight">This page moved or never existed</h1>
      <p className="mx-auto mt-4 max-w-md text-base text-fg-dim">
        Check the address, or head back to the home page.
      </p>
      <div className="mt-8 flex justify-center gap-3">
        <Button href="/">Back Home</Button>
        <Button href="/help" variant="ghost">
          Get Help
        </Button>
      </div>
    </Section>
  );
}
