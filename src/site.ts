export const site = {
  name: 'System Design Sketchbook',
  repo: 'https://github.com/TryingtobeingNikhil/SystemDesign',
  creator: {
    name: 'Nikhil Mourya',
    portfolio: 'https://tryingtobenikhil.space',
    handle: '@GonnabeNikhil',
    x: 'https://x.com/GonnabeNikhil',
  },
  description: 'A free, open-source sketchbook for system design practice. Pick a question, draw on a blank board or print a sheet, reveal follow-ups, then compare worked approaches.',
};

/** Prefilled GitHub issue links. Templates live in .github/ISSUE_TEMPLATE. */
export function issueUrl(template: 'bad-link' | 'attribution' | 'content-correction', title: string, body = '') {
  const params = new URLSearchParams({ template: `${template}.yml`, title, ...(body ? { body } : {}) });
  return `${site.repo}/issues/new?${params}`;
}
