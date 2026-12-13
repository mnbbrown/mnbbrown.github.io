import { defineCollection } from 'astro:content';

import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
	loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
	schema: z.object({
		title: z.string(),
    category: z.string(),
		publishedDate: z.coerce.date(),
    featured: z.string().optional(),
    description: z.string().optional(),
    draft: z.boolean().optional().default(false),
	}),
});

export const collections = { blog };
