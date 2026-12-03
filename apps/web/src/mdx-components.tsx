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
  pre: (props) => <CodeBlock {...props} />,
};

export function useMDXComponents(): MDXComponents {
  return components;
}
