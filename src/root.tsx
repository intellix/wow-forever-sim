import { component$ } from '@qwik.dev/core';
import { DocumentHeadTags, RouterOutlet, useQwikRouter } from '@qwik.dev/router';

import './global.css';
import wordmarkFont from './media/cinzel-700-wordmark.woff2?url';

export default component$(() => {
  useQwikRouter();

  return (
    <>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* The header's wordmark font, before the header paints. */}
        <link rel="preload" href={wordmarkFont} as="font" type="font/woff2" crossOrigin="" />
        <DocumentHeadTags />
      </head>
      <body class="bg-slate-900">
        <RouterOutlet />
      </body>
    </>
  );
});
