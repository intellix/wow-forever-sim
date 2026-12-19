// /inquisitor-dave, /inquisitor-dave-eu-pvp,hylobatidae-monkey…: the planner
// with those characters open (see routes/index.tsx). With ?try=… it's an
// upgrade someone sent (src/components/SharedUpgrade.tsx), and previews as one.
import type { DocumentHead, DocumentHeadValue } from '@qwik.dev/router';
import { head as pageHead } from '../index';
import { upgradeHead, useSharedUpgrade } from '~/components/SharedUpgrade';
import { parseCharacterLinks } from '~/lib/wowClient';
import { characterDisplayName } from '~/lib/workspace';

export { default, useHomeRegion } from '../index';
export { useSharedUpgrade };

export const head: DocumentHead = props => {
  const base = (pageHead as (p: typeof props) => DocumentHeadValue)(props);
  const upgrade = props.resolveValue(useSharedUpgrade);
  const first = parseCharacterLinks(props.params.characters)[0];
  if (!upgrade || !first) return base;
  const { title, description } = upgradeHead(upgrade, characterDisplayName(first.name));
  return {
    ...base,
    title,
    meta: (base.meta ?? []).map(m =>
      m.name === 'description' || m.property === 'og:description'
        ? { ...m, content: description }
        : m.property === 'og:title'
          ? { ...m, content: title }
          : m,
    ),
  };
};
