/** Each quote is counted once in each matching task. Omitted counts are not authorized. */
export const boardTasks = ["quote", "confirm", "adopt", "cost", "negative", "fx"] as const;
export type BoardTask = typeof boardTasks[number];
export type BoardTaskCounts = { all: number } & Partial<Record<BoardTask, number>>;
export function isBoardTask(value: string): value is BoardTask {
  return boardTasks.some(task => task === value);
}
