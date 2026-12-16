import { ExternalLink } from './icons';

interface WowheadLinkProps {
  href: string | undefined;
  /** What it links to, for its title: "Thunderfury". */
  name: string;
  /** Extra classes: shown only on a row's hover, say. */
  class?: string;
}

// A small ↗ beside a name that opens its Wowhead page in a new tab. Beside,
// never inside, the button that picks the thing, so a click on it never
// picks it too.
export const WowheadLink = ({ href, name, class: cls = '' }: WowheadLinkProps) =>
  href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={`${name} on Wowhead: where it drops, who sells it, quests…`}
      aria-label={`${name} on Wowhead`}
      class={`inline-flex shrink-0 items-center rounded-sm p-1 text-slate-500 hover:bg-slate-800 hover:text-sky-300 ${cls}`}
      stoppropagation:click
    >
      <ExternalLink class="h-3 w-3" />
    </a>
  ) : null;
