// Lucide icons as inline Qwik components. The `lucide` package ships each
// icon as plain SVG node data, so only the icons used here are bundled and
// nothing needs to be serialized or resumed.

import type { IconNode } from 'lucide';
import {
  ChartBar as ChartBarNode,
  Check as CheckNode,
  ChevronDown as ChevronDownNode,
  ChevronUp as ChevronUpNode,
  Clock as ClockNode,
  Download as DownloadNode,
  ExternalLink as ExternalLinkNode,
  Info as InfoNode,
  Link as LinkNode,
  Pencil as PencilNode,
  Plus as PlusNode,
  RotateCcw as RotateCcwNode,
  Search as SearchNode,
  Route as RouteNode,
  Settings2 as Settings2Node,
  Share2 as Share2Node,
  Sparkles as SparklesNode,
  Swords as SwordsNode,
  Trash2 as Trash2Node,
  X as XNode,
} from 'lucide';

interface IconProps {
  class?: string;
}

const icon = ([, attrs, children = []]: IconNode) =>
  function Icon(props: IconProps) {
    return (
      <svg {...attrs} class={props.class} aria-hidden="true">
        {children.map(([tag, childAttrs], i) => {
          const Tag = tag as 'path';
          return <Tag key={i} {...childAttrs} />;
        })}
      </svg>
    );
  };

export const ChartBar = icon(ChartBarNode);
export const Check = icon(CheckNode);
export const ChevronDown = icon(ChevronDownNode);
export const ChevronUp = icon(ChevronUpNode);
export const Clock = icon(ClockNode);
export const Download = icon(DownloadNode);
export const ExternalLink = icon(ExternalLinkNode);
export const Info = icon(InfoNode);
export const Link = icon(LinkNode);
export const Pencil = icon(PencilNode);
export const Plus = icon(PlusNode);
export const RotateCcw = icon(RotateCcwNode);
export const Search = icon(SearchNode);
export const Route = icon(RouteNode);
export const Settings2 = icon(Settings2Node);
export const Share2 = icon(Share2Node);
export const Sparkles = icon(SparklesNode);
export const Swords = icon(SwordsNode);
export const Trash2 = icon(Trash2Node);
export const X = icon(XNode);
