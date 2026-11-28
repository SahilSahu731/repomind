import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { siteConfig } from "@/config/site";

const groups = [
  {
    title: "Explore",
    links: [
      ["The product", "/#product"],
      ["Inside the report", "/#report"],
      ["How it works", "/#workflow"],
      ["Our story", "/about"],
    ],
  },
  {
    title: "Your workspace",
    links: [
      ["Get started", "/#analyze"],
      ["Sign in", "/login"],
      ["Dashboard", "/user/dashboard"],
      ["Questions & answers", "/#faq"],
    ],
  },
  {
    title: "The details",
    links: [
      ["Trust & transparency", "/trust"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Data controls", "/data-controls"],
      ["Support", "/support"],
      ["System status", "/status"],
    ],
  },
];

export function Footer() {
  return (
    <footer id="footer" className="editorial-footer">
      <div className="editorial-container">
        <div className="footer-top">
          <div className="footer-mission">
            <BrandMark />
            <p>
              A little more context.
              <br />A better way to build.
            </p>
            <a
              href={siteConfig.links.github}
              target="_blank"
              rel="noreferrer"
              className="footer-github"
            >
              Follow the project on GitHub <ArrowUpRight size={15} />
            </a>
          </div>
          <div className="footer-link-groups">
            {groups.map((group) => (
              <div key={group.title}>
                <h2>{group.title}</h2>
                <ul>
                  {group.links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href}>{label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="footer-wordmark" aria-hidden="true">
          RepoMind<span>.</span>
        </div>
        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} RepoMind</p>
          <p>Made for curious minds.</p>
          <p>
            Built by{" "}
            <a href={siteConfig.links.creator} target="_blank" rel="noreferrer">
              Sahil Sahu <ArrowUpRight size={12} />
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
