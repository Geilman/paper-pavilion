import type { GroupCardCols, ThumbCols } from "./prefs"

const GRID_CLASSES: Record<ThumbCols, string> = {
  6: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6",
  8: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8",
  10: "grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-8 xl:grid-cols-10",
}

export function libraryGridClass(cols: ThumbCols): string {
  return GRID_CLASSES[cols]
}


const GROUP_GRID_CLASSES: Record<GroupCardCols, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
}

export function groupGridClass(cols: GroupCardCols): string {
  return GROUP_GRID_CLASSES[cols]
}
