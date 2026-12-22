/**
 * Drag-and-drop helpers shared by the Workboard and the Week plan.
 *
 * Drop targets are "boxes" (ids starting with lane:, col: or cell:) and, in
 * stage columns, the cards inside them. The box under the pointer wins: lanes
 * and columns can be very tall (a column of 200 cards), and measuring corners
 * alone then picks a card in the long column over the empty one the pointer is
 * in. A keyboard drag has no pointer, so the dragged item's centre stands in.
 */
import {
  closestCenter,
  closestCorners,
  pointerWithin,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";

export function isBox(id: string | number) {
  const s = String(id);
  return s.startsWith("col:") || s.startsWith("lane:") || s.startsWith("cell:");
}

/** In a stage column but between cards, the nearest card in that column wins,
 *  unless the point is below the last card, which means "put it at the end". */
export const pointerFirst: CollisionDetection = (args) => {
  const r = args.collisionRect;
  const point = args.pointerCoordinates ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const hits = pointerWithin({ ...args, pointerCoordinates: point });
  if (hits.length === 0) return closestCorners(args);
  const onCard = hits.find((h) => !isBox(h.id));
  if (onCard) return [onCard];
  const box = hits.find((h) => isBox(h.id))!;
  const id = String(box.id);
  if (!id.startsWith("col:")) return [box];
  const list = `list:${id.slice(4)}`;
  const inColumn = args.droppableContainers.filter((c) => c.data.current?.sortable?.containerId === list);
  const below = inColumn.every((c) => {
    const rect = args.droppableRects.get(c.id);
    return !rect || point.y > rect.top + rect.height;
  });
  if (inColumn.length === 0 || below) return [box];
  return closestCenter({ ...args, droppableContainers: inColumn });
};

/** Arrow keys move the dragged item to the nearest box in that direction (a
 *  lane, the tray, a plan cell). Plain draggables are not sortable, so the
 *  sortable keyboard helper has nothing to work with. */
export const boxKeyboardCoordinates: KeyboardCoordinateGetter = (event, { context }) => {
  const dir = ({ ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] } as Record<string, number[]>)[
    event.code
  ];
  const { collisionRect, droppableRects, droppableContainers } = context;
  if (!dir || !collisionRect) return undefined;
  event.preventDefault();
  const cx = collisionRect.left + collisionRect.width / 2;
  const cy = collisionRect.top + collisionRect.height / 2;
  let best: { left: number; top: number; width: number; height: number } | null = null;
  let bestDistance = Infinity;
  for (const c of droppableContainers.getEnabled()) {
    const r = droppableRects.get(c.id);
    if (!r || !isBox(c.id)) continue;
    // Nearest point of the box; the box we are in is skipped.
    const dx = Math.min(Math.max(cx, r.left), r.left + r.width) - cx;
    const dy = Math.min(Math.max(cy, r.top), r.top + r.height) - cy;
    if (dx === 0 && dy === 0) continue;
    if ((dir[0] && Math.sign(dx) !== dir[0]) || (dir[1] && Math.sign(dy) !== dir[1])) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = r;
    }
  }
  if (!best) return undefined;
  // Put the item's centre near the top of that box.
  return {
    x: best.left + best.width / 2 - collisionRect.width / 2,
    y: best.top + Math.min(best.height / 2, 80) - collisionRect.height / 2,
  };
};
