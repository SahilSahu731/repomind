import { CodeBlock } from "@/components/docs/CodeBlock";
import { siteConfig } from "@/config/site";

/** The site's host (e.g. repomind.dev), so docs show the right domain in every environment. */
export function Host() {
  return <>{new URL(siteConfig.url).host}</>;
}

/** A code block with the site's address filled in for `{site}`: fenced blocks can't hold components. */
export function SiteCode({ lang, code }: { lang: string; code: string }) {
  return (
    <CodeBlock>
      <code className={`language-${lang}`}>{code.replaceAll("{site}", siteConfig.url)}</code>
    </CodeBlock>
  );
}
