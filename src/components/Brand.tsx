import Logo from '~/media/logo.png?jsx';

// The logo and name, linking home. The name's line height is fixed, so the
// wordmark font arriving moves nothing.
export const Brand = () => (
  <a href="/" class="flex shrink-0 items-center gap-1" title="Sweaty Sim: the planner">
    <Logo alt="" class="h-10 w-10" sizes="40px" loading="eager" />
    <span class="font-wordmark text-xl font-bold leading-10 text-slate-50">Sweaty Sim</span>
  </a>
);
