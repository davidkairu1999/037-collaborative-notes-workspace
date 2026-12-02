export const noteDate = (value: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(value));
export const excerpt = (content: string) => content.replace(/\s+/g, ' ').trim().slice(0, 110) || 'An empty page, ready for a thought.';
