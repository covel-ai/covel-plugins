type Gear = { id: string; name: string; slot?: string; equipped: boolean };
type Piece = { id: string; name: string; slot: string };

/** A preset describes the entire outfit, including slots deliberately left empty. */
export function swapPlan(bag: Gear[], outfit: Piece[]) {
  const worn = bag.filter((i) => i.equipped);
  const missing = outfit.filter((p) => !bag.some((i) =>
    i.id === p.id && i.name === p.name && (i.slot ?? "") === p.slot));
  const takeOff = worn.filter((i) => !outfit.some((p) => p.id === i.id));
  const putOn = outfit.filter((p) => !worn.some((i) => i.id === p.id));
  return { missing, takeOff, putOn, active: !missing.length && !takeOff.length && !putOn.length };
}
