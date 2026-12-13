import { createRequire } from 'node:module';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { getCollection } from 'astro:content';
import { SITE_TITLE } from '../../consts';
import { formatDate } from '../../helpers';

// The site's Adobe Fonts kit is for browser use. Bundle an open alternative for static images.
const font = createRequire(import.meta.url).resolve('@fontsource/figtree/files/figtree-latin-700-normal.woff');
if (!GlobalFonts.registerFromPath(font, 'Figtree')) throw new Error('Cannot load social card font');

const name = 'matthewbrown';
const suffix = '.io';
const domain = name + suffix;
const ink = '#1c1c1c';
const muted = '#d2d2d2';

export async function getStaticPaths() {
  const posts = await getCollection('blog', ({ data }) => !data.draft);
  return [
    { params: { id: 'index' }, props: { title: SITE_TITLE, subtitle: domain } },
    ...posts.map(({ id, data }) => ({
      params: { id }, props: { title: data.title, subtitle: formatDate(data.publishedDate) },
    })),
  ];
}

export async function GET({ props }: { props: { title: string; subtitle: string } }) {
  const canvas = createCanvas(1200, 630);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 1200, 630);
  ctx.textBaseline = 'middle';

  for (let size = 84; size >= 32; size -= 2) {
    ctx.font = `700 ${size}px Figtree`;
    const lines = [''];
    for (const word of props.title.split(/\s+/)) {
      const last = lines.length - 1;
      const next = `${lines[last]} ${word}`.trim();
      if (ctx.measureText(next).width > 1040) lines.push(word);
      else lines[last] = next;
    }
    const step = size * 1.12;
    if ((lines.length + 1) * step > 440 || lines.some(line => ctx.measureText(line).width > 1040)) continue;
    const isPost = props.subtitle !== domain;
    let y = (isPost ? 285 : 315) - lines.length * step / 2;
    ctx.fillStyle = ink;
    for (const line of lines) {
      ctx.fillText(line, 80, y);
      y += step;
    }
    ctx.fillStyle = muted;
    ctx.fillText(props.subtitle, 80, y);
    if (isPost) {
      ctx.font = '700 30px Figtree';
      ctx.fillStyle = ink;
      ctx.fillText(name, 80, 556);
      ctx.fillStyle = muted;
      ctx.fillText(suffix, 80 + ctx.measureText(name).width, 556);
    }
    return new Response(new Uint8Array(await canvas.encode('png')), { headers: { 'Content-Type': 'image/png' } });
  }
  throw new Error(`Title too long for social card: ${props.title}`);
}
