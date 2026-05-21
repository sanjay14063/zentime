export interface Task {
  id: string;
  title: string;
  priority: number;
  difficulty: 'low' | 'medium' | 'high';
  estimatedDuration: number;
  deadline: string | null;
  status: 'pending' | 'scheduled' | 'active' | 'completed' | 'skipped';
  rawInput: string | null;
}
