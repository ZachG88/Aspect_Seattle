import type { AreaFigures, Changes, LayerCounts, LayerKey } from "./api";
import { baseline } from "./card-parts";
import { LAYERS, NAMES, number } from "./what-changed";

/**
 * Plain-English sentences, put together by fixed rules from the API's figures.
 * docs/data-sources.md gives the rules. Each string is one short paragraph.
 */

type Verdict = Changes["layers"][number]["periods"][number]["verdict"];

const isUnusual = (verdict: Verdict) =>
  verdict === "unusual_rise" || verdict === "unusual_drop";
const level = (verdict: Verdict) =>
  verdict === "unusual_rise" ? "unusually high" : "unusually low";

/** Within this much of the average is "close to", as in the map's colors. */
const CLOSE = 0.1;

/** What each kind is called in a sentence. One that is a mix has no name. */
const PERMITS: Record<string, string> = {
  new_building: "Permits for new buildings",
  alteration: "Permits for additions and alterations",
  demolition: "Permits for demolition",
};
const CALLS: Record<string, string> = {
  medical: "Medical calls",
  fire: "Calls about fires and fire alarms",
};
function kindName(layer: LayerKey, kind: string): string | undefined {
  if (layer === "building_permits") return PERMITS[kind];
  if (layer === "fire_calls") return CALLS[kind];
  return `Requests about ${NAMES[layer][kind].toLowerCase()}`;
}

/** What a rise or a drop in this layer can mean besides the obvious. */
function caution(layer: LayerKey, rose: boolean) {
  if (layer === "service_requests" && rose)
    return "More requests can also mean more people reporting.";
  if (layer === "fire_calls")
    return rose
      ? "More calls can also mean more people in the area."
      : "Part of the drop may be a change in how medical calls are recorded.";
  return "";
}

const ORDER: LayerKey[] = ["service_requests", "building_permits", "fire_calls"];

function list(items: string[]) {
  return new Intl.ListFormat("en-US").format(items);
}

/** "Street requests and building permits", in one order wherever they appear. */
function names(layers: LayerKey[]) {
  const text = list(
    ORDER.filter((key) => layers.includes(key)).map((key) => LAYERS[key].title.toLowerCase()),
  );
  return text[0].toUpperCase() + text.slice(1);
}

const lower = (text: string) => text[0].toLowerCase() + text.slice(1);

const sentences = (...parts: string[]) => parts.filter(Boolean).join(" ");

const mostly = (name: string | undefined, rose: boolean) =>
  name ? `${name} ${rose ? "rose" : "fell"} the most.` : "";

/** What is unusual near an address, now and over the other periods. */
export function summarizeAddress(
  { layers }: Changes,
  days: number,
  periods: { days: number; label: string }[],
): string[] {
  const label = (wanted: number) => periods.find((one) => one.days === wanted)!.label;
  const paragraphs: string[] = [];
  const typical: LayerKey[] = [];
  const few: LayerKey[] = [];
  const noRange: LayerKey[] = [];
  const noPast: LayerKey[] = [];
  const elsewhere: string[] = [];

  for (const { key, periods: changes } of layers) {
    const now = changes.find((one) => one.days === days)!;
    const over = (verdict: Verdict) =>
      list(
        changes
          .filter((one) => one.days !== days && one.verdict === verdict)
          .map((one) => label(one.days)),
      );
    const { title } = LAYERS[key];
    if (isUnusual(now.verdict)) {
      const rose = now.verdict === "unusual_rise";
      const share = Math.round(Math.abs(now.change!) * 100);
      const than = baseline(now.period, now.past.length);
      const biggest = now.biggest_difference;
      const kind =
        biggest && !biggest.tied && biggest.count > biggest.past_average === rose
          ? kindName(key, biggest.name)
          : undefined;
      const same = over(now.verdict);
      const other = over(rose ? "unusual_drop" : "unusual_rise");
      paragraphs.push(
        sentences(
          `${title} are ${level(now.verdict)} for Seattle${share ? `, ${number(share)}% ${rose ? "above" : "below"} their ${than}` : ""}${kind ? `, with ${lower(kind)} ${rose ? "up" : "down"} the most` : ""}.`,
          same && `They are also ${level(now.verdict)} over ${same}.`,
          other &&
            `Over ${other}, they are ${level(rose ? "unusual_drop" : "unusual_rise")}.`,
          caution(key, rose),
          other && caution(key, !rose),
        ),
      );
      continue;
    }
    if (now.past.length === 0) noPast.push(key);
    else if (now.verdict === "too_few") few.push(key);
    else if (now.verdict === null) noRange.push(key);
    else typical.push(key);
    for (const verdict of ["unusual_rise", "unusual_drop"] as const) {
      const when = over(verdict);
      if (when)
        elsewhere.push(
          sentences(
            `Over ${when}, ${title.toLowerCase()} are ${level(verdict)}.`,
            caution(key, verdict === "unusual_rise"),
          ),
        );
    }
  }

  const span = `over ${label(days)}`;
  const rest = sentences(
    typical.length ? `${names(typical)} are not unusual ${span}.` : "",
    few.length ? `${names(few)} are too few to judge ${span}.` : "",
    noRange.length
      ? `${names(noRange)} cannot be compared with the rest of Seattle ${span}.`
      : "",
    noPast.length ? `${names(noPast)} have no past years to compare with.` : "",
  );
  return [...paragraphs, rest, ...elsewhere].filter(Boolean);
}

const isHidden = ({ count, past }: AreaFigures) => count === null || past.includes(null);

/**
 * The kind furthest from its average in the direction of the total. If any kind
 * is hidden there is no answer, because naming one would say something about it.
 */
function leadingKind(layer: LayerKey, kinds: Record<string, AreaFigures>, rose: boolean) {
  const all = Object.entries(kinds);
  if (all.some(([, one]) => isHidden(one) || one.past_average === null)) return undefined;
  const moves = all
    .map(([kind, { count, past }]) => ({
      kind,
      // In whole records over all the past years, so rounding cannot hide a tie.
      by: past.reduce<number>((left, year) => left + count! - year!, 0) * (rose ? 1 : -1),
    }))
    .sort((a, b) => b.by - a.by);
  if (!moves.length || moves[0].by <= 0 || moves[0].by === moves[1]?.by) return undefined;
  return kindName(layer, moves[0].kind);
}

/**
 * How a neighborhood compares with its own past, and with the city's change. It
 * never says "unusual", because that rule is set for addresses only.
 */
export function summarizeNeighborhood(layers: LayerCounts[], name: string): string[] {
  const paragraphs: string[] = [];
  /** By the average they are close to, because layers can cover other years. */
  const close = new Map<string, LayerKey[]>();
  const few: LayerKey[] = [];
  const hidden: LayerKey[] = [];
  const noPast: LayerKey[] = [];

  const inOrder = [...layers].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  for (const { key, period, citywide, neighborhoods } of inOrder) {
    const here = neighborhoods[name];
    if (!here) continue;
    const { change, past } = here;
    const than = baseline(period, past.length);
    if (isHidden(here)) hidden.push(key);
    else if (past.length === 0) noPast.push(key);
    else if (change === null) few.push(key);
    else if (change >= -CLOSE && change < CLOSE) close.set(than, [...(close.get(than) ?? []), key]);
    else {
      const rose = change > 0;
      paragraphs.push(
        sentences(
          `${LAYERS[key].title} are ${apart(change)} their ${than}.`,
          citywide.change === null
            ? ""
            : `Across Seattle, they are ${Math.round(citywide.change * 100) ? `${apart(citywide.change)} it` : "about the same as it"}.`,
          mostly(leadingKind(key, here.by_kind, rose), rose),
          caution(key, rose),
        ),
      );
    }
  }

  const rest = sentences(
    ...[...close].map(([than, keys]) => `${names(keys)} are within 10% of their ${than}.`),
    few.length ? `${names(few)} are too few to judge.` : "",
    noPast.length ? `${names(noPast)} have no past years to compare with.` : "",
    // Not that they are small: a larger total can be hidden to protect one.
    hidden.length
      ? `${names(hidden)} are left out, because some of their totals are hidden.`
      : "",
  );
  return [...paragraphs, rest].filter(Boolean);
}

const apart = (change: number) =>
  `${number(Math.round(Math.abs(change) * 100))}% ${change > 0 ? "above" : "below"}`;
