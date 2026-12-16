// Talent string helpers. The sim's talent string is one tree's ranks per
// digit, trees separated by '-'. Ranks are capped by each talent's maxPoints.

export interface TalentDef {
  fieldName: string;
  fancyName: string;
  location: { rowIdx: number; colIdx: number };
  spellId: number;
  definitionId: number;
  maxPoints: number;
  prereqLocation?: { rowIdx: number; colIdx: number };
  /** The tooltip text at each rank (a one-rank ability: its description). */
  ranks?: string[];
  /** An ability talent's cost, range, cast and cooldown lines. */
  header?: string[];
}

export interface TalentTree {
  name: string;
  backgroundUrl?: string;
  talents: TalentDef[];
}

const TALENT_TREES: Record<number, Promise<TalentTree[] | null> | undefined> = {};

const CLASS_SLUGS: Record<number, string> = { 1: 'warrior', 2: 'paladin', 3: 'hunter', 4: 'rogue', 5: 'priest', 7: 'shaman', 8: 'mage', 9: 'warlock', 11: 'druid' };

// Each class's trees, at the engine's version, with every talent's tooltip
// text (scripts/extract-talents.mjs). Bundled, loaded per class on demand.
interface TalentFile {
  trees: TalentTree[];
  tips: Record<string, { ranks: string[]; header?: string[] }>;
}
const TALENT_FILES = import.meta.glob<TalentFile>(['../data/talents/*.json'], { import: 'default' });

// The trees' background pictures, served by this site as WebP (Vite's image
// pipeline converts them at build time; scripts/extract-talents.mjs saves
// them), by the picture's id in its Wowhead address (…/tbc/41.jpg).
const BACKGROUNDS = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../media/talents/*.jpg', { eager: true, query: { format: 'webp', quality: '72' }, import: 'default' }),
  ).map(([file, url]) => [/(\d+)\.jpg$/.exec(file)![1], url]),
);
const localBackground = (url: string | undefined) => {
  const id = /\/(\d+)\.jpg$/.exec(url ?? '')?.[1];
  return (id && BACKGROUNDS[id]) || url;
};

// Resolves to null when the trees fail to load; a failed load isn't cached,
// so the next call retries.
export function getTalentTrees(classId: number): Promise<TalentTree[] | null> | null {
  const slug = CLASS_SLUGS[classId];
  const load = slug ? TALENT_FILES[`../data/talents/${slug}.json`] : undefined;
  if (!load) return null;
  if (!TALENT_TREES[classId]) {
    TALENT_TREES[classId] = load()
      .then(({ trees, tips }) =>
        trees.map(tree => ({
          ...tree,
          backgroundUrl: localBackground(tree.backgroundUrl),
          talents: tree.talents.map(t => ({ ...t, ...(tips[t.spellId] ?? {}) })),
        })),
      )
      .catch(() => {
        delete TALENT_TREES[classId];
        return null;
      });
  }
  return TALENT_TREES[classId];
}

// Parses a talent string into per-tree rank arrays, one per tree; trees
// missing from the string come back as all zeros.
export function parseTalents(trees: TalentTree[], talentsString: string): number[][] {
  const treeStrings = talentsString.split('-');
  return trees.map((tree, treeIdx) => {
    const ranks = [...(treeStrings[treeIdx] ?? '')].map(Number);
    return tree.talents.map((talent, i) => Math.min(Math.max(ranks[i] || 0, 0), talent.maxPoints));
  });
}

// Serializes per-tree rank arrays back into a string, trimming trailing zeros.
export function serializeTalents(trees: TalentTree[], points: number[][]): string {
  return points
    .map((treePoints, treeIdx) => {
      const tree = trees[treeIdx];
      let arr = treePoints;
      if (tree) {
        arr = tree.talents.map((talent, i) => Math.min(Math.max(treePoints[i] || 0, 0), talent.maxPoints));
      }
      let end = arr.length;
      while (end > 0 && !arr[end - 1]) end--;
      return arr.slice(0, end).join('');
    })
    .join('-');
}

export function countTreePoints(points: number[]): number {
  return points.reduce((sum, v) => sum + (v || 0), 0);
}

export function talentIndexAtLocation(tree: TalentTree, loc: { rowIdx: number; colIdx: number }): number {
  return tree.talents.findIndex(t => t.location.rowIdx === loc.rowIdx && t.location.colIdx === loc.colIdx);
}

// In-game placement rules: a talent in row N needs 5*N points already spent in
// its tree, and one point in the talent its arrow comes from.
export function ranksMeetRules(tree: TalentTree, ranks: number[]): boolean {
  const spent = countTreePoints(ranks);
  return tree.talents.every((talent, i) => {
    if (!(ranks[i] > 0)) return true;
    if (spent < talent.location.rowIdx * 5) return false;
    if (talent.prereqLocation) {
      const pre = talentIndexAtLocation(tree, talent.prereqLocation);
      if (pre >= 0 && !(ranks[pre] > 0)) return false;
    }
    return true;
  });
}

// Converts Armory talent triples ({spellId, rank}) into the sim's positional
// talent string by looking each spellId up in the class's trees. Returns ''
// when the class has no trees or nothing matched.
export async function talentStringFromArmory(
  classId: number,
  armoryTalents: Array<{ spellId: number; talentId?: number; rank: number }>,
): Promise<string> {
  if (!armoryTalents.length) return '';
  const trees = await getTalentTrees(classId);
  if (!trees) return '';

  const points: number[][] = trees.map(() => []);
  let matched = 0;
  for (const t of armoryTalents) {
    // By spell id, else by Blizzard's talent definition id — as the upstream
    // importer does, since some talents' spell ids differ between the two.
    for (let treeIdx = 0; treeIdx < trees.length; treeIdx++) {
      let talentIdx = trees[treeIdx].talents.findIndex(x => !!t.spellId && x.spellId === t.spellId);
      if (talentIdx < 0) talentIdx = trees[treeIdx].talents.findIndex(x => !!t.talentId && x.definitionId === t.talentId);
      if (talentIdx >= 0) {
        points[treeIdx][talentIdx] = Math.min(Math.max(t.rank, 0), trees[treeIdx].talents[talentIdx].maxPoints);
        matched++;
        break;
      }
    }
  }
  if (!matched) return '';
  return serializeTalents(trees, points);
}
