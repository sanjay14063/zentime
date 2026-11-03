import { createContext, useContext } from 'react';

export const TutorialContext = createContext(null);

export function useTutorial() {
  const value = useContext(TutorialContext);
  if (!value) throw new Error('useTutorial must be used within TutorialProvider');
  return value;
}
