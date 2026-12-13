import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';
import { SITE_TITLE } from '../consts';
import { buildBlogPath } from '../helpers';

export const GET: APIRoute = async ({ site }) => {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  posts.sort((a, b) => +b.data.publishedDate - +a.data.publishedDate);
  const lines = [`# ${SITE_TITLE}`, '', '> Personal notes on software engineering, travel and cooking.'];
  for (const [category, title] of Object.entries({ notes: 'Technical notes', travel: 'Travel', recipes: 'Recipes' })) {
    lines.push('', `## ${title}`, '');
    for (const { id, data } of posts.filter(post => post.data.category === category)) {
      const url = new URL(`${buildBlogPath(id)}.md`, site);
      lines.push(`- [${data.title}](${url})${data.description ? `: ${data.description}` : ''}`);
    }
  }
  return new Response(lines.join('\n') + '\n');
};
