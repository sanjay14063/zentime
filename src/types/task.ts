/** Embedded subtask on a parent task document. */
export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  order: number;
  estimatedDuration?: number | null;
  createdAt?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  subtasks?: Subtask[];
  priority: number;
  difficulty: 'low' | 'medium' | 'high';
  estimatedDuration: number;
  deadline: string | null;
  status: 'pending' | 'scheduled' | 'active' | 'completed' | 'skipped';
  rawInput: string | null;
  completed?: boolean;
  projectId?: string | null;
  tags?: string[];
}
