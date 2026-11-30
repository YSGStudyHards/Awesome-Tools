export function route(doc, section = '', anchor = '') {
  const params = new URLSearchParams({ doc });
  if (section) params.set('section', section);
  return `?${params}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`;
}

export function tokenize(text) {
  // Character tokens also match Chinese phrases that are not dictionary words.
  return text.toLowerCase().match(/[\p{Script=Han}]|[\p{L}\p{N}_]+/gu) || [];
}

export const searchOptions = {
  fields: ['title', 'text', 'category'],
  storeFields: ['title', 'text', 'category', 'doc', 'section', 'anchor'],
  tokenize,
  searchOptions: {
    boost: { title: 5, category: 2 },
    prefix: true,
    combineWith: 'AND',
  },
};
