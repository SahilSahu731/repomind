export const landingFaqs = [
  [
    "Which repositories can I analyze?",
    "You can analyze public GitHub repositories using a repository URL or a URL pointing to a specific branch. Language support and report depth vary by repository.",
  ],
  [
    "Does RepoMind change my repository?",
    "No. Analysis is read-only. RepoMind does not modify source code, make commits, or open pull requests.",
  ],
  [
    "What will I find in the report?",
    "An architectural overview, detected technologies and dependency relationships, likely entry points, module responsibilities, structural concerns, and a practical onboarding guide.",
  ],
  [
    "Do I need a GitHub account?",
    "Yes. RepoMind uses GitHub sign-in to keep your workspace and reports private to you. Signing in and granting access to private repositories are separate steps.",
  ],
  [
    "How long does an analysis take?",
    "An analysis can take a few minutes, depending on repository size and availability. You can follow its progress in your workspace and revisit the report when it is complete.",
  ],
  [
    "Can I use it as a security audit?",
    "RepoMind helps you get oriented in a codebase. Its structural signals and AI-assisted explanations should guide engineering review; they do not replace a security audit, runtime trace, or verification against the source.",
  ],
] as const;
