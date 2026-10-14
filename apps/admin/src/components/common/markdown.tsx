import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

/** react-markdown passes the syntax-tree `node` to every renderer; it must not reach the DOM. */
function attrs<P extends { node?: unknown }>(p: P): Omit<P, "node"> {
  const rest = { ...p };
  delete rest.node;
  return rest;
}

/** Markdown rendered with the console's type scale (legal documents, previews). No raw HTML. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("space-y-3 text-sm leading-relaxed text-foreground", className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: (p) => <h1 className="mt-2 text-xl font-semibold tracking-tight" {...attrs(p)} />,
          h2: (p) => <h2 className="mt-5 text-base font-semibold tracking-tight" {...attrs(p)} />,
          h3: (p) => <h3 className="mt-4 text-sm font-semibold" {...attrs(p)} />,
          p: (p) => <p className="text-pretty" {...attrs(p)} />,
          ul: (p) => <ul className="list-disc space-y-1 pl-5" {...attrs(p)} />,
          ol: (p) => <ol className="list-decimal space-y-1 pl-5" {...attrs(p)} />,
          a: (p) => <a className="text-primary underline underline-offset-4" target="_blank" rel="noreferrer" {...attrs(p)} />,
          strong: (p) => <strong className="font-semibold" {...attrs(p)} />,
          blockquote: (p) => <blockquote className="border-l-2 pl-3 text-muted-foreground" {...attrs(p)} />,
          hr: () => <hr className="my-4 border-border" />,
          code: (p) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]" {...attrs(p)} />,
          table: (p) => <table className="w-full border-collapse text-xs" {...attrs(p)} />,
          th: (p) => <th className="border px-2 py-1 text-left font-medium" {...attrs(p)} />,
          td: (p) => <td className="border px-2 py-1" {...attrs(p)} />,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
