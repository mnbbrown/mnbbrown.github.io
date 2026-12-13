import type { APIRoute, ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';
import { getCollection, type CollectionEntry } from 'astro:content';
import { AUTHOR } from '../consts';
import { buildBlogPath } from '../helpers';

export async function getStaticPaths() {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return posts.map(post => ({ params: { path: buildBlogPath(post.id).slice(1) }, props: post }));
}

// The Greece travel journal uses Astro Image components instead of Markdown images.
function travelJournal(body: string) {
  const photos = new Map<string, string>();
  return body.replace(/^import .* from 'astro:assets';$/m, '')
    .replace(/^import (\w+) from '([^']+)';$/gm, (_, name, path) => {
      photos.set(name, path);
      return '';
    })
    .replace(/<Image src=\{(\w+)\} alt="([^"]*)" [^>]*\/>/g, (_, name, alt) =>
      `![${alt}](${encodeURI(photos.get(name)!)})`);
}

const images = import.meta.glob<ImageMetadata>('../content/images/**/*.{png,jpg,JPG,jpeg}', { import: 'default' });

export const GET: APIRoute<CollectionEntry<'blog'>> = async ({ props: post, site }) => {
  const { title, publishedDate } = post.data;
  const canonical = new URL(buildBlogPath(post.id), site);
  let body = post.body!;
  if (post.id === '2015-07-14-london-to-greece-porsche-997') body = travelJournal(body);

  for (const [, path] of body.matchAll(/!\[[^\]]*\]\((\.\.\/images\/[^\s)]+)/g)) {
    const load = images[decodeURI(path).replace('../images/', '../content/images/')];
    const image = await getImage({ src: await load() });
    body = body.replaceAll(path, new URL(image.src, site).href);
  }
  const header = `# ${title}\n\nBy ${AUTHOR.name} · ${publishedDate.toISOString().slice(0, 10)}\n\nCanonical: ${canonical}`;
  return new Response(`${header}\n\n${body.trimStart()}`, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
