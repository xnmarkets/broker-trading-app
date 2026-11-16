import { Button, Section } from "@/components/ui";

export default function NotFound() {
  return (
    <Section className="text-center">
      <p className="font-mono text-sm text-accent">404</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
      <p className="mx-auto mt-4 max-w-md text-base text-fg-dim">Check the address, or head back to the home page.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Button href="/">Back home</Button>
        <Button href="/help" variant="secondary">
          Get help
        </Button>
      </div>
    </Section>
  );
}
