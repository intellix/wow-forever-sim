import { component$, useStyles$ } from '@qwik.dev/core';
import { DocumentHeadTags, RouterOutlet, useQwikRouter } from '@qwik.dev/router';

// Inlined into the page (useStyles$), not a stylesheet the first paint waits for.
import styles from './global.css?inline';
import wordmarkFont from './media/cinzel-700-wordmark.woff2?url';
import { LAYOUT_SCRIPT } from './lib/layoutMemory';

export default component$(() => {
  useQwikRouter();
  useStyles$(styles);

  return (
    <>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* Installable to a home screen; the browser's bars in the header's colour. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#020617" />
        {/* The header's wordmark font, before the header paints. */}
        <link rel="preload" href={wordmarkFont} as="font" type="font/woff2" crossOrigin="" />
        {/* The loading skeleton in the shape last seen (src/lib/layoutMemory.ts), before anything paints. */}
        <script dangerouslySetInnerHTML={LAYOUT_SCRIPT} />
        <DocumentHeadTags />
      </head>
      <body class="bg-slate-900">
        <RouterOutlet />
      </body>
    </>
  );
});
