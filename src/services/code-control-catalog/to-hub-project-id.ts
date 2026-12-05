/**
 * Hub project id for a Code Control system name: "Code Review Agents" → "code-review-agents".
 * Apostrophes are dropped rather than split: "Matt's AI" → "matts-ai".
 */
export const toHubProjectId = (name: string): string =>
  name
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
