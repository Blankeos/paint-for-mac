import config from 'vike-solid/config';
import type { Config } from 'vike/types';

// Default config (can be overridden by pages)
export default {
  extends: [config],
  title: 'Paint for Mac',
  description:
    'A tiny, joyful paint studio for your desktop — brushes, shapes, flood fill, selection, undo and PNG export.',
  favicon: '/favicon.svg',
  lang: 'en',
} satisfies Config;
