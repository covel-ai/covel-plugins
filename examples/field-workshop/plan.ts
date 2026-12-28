type Stack = { id: string; count: number };
type Material = Stack & { name: string };

/** Aggregate by id before dividing. items.lose clamps the count, so it cannot validate a bill. */
export function plan(materials: Material[], bag: (Stack & { equipped: boolean })[], floors: Stack[], cap: number) {
  const bill = new Map<string, Material>();
  for (const part of materials) {
    bill.set(part.id, { ...part, count: part.count + (bill.get(part.id)?.count ?? 0) });
  }
  const lines = [...bill.values()].map(({ id, name, count }) => {
    const stack = bag.find((i) => i.id === id);
    const held = stack?.count ?? 0;
    const keep = floors.reduce((max, f) => f.id === id ? Math.max(f.count, max) : max, 0);
    const free = stack?.equipped ? 0 : Math.max(0, held - keep);
    return { id, name, count, free, held };
  });
  const max = lines.reduce((limit, line) => Math.min(limit, Math.floor(line.free / line.count)), cap);
  return { lines, max: lines.length ? max : 0 };
}
