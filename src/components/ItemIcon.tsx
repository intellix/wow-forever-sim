import { component$, useSignal, useTask$, useVisibleTask$ } from '@qwik.dev/core';
import { ensureItemIcon, itemIconUrl, QUALITY_COLORS, type WowItem } from '~/lib/wowDb';

export const ItemIcon = component$<{ item: WowItem | null; size?: number }>(({ item, size = 40 }) => {
  const failed = useSignal(false);
  // The icon the database lacks, once looked up.
  const found = useSignal<string>();
  useTask$(({ track }) => {
    track(() => item?.icon);
    failed.value = false;
  });
  // eslint-disable-next-line qwik/no-use-visible-task -- the lookup runs in the browser
  useVisibleTask$(async ({ track }) => {
    const id = track(() => (item && !item.icon ? item.id : undefined));
    found.value = undefined;
    if (id !== undefined) found.value = await ensureItemIcon(id);
  });

  const icon = item?.icon || found.value;
  if (!item || failed.value || !icon) {
    return (
      // A span, not a div: the icon is often rendered inside a button.
      <span
        class="flex items-center justify-center rounded-sm border border-slate-700 bg-slate-800 text-slate-500"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        <span class="text-[10px]">?</span>
      </span>
    );
  }
  return (
    <img
      src={itemIconUrl(icon)}
      alt={item.name}
      width={size}
      height={size}
      onError$={() => (failed.value = true)}
      class="rounded-sm border object-cover"
      style={{ width: `${size}px`, height: `${size}px`, borderColor: QUALITY_COLORS[item.quality] ?? '#475569' }}
    />
  );
});
