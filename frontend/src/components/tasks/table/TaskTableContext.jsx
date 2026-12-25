import { createContext, useContext } from 'react';

// The rows take their handlers and shared data (members, permissions, rhythms) from this context
// instead of a chain of props through TaskTable (F3-07) — the props of a row are only its data.
const TaskTableContext = createContext(null);

export function useTaskTable() {
  const ctx = useContext(TaskTableContext);
  if (!ctx) throw new Error('useTaskTable() lze volat jen uvnitř <TaskTable> (chybí TaskTableContext.Provider)');
  return ctx;
}

export default TaskTableContext;
