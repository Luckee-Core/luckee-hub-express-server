/**
 * Hub project id for a Code Control system name: "Code Review Agents" → "code-review-agents".
 */
export const toHubProjectId = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
