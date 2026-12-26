import type {
  SystemMapArrangement,
  SystemMapGroup,
  SystemMapLabel,
  SystemMapLayout,
  SystemMapPlannedLink,
  SystemMapPosition,
  SystemMapStructure,
} from '../../services/system-map/types';

const TEXT_MAX = 200;
const ITEMS_MAX = 500;

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= TEXT_MAX;
const isId = (value: unknown): value is string => isText(value) && value.length > 0;

const isPosition = <T>(value: T): value is T & SystemMapPosition =>
  isRow(value) && isNumber(value.x) && isNumber(value.y);

const parseList = <T>(value: unknown, name: string, parseItem: (row: Row) => T | null): T[] => {
  if (!Array.isArray(value) || value.length > ITEMS_MAX) throw new Error(`${name} must be a list of at most ${ITEMS_MAX}`);
  return value.map((item) => {
    const parsed = isRow(item) ? parseItem(item) : null;
    if (!parsed) throw new Error(`${name} has an invalid item`);
    return parsed;
  });
};

const parseRecord = <T>(value: unknown, name: string, parseValue: (item: unknown) => T | null): Record<string, T> => {
  if (!isRow(value) || Object.keys(value).length > ITEMS_MAX) throw new Error(`${name} must be an object`);
  return Object.fromEntries(
    Object.entries(value).map(([id, item]) => {
      const parsed = isId(id) ? parseValue(item) : null;
      if (parsed === null) throw new Error(`${name} has an invalid value`);
      return [id, parsed];
    }),
  );
};

const parseArrangement = (value: Row): SystemMapArrangement => ({
  positions: parseRecord(value.positions, 'positions', (item) => (isPosition(item) ? { x: item.x, y: item.y } : null)),
  labels: parseList<SystemMapLabel>(value.labels, 'labels', (row) =>
    isId(row.id) && isText(row.text) && isPosition(row) ? { id: row.id, text: row.text, x: row.x, y: row.y } : null,
  ),
  groups: parseList<SystemMapGroup>(value.groups, 'groups', (row) =>
    isId(row.id) && isText(row.title) && isPosition(row) && isNumber(row.width) && isNumber(row.height)
      ? { id: row.id, title: row.title, x: row.x, y: row.y, width: row.width, height: row.height }
      : null,
  ),
});

/**
 * Checks a whole layout and drops unknown fields. Throws with the reason when any part is invalid.
 * A layout saved before structures existed has none.
 */
export const parseMapLayout = (value: unknown): SystemMapLayout => {
  if (!isRow(value)) throw new Error('The layout must be an object');
  return {
    ...parseArrangement(value),
    plannedLinks: parseList<SystemMapPlannedLink>(value.plannedLinks, 'plannedLinks', (row) =>
      isId(row.id) && isId(row.from) && isId(row.to) ? { id: row.id, from: row.from, to: row.to } : null,
    ),
    lineLabels: parseRecord(value.lineLabels, 'lineLabels', (item) => (isText(item) ? item : null)),
    structures: parseList<SystemMapStructure>(value.structures ?? [], 'structures', (row) =>
      isId(row.id) && isId(row.name) && Array.isArray(row.projectIds) && row.projectIds.length <= ITEMS_MAX && row.projectIds.every(isId)
        ? { id: row.id, name: row.name, projectIds: row.projectIds, ...parseArrangement(row) }
        : null,
    ),
  };
};
