import Link from "next/link";
import type { MDXComponents } from "mdx/types";
import { CodeBlock } from "@/components/docs/CodeBlock";

/** Global MDX components (required by `@next/mdx` in the App Router). */
const components: MDXComponents = {
  a: ({ href = "", children, ...rest }) =>
    href.startsWith("/") || href.startsWith("#") ? (
      <Link href={href} {...rest}>
        {children}
      </Link>
    ) : (
      <a href={href} target="_blank" rel="noreferrer" {...rest}>
        {children}
      </a>
    ),
  // A wide table scrolls sideways by itself, so it must be reachable by keyboard.
  table: (props) => <table tabIndex={0} {...props} />,
  pre: (props) => <CodeBlock {...props} />,
};

export function useMDXComponents(): MDXComponents {
  return components;
}
