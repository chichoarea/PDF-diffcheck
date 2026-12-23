import type { ChangeItem, Where } from '../core/report';
import { bareTitle } from '../core/tables/unit';
import type { Messages } from '../i18n';

/** From the one to the other: X2–X3. */
const range = (names: readonly string[]) => names.join('–');

/** What the place of an item is told by. */
export type Placed = Pick<ChangeItem, 'where' | 'table' | 'oldValue' | 'newBox'>;

/** What of a figure, or of the page, by the most that is known of it: the axes, the field of the frame, what is written near it. '' where nothing is. */
function spotText({ figure, axes, field, near, part }: Where, t: Messages): string {
  if (!axes) return field ? t.where.field(range(field), near ? t.where.near(near) : '') : near ? t.where.near(near) : '';
  // Where two axes cross there is one such thing, along one of them there may be several.
  const isCrossing = axes.length > 1 && axes.every((names) => names.length === 1);
  // Beyond the last axis there is an empty name.
  const isOutside = (names: readonly string[]) => names.includes('');
  const rest = near && !isCrossing ? { near: t.where.near(near) } : axes.length > 1 ? {} : { part: figure ? t.where.part(part) : t.where.partOfPage(part) };
  return t.where.axes(axes.filter((names) => !isOutside(names)).map(range), axes.filter(isOutside).map((names) => names.join('')), { near: '', part: '', ...rest });
}

/**
 * Page by page, where on its sheet an item is, in as few words as say it (see
 * ChangeItem.where): the title of a table, the clause of a note; else the
 * figure, and in it the axes, the field of the frame, what is written near
 * it, or which part.
 * Empty for what goes over all of its page, and for whole pages.
 */
export function whereText(item: Placed, t: Messages): string {
  const [name, all] = whereInTwo(item, t);
  return all(name);
}

/** The same in two: what the figure or the note is called, which may be cut short where there is no room for it ('' for none), and all of it with that in it. */
export function whereInTwo({ where, table, oldValue, newBox }: Placed, t: Messages): [name: string, all: (name: string) => string] {
  const plain = (text: string): [string, () => string] => ['', () => text];
  if (!where) return plain('');
  const { figure, part } = where;
  if (where.block) return plain(t.where.block(where.near ?? null));
  if (where.outside) return plain(t.where.outside(part));
  if (where.pageNumber) return plain(t.where.pageNumber);
  // What a whole table is called, its own line says.
  const title = table?.part === 'table' ? '' : bareTitle(table?.caption ?? '');
  if (title) return plain(title);
  if (where.section) {
    // A clause that was taken out: in the new file its number may be that of another.
    const words = oldValue?.startsWith(where.section) ? oldValue.slice(where.section.length).trimStart() : oldValue;
    const isOld = !newBox && where.clause !== undefined && words?.startsWith(where.clause);
    const note = (section: string) => {
      const written = where.clause ? t.where.clause(section, where.clause) : section;
      return isOld ? t.where.old(written) : written;
    };
    if (!where.ofSeveral) return [where.section, note];
    // Which of the notes it is: by its figure, else by what is written there, which says more than how far along it is.
    const own = note(where.section);
    if (figure) return [figure, (name) => t.where.inFigure(name, own)];
    const which = (where.near ? t.where.near(where.near) : spotText(where, t)) || t.where.partOfPage(part);
    return plain(which ? t.where.inFigure(which, own) : own);
  }
  if (figure && where.atTitle) return [figure, t.where.title];
  // Beside a cell of a table there is another one: its row and its column say more.
  const { near, ...place } = where;
  const spot = spotText(table || !near ? place : { ...place, near }, t);
  if (!figure) return near && spot === t.where.near(near) ? [near, t.where.near] : plain(spot || t.where.partOfPage(part));
  const inside = spot || t.where.part(part);
  return [figure, (name) => (inside ? t.where.inFigure(name, inside) : name)];
}
